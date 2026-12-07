import type { SpeechResponse, WordTiming } from '@whiteboard/shared'

export interface VoiceSegment {
  audio: HTMLAudioElement
  from: number // ms
  to: number // ms
  words: WordTiming[] | null
}

export type SpeechFetcher = (text: string, voiceId?: string | null) => Promise<SpeechResponse>

const cleanLetters = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).join('').toLowerCase()

function joinClauses(parts: string[]): string {
  return parts.reduce((acc, cur) => {
    if (!acc) return cur
    if (!cur) return acc
    if (/[，。！？、；：,.!?;:]$/.test(acc)) {
      return /[\u3400-\u9fff]/.test(acc) ? acc + cur : `${acc} ${cur}`
    }
    return /[\u3400-\u9fff]$/.test(acc) ? `${acc}，${cur}` : `${acc}, ${cur}`
  }, '')
}

function splitMergedAudio(
  clauses: string[],
  words: WordTiming[] | undefined,
  totalMs: number
): Array<{ from: number; to: number; words: WordTiming[] | null }> {
  if (clauses.length === 1) {
    return [{ from: 0, to: totalMs, words: words ?? null }]
  }

  let assignment: number[] | null = null
  if (words?.length) {
    const norms = clauses.map(cleanLetters)
    const offsets: number[] = []
    let merged = ''
    for (const n of norms) {
      offsets.push(merged.length)
      merged += n
    }
    const locateClause = (charIdx: number) => {
      let c = 0
      for (let i = 0; i < offsets.length; i++) {
        if (norms[i] && offsets[i] <= charIdx) c = i
      }
      return c
    }

    let pos = 0
    let matched = 0
    let lastClause = locateClause(0)
    const mapped = words.map((w) => {
      const k = cleanLetters(w.word)
      const hit = k ? merged.indexOf(k, pos) : -1
      if (hit >= 0) {
        matched++
        pos = hit + k.length
        lastClause = locateClause(hit)
      }
      return lastClause
    })
    if (matched > 0 && matched >= 0.6 * words.length) {
      assignment = mapped
    }
  }

  if (!words || !assignment) {
    const lens = clauses.map((c) => cleanLetters(c).length)
    const sum = lens.reduce((a, b) => a + b, 0) || 1
    let t = 0
    return lens.map((len) => {
      const from = t
      t += (len / sum) * totalMs
      return { from, to: t, words: null }
    })
  }

  const buckets: WordTiming[][] = clauses.map(() => [])
  assignment.forEach((clauseIdx, wordIdx) => buckets[clauseIdx].push(words[wordIdx]))

  const cuts: number[] = [0]
  for (let i = 1; i < clauses.length; i++) {
    const nextWord = buckets.slice(i).flat()[0]
    const prevWord = buckets.slice(0, i).flat().pop()
    cuts.push(nextWord ? (prevWord ? (prevWord.end + nextWord.start) / 2 : 0) : totalMs)
  }
  cuts.push(totalMs)
  for (let i = 1; i < cuts.length; i++) {
    cuts[i] = Math.max(cuts[i], cuts[i - 1])
  }

  return clauses.map((_, idx) => ({
    from: cuts[idx],
    to: cuts[idx + 1],
    words: buckets[idx].map((w) => ({
      ...w,
      start: Math.max(0, w.start - cuts[idx]),
      end: Math.max(0, w.end - cuts[idx])
    }))
  }))
}

export async function defaultSpeechFetcher(
  text: string,
  voiceId?: string | null
): Promise<SpeechResponse> {
  const res = await fetch('/api/whiteboard/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voiceId: voiceId || undefined, link: true })
  })
  if (!res.ok) throw new Error(`Speech HTTP ${res.status}`)
  const data = (await res.json()) as SpeechResponse
  if (data.url) return data
  if (data.audio) {
    const bytes = Uint8Array.from(atob(data.audio), (c) => c.charCodeAt(0))
    return {
      url: URL.createObjectURL(new Blob([bytes], { type: data.mime || 'audio/mpeg' })),
      words: data.words ?? []
    }
  }
  throw new Error('Empty speech response')
}

export interface StepVoiceOptions {
  voiceId?: string | null
  pan?: number
}

/**
 * batches adjacent clauses up to 280 chars into a single TTS call,
 * splits via word-level timestamps, and caches preloaded HTMLAudioElements.
 * Supports optional StereoPannerNode spatial panning per speaker.
 */
export class SpeechPool {
  private readonly cache = new Map<
    string,
    Promise<{ audio: HTMLAudioElement; words: WordTiming[] } | null>
  >()
  private readonly objectUrls: string[] = []
  private readonly panners = new WeakMap<HTMLAudioElement, StereoPannerNode>()
  private readonly pannerList = new Set<StereoPannerNode>()
  private audioCtx: AudioContext | null = null
  private recordDest: MediaStreamAudioDestinationNode | null = null
  private unlockCleanup: (() => void) | null = null
  private voiceId: string | null = null

  constructor(private readonly fetcher: SpeechFetcher = defaultSpeechFetcher) {}

  setVoice(id: string | null) {
    this.voiceId = id
  }

  private bindGestureUnlock() {
    if (typeof window === 'undefined' || this.unlockCleanup) return
    const unlock = () => {
      this.ensureAudioReady()
      if (!this.audioCtx || this.audioCtx.state === 'running') {
        this.unlockCleanup?.()
      }
    }
    window.addEventListener('pointerdown', unlock, { capture: true })
    window.addEventListener('keydown', unlock, { capture: true })
    this.unlockCleanup = () => {
      window.removeEventListener('pointerdown', unlock, { capture: true })
      window.removeEventListener('keydown', unlock, { capture: true })
      this.unlockCleanup = null
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null
    if (!this.audioCtx) {
      this.audioCtx = new AudioContext()
      if (this.audioCtx.state === 'suspended') {
        this.bindGestureUnlock()
      }
    }
    return this.audioCtx
  }

  ensureAudioReady(): Promise<boolean> {
    if (!this.audioCtx) return Promise.resolve(true)
    if (this.audioCtx.state === 'running') {
      this.unlockCleanup?.()
      return Promise.resolve(true)
    }
    if (this.audioCtx.state === 'suspended') {
      return this.audioCtx
        .resume()
        .then(() => {
          const running = this.audioCtx?.state === 'running'
          if (running) this.unlockCleanup?.()
          return Boolean(running)
        })
        .catch(() => false)
    }
    return Promise.resolve(false)
  }

  isAudioSuspended(): boolean {
    return Boolean(this.audioCtx && this.audioCtx.state === 'suspended')
  }

  /**
   * Returns a live MediaStream mixing all TTS audio played by this pool,
   * while simultaneously routing audio to speakers so recording includes voiceover!
   */
  getAudioCaptureStream(): MediaStream | null {
    const ctx = this.ensureContext()
    if (!ctx) return null
    if (!this.recordDest) {
      this.recordDest = ctx.createMediaStreamDestination()
      // Attach any existing spatial panners into the recording destination
      for (const panner of this.pannerList) {
        try {
          panner.connect(this.recordDest)
        } catch {
          // ignore already connected
        }
      }
    }
    this.ensureAudioReady()
    // Wire any already-cached audio elements into the shared audio bus without overriding existing pan
    for (const entry of this.cache.values()) {
      void entry.then((loaded) => {
        if (loaded?.audio) this.connectAudioToBus(loaded.audio, undefined, true)
      })
    }
    return this.recordDest.stream
  }

  private connectAudioToBus(el: HTMLAudioElement, pan?: number, forceAttach = false) {
    const clampedPan = pan !== undefined ? Math.min(1, Math.max(-1, pan)) : undefined
    const existingPanner = this.panners.get(el)
    if (existingPanner && this.audioCtx) {
      if (clampedPan !== undefined) {
        existingPanner.pan.setTargetAtTime(clampedPan, this.audioCtx.currentTime, 0.02)
      }
      if (this.recordDest) {
        try {
          existingPanner.connect(this.recordDest)
        } catch {
          // ignore already connected
        }
      }
      return
    }

    const initialPan = clampedPan ?? 0
    const needsBus = forceAttach || Boolean(this.recordDest) || Math.abs(initialPan) > 0.01
    if (!needsBus) return

    const ctx = this.ensureContext()
    if (!ctx) return

    try {
      const src = ctx.createMediaElementSource(el)
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner()
        panner.pan.value = initialPan
        src.connect(panner)
        panner.connect(ctx.destination)
        if (this.recordDest) panner.connect(this.recordDest)
        this.panners.set(el, panner)
        this.pannerList.add(panner)
      } else {
        src.connect(ctx.destination)
        if (this.recordDest) src.connect(this.recordDest)
      }
    } catch {
      // ignore if already attached
    }
  }

  async stepVoices(
    clauses: string[],
    options?: StepVoiceOptions
  ): Promise<Array<VoiceSegment | null>> {
    const batches: number[][] = []
    let cur: number[] = []
    let len = 0

    clauses.forEach((c, idx) => {
      if (cur.length && len + c.length > 280) {
        batches.push(cur)
        cur = []
        len = 0
      }
      cur.push(idx)
      len += c.length
    })
    if (cur.length) batches.push(cur)

    const voiceOverride = options?.voiceId ?? undefined
    const pan = options?.pan

    const results = await Promise.all(
      batches.map(async (indices) => {
        const texts = indices.map((i) => clauses[i])
        const mergedText = joinClauses(texts)
        const loaded = await this.prefetch(mergedText, voiceOverride, pan)
        if (!loaded) return indices.map(() => null)

        const totalMs = Number.isFinite(loaded.audio.duration) ? loaded.audio.duration * 1000 : 0
        const segments = splitMergedAudio(texts, loaded.words, totalMs)
        return segments.map((seg, i) => (texts[i].trim() ? { ...seg, audio: loaded.audio } : null))
      })
    )

    return results.flat()
  }

  prefetch(
    text: string,
    voiceOverride?: string | null,
    pan?: number
  ): Promise<{ audio: HTMLAudioElement; words: WordTiming[] } | null> {
    const clean = text.trim()
    if (!clean) return Promise.resolve(null)

    const resolvedVoice = voiceOverride !== undefined ? voiceOverride : this.voiceId
    const key = `${resolvedVoice ?? ''}\n${clean}`
    const cached = this.cache.get(key)
    if (cached) {
      return cached.then((loaded) => {
        if (loaded?.audio && pan !== undefined) this.connectAudioToBus(loaded.audio, pan)
        return loaded
      })
    }

    const job = this.fetcher(clean, resolvedVoice)
      .then(async ({ url, words }) => {
        if (!url) return null
        if (url.startsWith('blob:')) this.objectUrls.push(url)
        const audio = await new Promise<HTMLAudioElement | null>((resolve) => {
          const el = new Audio()
          el.crossOrigin = 'anonymous'
          el.preload = 'auto'
          const finish = (v: HTMLAudioElement | null) => {
            window.clearTimeout(timer)
            resolve(v)
          }
          const timer = window.setTimeout(
            () => finish(Number.isFinite(el.duration) ? el : null),
            4500
          )
          el.addEventListener('canplaythrough', () => finish(el), { once: true })
          el.addEventListener('error', () => finish(null), { once: true })
          el.src = url
          el.load()
        })
        if (audio) this.connectAudioToBus(audio, pan)
        return audio ? { audio, words: words ?? [] } : null
      })
      .catch(() => null)
      .then((res) => {
        if (!res && this.cache.get(key) === job) {
          this.cache.delete(key)
        }
        return res
      })

    this.cache.set(key, job)
    return job
  }

  dispose() {
    this.unlockCleanup?.()
    for (const p of this.cache.values()) {
      p.then((v) => v?.audio.pause())
    }
    for (const u of this.objectUrls) {
      URL.revokeObjectURL(u)
    }
    this.cache.clear()
    this.objectUrls.length = 0
    this.pannerList.clear()
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => void 0)
      this.audioCtx = null
      this.recordDest = null
    }
  }
}
