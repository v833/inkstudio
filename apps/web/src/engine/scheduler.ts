import type { BoardOp, BoardStep, DrawOp, WordTiming } from '@whiteboard/shared'
import { buildCaptionWords, type CaptionWord } from './caption'
import { estimatePathLength } from './geometry'
import { layoutTextOp } from './glyphs'

export interface ClauseGroup {
  say: string
  ops: BoardOp[]
}

export interface ScheduledOp {
  op: BoardOp
  start: number
  duration: number
}

export interface ScheduledClause {
  say: string
  start: number
  voiceMs: number
  words: CaptionWord[]
}

export interface StepSchedule {
  ops: ScheduledOp[]
  clauses: ScheduledClause[]
  end: number
}

export interface LessonBeat {
  index: number
  n: number
  title: string
}

const clampDuration = (len: number, maxMs: number) => Math.min(maxMs, Math.max(160, 120 + len))
const fillFactor = (fill?: string) => (fill && fill !== 'none' ? 1.3 : 1)

export function estimateOpDuration(op: BoardOp): number {
  switch (op.op) {
    case 'text':
      return Math.min(6000, Math.max(400, 90 * layoutTextOp(op).ink))
    case 'math':
      return Math.min(2800, Math.max(800, 70 * op.tex.replace(/\\[a-zA-Z]+|[{}\s]/g, 'x').length))
    case 'line':
      return clampDuration(
        Math.hypot(op.x2 - op.x1, op.y2 - op.y1) + (op.arrow && op.arrow !== 'none' ? 60 : 0),
        900
      )
    case 'rect':
      return clampDuration(2 * (op.w + op.h), 1200) * fillFactor(op.fill)
    case 'ellipse':
      return (
        clampDuration(2 * Math.PI * Math.sqrt((op.rx ** 2 + op.ry ** 2) / 2), 1000) *
        fillFactor(op.fill)
      )
    case 'plot':
      return 1250
    case 'path':
      return clampDuration(estimatePathLength(op.d), 1800) * fillFactor(op.fill)
    case 'erase':
      return 550
  }
}

export function groupStepClauses(step: BoardStep): ClauseGroup[] {
  if (!step.ops.some((op) => op.say)) {
    return [{ say: step.say, ops: step.ops }]
  }
  const groups: ClauseGroup[] = []
  for (const op of step.ops) {
    if (op.say || !groups.length) {
      groups.push({ say: op.say ?? '', ops: [op] })
    } else {
      groups[groups.length - 1].ops.push(op)
    }
  }
  return groups
}

function estimateSpeechMs(text: string): number {
  if (!text.trim()) return 0
  const cjk = (text.match(/[\u3400-\u9fff]/g) ?? []).length
  const latinWords = text
    .replace(/[\u3400-\u9fff]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length
  return Math.max(600, 210 * cjk + 330 * latinWords)
}

/**
 * aligns op drawing speed (0.3x ~ 2.2x) to actual or estimated clause voice duration.
 */
export function scheduleStep(
  step: BoardStep,
  voiceDurations: Array<number | null> = [],
  voiceWords: Array<WordTiming[] | null> = []
): StepSchedule {
  const scheduledOps: ScheduledOp[] = []
  const clauses: ScheduledClause[] = []
  let cursor = 0
  let end = 0

  groupStepClauses(step).forEach((group, idx) => {
    const hasVoice = voiceDurations[idx] != null
    const voiceMs = voiceDurations[idx] ?? estimateSpeechMs(group.say)

    const rawDurs = group.ops.map(estimateOpDuration)
    const rawSum = rawDurs.reduce((a, b) => a + b, 0)
    const gapCount = Math.max(0, rawDurs.length - 1)
    const budget = 0.9 * voiceMs

    let gap = 140
    let speed = 1
    const calcScale = (g: number) => (budget - g * gapCount) / rawSum

    if (rawSum > 0 && voiceMs > 0) {
      speed = calcScale(140)
      if (speed < 0.55) {
        gap = Math.max(30, Math.min(140, (budget - 0.55 * rawSum) / Math.max(1, gapCount)))
        speed = Math.max(0.3, calcScale(gap))
      }
      speed = Math.min(2.2, speed)
    }

    const slack = Math.max(0, budget - rawSum * speed - gap * gapCount)
    const leadIn = rawDurs.length === 1 ? Math.min(900, 0.3 * slack) : Math.min(450, 0.2 * slack)
    const extraGap = rawDurs.length > 1 ? (slack - leadIn) / (rawDurs.length - 1) : 0

    let localTime = leadIn
    const clauseOps: ScheduledOp[] = group.ops.map((op, opIdx) => {
      const item: ScheduledOp = {
        op,
        start: localTime,
        duration: rawDurs[opIdx] * speed
      }
      localTime += item.duration + gap + extraGap
      return item
    })

    const lastOp = clauseOps[clauseOps.length - 1]
    const drawnMs = lastOp ? lastOp.start + lastOp.duration : 0

    for (const item of clauseOps) {
      scheduledOps.push({ ...item, start: item.start + cursor })
    }

    clauses.push({
      say: group.say,
      start: cursor,
      voiceMs,
      words: buildCaptionWords(group.say, voiceMs, voiceWords[idx])
    })

    end = cursor + Math.max(voiceMs, drawnMs)
    cursor = end + (hasVoice ? 0 : 160)
  })

  if (voiceDurations.some((v) => v != null)) {
    end += 450
  }

  return { ops: scheduledOps, clauses, end }
}

/** Fold prior steps into the active DrawOps currently visible on the board */
export function reduceBoardState(steps: BoardStep[]): DrawOp[] {
  const map = new Map<string, DrawOp>()
  for (const step of steps) {
    for (const op of step.ops) {
      if (op.op === 'erase') {
        if (op.all) map.clear()
        for (const id of op.ids) map.delete(id)
      } else {
        map.delete(op.id)
        map.set(op.id, op)
      }
    }
  }
  return [...map.values()]
}

export function findEraseTimings(
  scheduledOps: ScheduledOp[],
  onBoard: DrawOp[]
): Map<string, ScheduledOp> {
  const map = new Map<string, ScheduledOp>()
  for (const item of scheduledOps) {
    if (item.op.op !== 'erase') continue
    const targets = item.op.all ? onBoard.map((o) => o.id) : item.op.ids
    for (const id of targets) {
      if (!map.has(id)) map.set(id, item)
    }
  }
  return map
}

export function extractBeats(steps: BoardStep[]): LessonBeat[] {
  const beats: LessonBeat[] = []
  steps.forEach((step, index) => {
    if (step.title) {
      beats.push({ index, n: beats.length + 1, title: step.title })
    }
  })
  return beats
}

export function findActiveBeat(beats: LessonBeat[], cursor: number): LessonBeat | null {
  let active: LessonBeat | null = null
  for (const b of beats) {
    if (b.index <= cursor) active = b
  }
  return active
}

export interface BoardPage {
  pageNumber: number
  startStep: number
  endStep: number
  title: string
}

/**
 * Multi-page whiteboard splitter:
 * whenever a step starts with an erase-all clear, starts a new page
 * while keeping prior pages fully accessible via page tabs.
 */
export function splitStepsIntoPages(steps: BoardStep[]): BoardPage[] {
  if (!steps.length) return []
  const pages: BoardPage[] = []
  let start = 0

  for (let i = 1; i < steps.length; i++) {
    const clearsBoard = steps[i].ops.some((op) => op.op === 'erase' && op.all)
    if (clearsBoard) {
      pages.push({
        pageNumber: pages.length + 1,
        startStep: start,
        endStep: i - 1,
        title: steps[start].title || `第 ${pages.length + 1} 页`
      })
      start = i
    }
  }

  pages.push({
    pageNumber: pages.length + 1,
    startStep: start,
    endStep: steps.length - 1,
    title: steps[start].title || `第 ${pages.length + 1} 页`
  })

  return pages
}
