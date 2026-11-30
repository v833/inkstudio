import type { GlyphData, GlyphMap, TextOp } from '@whiteboard/shared'

const glyphStore = new Map<string, GlyphData>()
let glyphVersion = 0

export function registerGlyphs(map?: GlyphMap | null): void {
  if (!map || !Object.keys(map).length) return
  for (const [ch, data] of Object.entries(map)) {
    glyphStore.set(ch, data)
  }
  glyphVersion += 1
}

export function getGlyphVersion(): number {
  return glyphVersion
}

export function getGlyph(ch: string): GlyphData | undefined {
  return glyphStore.get(ch)
}

export function hasGlyph(ch: string): boolean {
  return glyphStore.has(ch)
}

export interface TextStrokeItem {
  d: string
  pts: number[]
  from: number
  to: number
}

export interface TextFallbackItem {
  ch: string
  x: number
  y: number
  from: number
  to: number
}

export interface TextLayout {
  strokes: TextStrokeItem[]
  fallbacks: TextFallbackItem[]
  width: number
  box: { x: number; y: number; w: number; h: number }
  ink: number
  lineWidth: number
}

function polylineLength(pts: number[]): number {
  let len = 0
  for (let i = 2; i < pts.length; i += 2) {
    len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])
  }
  return len
}

/** Deterministic FNV-1a + Mulberry32 PRNG */
function createPrng(seedText: string): () => number {
  let h = 0x811c9dc5
  for (let i = 0; i < seedText.length; i++) {
    h = Math.imul(h ^ seedText.charCodeAt(i), 0x01000193)
  }
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000
  }
}

function subdivideStroke(pts: number[]): number[] {
  const out: number[] = [pts[0], pts[1]]
  for (let i = 2; i < pts.length; i += 2) {
    const x0 = pts[i - 2]
    const y0 = pts[i - 1]
    const x1 = pts[i]
    const y1 = pts[i + 1]
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.05))
    for (let k = 1; k <= steps; k++) {
      out.push(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps)
    }
  }
  return out
}

function pointsToCatmullBezier(pts: number[]): string {
  const n = pts.length / 2
  const r1 = (v: number) => Math.round(v * 10) / 10
  if (n < 3) {
    return (
      `M${r1(pts[0])} ${r1(pts[1])}` + (n === 2 ? ` L${r1(pts[2])} ${r1(pts[3])}` : ' l0.1 0.1')
    )
  }
  let d = `M${r1(pts[0])} ${r1(pts[1])}`
  for (let i = 0; i < n - 1; i++) {
    const i0 = Math.max(0, i - 1)
    const i1 = i
    const i2 = i + 1
    const i3 = Math.min(n - 1, i + 2)
    const c1x = pts[2 * i1] + (pts[2 * i2] - pts[2 * i0]) / 6
    const c1y = pts[2 * i1 + 1] + (pts[2 * i2 + 1] - pts[2 * i0 + 1]) / 6
    const c2x = pts[2 * i2] - (pts[2 * i3] - pts[2 * i1]) / 6
    const c2y = pts[2 * i2 + 1] - (pts[2 * i3 + 1] - pts[2 * i1 + 1]) / 6
    d += ` C${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(c2y)} ${r1(pts[2 * i2])} ${r1(pts[2 * i2 + 1])}`
  }
  return d
}

const layoutCache = new WeakMap<TextOp, { version: number; layout: TextLayout }>()

/**
 * applies baseline drift, per-glyph micro-rotation/scale/advance jitter,
 * and dual-frequency sinusoidal stroke tremor before Catmull-Rom smoothing.
 */
export function layoutTextOp(op: TextOp): TextLayout {
  const cached = layoutCache.get(op)
  if (cached && cached.version === glyphVersion) return cached.layout

  const size = op.size
  const rawStrokes: Array<{ pts: number[]; cost: number }> = []
  const rawFallbacks: Array<{ ch: string; x: number; y: number; cost: number; order: number }> = []
  let maxWidth = 0
  const lines = op.text.split('\n')
  const rand = createPrng(`${op.text}|${op.x}|${op.y}`)

  lines.forEach((line, lineIdx) => {
    const chars = [...line]
    const lineSlope = (rand() - 0.5) * 0.03
    const lineWavePhase = rand() * Math.PI * 2

    const jitterGlyph = (strokes: number[][], advWidth: number, cursorEm: number): number[][] => {
      const yDrift =
        (rand() - 0.5) * 0.05 +
        0.012 * Math.sin(0.9 * cursorEm + lineWavePhase) +
        lineSlope * cursorEm
      const rot = (rand() - 0.5) * 0.06
      const scale = 1 + (rand() - 0.5) * 0.08
      const xShift = (rand() - 0.5) * 0.03
      const cos = Math.cos(rot)
      const sin = Math.sin(rot)
      const halfW = advWidth / 2

      return strokes.map((stroke) => {
        const p1 = 10 * rand()
        const p2 = 10 * rand()
        const dense = subdivideStroke(stroke)
        const res: number[] = []
        for (let i = 0; i < dense.length; i += 2) {
          const idx = i / 2
          const lx = (dense[i] + 0.008 * Math.sin(0.35 * idx + p1) - halfW) * scale
          const ly = (dense[i + 1] + 0.008 * Math.sin(0.29 * idx + p2)) * scale
          res.push(halfW + xShift + lx * cos - ly * sin, yDrift + lx * sin + ly * cos)
        }
        return res
      })
    }

    const advances = chars.map((ch) => {
      const g = glyphStore.get(ch)
      if (g) return g.w * (1 + (rand() - 0.5) * 0.06)
      return /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 1 : 0.5
    })

    const lineWidthPx = advances.reduce((a, b) => a + b, 0) * size
    maxWidth = Math.max(maxWidth, lineWidthPx)

    const anchor = op.anchor ?? 'start'
    const startX =
      anchor === 'middle' ? op.x - lineWidthPx / 2 : anchor === 'end' ? op.x - lineWidthPx : op.x
    let cx = startX
    const cy = op.y + lineIdx * size * 1.25

    chars.forEach((ch, idx) => {
      const g = glyphStore.get(ch)
      if (g) {
        const jittered = jitterGlyph(g.s, g.w, (cx - startX) / size)
        for (const stroke of jittered) {
          const scaled = stroke.map((v, k) => (k % 2 === 0 ? cx + v * size : cy + v * size))
          rawStrokes.push({ pts: scaled, cost: polylineLength(stroke) + 0.22 })
        }
      } else if (ch.trim()) {
        rawFallbacks.push({ ch, x: cx, y: cy, cost: 0.9, order: rawStrokes.length })
      }
      cx += advances[idx] * size
    })
  })

  // Interleave strokes and fallback chars in writing order
  const timeline: Array<{ cost: number; stroke?: number; fallback?: number }> = []
  let fbIdx = 0
  rawStrokes.forEach((st, idx) => {
    while (fbIdx < rawFallbacks.length && rawFallbacks[fbIdx].order <= idx) {
      timeline.push({ cost: rawFallbacks[fbIdx].cost, fallback: fbIdx })
      fbIdx++
    }
    timeline.push({ cost: st.cost, stroke: idx })
  })
  while (fbIdx < rawFallbacks.length) {
    timeline.push({ cost: rawFallbacks[fbIdx].cost, fallback: fbIdx })
    fbIdx++
  }

  const totalInk = timeline.reduce((a, b) => a + b.cost, 0) || 1
  const strokes: TextStrokeItem[] = []
  const fallbacks: TextFallbackItem[] = []
  let acc = 0

  for (const entry of timeline) {
    const from = acc / totalInk
    acc += entry.cost
    if (entry.stroke !== undefined) {
      const to = Math.max(from + 1e-4, (acc - 0.198) / totalInk)
      const pts = rawStrokes[entry.stroke].pts
      strokes.push({ d: pointsToCatmullBezier(pts), pts, from, to })
    } else if (entry.fallback !== undefined) {
      const fb = rawFallbacks[entry.fallback]
      fallbacks.push({ ch: fb.ch, x: fb.x, y: fb.y, from, to: acc / totalInk })
    }
  }

  const anchor = op.anchor ?? 'start'
  const boxX = anchor === 'middle' ? op.x - maxWidth / 2 : anchor === 'end' ? op.x - maxWidth : op.x
  const layout: TextLayout = {
    strokes,
    fallbacks,
    width: maxWidth,
    box: { x: boxX, y: op.y - 0.9 * size, w: maxWidth, h: size * (1.25 * lines.length - 0.1) },
    ink: totalInk,
    lineWidth: Math.max(2.2, 0.072 * size)
  }

  layoutCache.set(op, { version: glyphVersion, layout })
  return layout
}

/** Sample pen tip position along a TextOp at progress t in [0, 1] */
export function sampleTextPen(op: TextOp, progress: number): { x: number; y: number } {
  const layout = layoutTextOp(op)
  if (!layout.strokes.length) {
    return { x: op.x + layout.width * progress, y: op.y - 0.3 * op.size }
  }
  const stroke =
    layout.strokes.find((s) => progress < s.to) ?? layout.strokes[layout.strokes.length - 1]
  const localT = Math.min(
    1,
    Math.max(0, (progress - stroke.from) / Math.max(1e-4, stroke.to - stroke.from))
  )
  const pts = stroke.pts
  const targetLen = polylineLength(pts) * localT
  let acc = 0
  for (let i = 2; i < pts.length; i += 2) {
    const seg = Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])
    if (acc + seg >= targetLen) {
      const ratio = seg > 0 ? (targetLen - acc) / seg : 0
      return {
        x: pts[i - 2] + (pts[i] - pts[i - 2]) * ratio,
        y: pts[i - 1] + (pts[i + 1] - pts[i - 1]) * ratio
      }
    }
    acc += seg
  }
  return { x: pts[pts.length - 2], y: pts[pts.length - 1] }
}
