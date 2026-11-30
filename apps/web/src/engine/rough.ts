import rough from 'roughjs'
import type { DrawOp, FillStyle, InkColor } from '@whiteboard/shared'

const generator = rough.generator()

export const INK_VAR: Record<InkColor, string> = {
  black: 'var(--wb-ink-black)',
  blue: 'var(--wb-ink-blue)',
  red: 'var(--wb-ink-red)',
  green: 'var(--wb-ink-green)',
  orange: 'var(--wb-ink-orange)'
}

export interface RoughStroke {
  d: string
  width: number
  fill?: boolean
  solid?: boolean
}

/** Deterministic positive integer seed from element id */
export function hashSeed(id: string): number {
  let h = 0
  for (const ch of id) {
    h = (31 * h + ch.charCodeAt(0)) | 0
  }
  return (Math.abs(h) % 0x7ffffffe) + 1
}

function buildRoughOptions(id: string, fill: FillStyle = 'none', strokeWidth = 3.4) {
  return {
    seed: hashSeed(id),
    roughness: 0.7,
    bowing: 0.6,
    strokeWidth,
    disableMultiStroke: true,
    preserveVertices: true,
    ...(fill === 'hachure'
      ? {
          fill: '#000',
          fillStyle: 'hachure' as const,
          hachureGap: 11,
          hachureAngle: -41,
          fillWeight: 2
        }
      : {}),
    ...(fill === 'solid'
      ? {
          fill: '#000',
          fillStyle: 'solid' as const
        }
      : {})
  }
}

function buildArrowhead(x1: number, y1: number, x2: number, y2: number): string {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const len = Math.min(26, 0.35 * Math.hypot(x2 - x1, y2 - y1))
  const pt = (delta: number) =>
    `${x2 - len * Math.cos(angle + delta)} ${y2 - len * Math.sin(angle + delta)}`
  return `M ${pt(0.45)} L ${x2} ${y2} L ${pt(-0.45)}`
}

function drawableToStrokes(
  drawable: ReturnType<typeof generator.line>,
  strokeWidth: number
): RoughStroke[] {
  return drawable.sets.map((set) => {
    const d = generator.opsToPath(set, 1)
    if (set.type === 'fillPath') {
      return { d, width: 0, fill: true, solid: true }
    }
    if (set.type === 'fillSketch') {
      return { d, width: 2, fill: true }
    }
    return { d, width: strokeWidth }
  })
}

function orderOutlineThenFill(strokes: RoughStroke[]): RoughStroke[] {
  return [...strokes.filter((s) => !s.fill), ...strokes.filter((s) => s.fill)]
}

/**
 * 36 samples over 2*PI + 0.16 rad (slight natural overshoot),
 * sinusoidal wobble, converted via Catmull-Rom to cubic Bezier.
 */
export function handEllipsePath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number
): string {
  const rand = (k: number) => (((43758.5453 * Math.sin(12.9898 * seed + 78.233 * k)) % 1) + 1) % 1
  const startAngle = -0.75 * Math.PI + 0.5 * rand(1)
  const sweep = 2 * Math.PI + 0.16
  const phase = rand(2) * Math.PI * 2
  const pts: Array<[number, number]> = []

  for (let i = 0; i <= 36; i++) {
    const t = i / 36
    const angle = startAngle + sweep * t
    const scale = 1 + 0.012 * Math.sin(2 * angle + phase) + (0.012 * Math.max(0, t - 0.9)) / 0.1
    pts.push([cx + rx * scale * Math.cos(angle), cy + ry * scale * Math.sin(angle)])
  }

  const r1 = (v: number) => Math.round(v * 10) / 10
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[Math.min(pts.length - 1, i + 2)]
    const c1x = p1[0] + (p2[0] - p0[0]) / 6
    const c1y = p1[1] + (p2[1] - p0[1]) / 6
    const c2x = p2[0] - (p3[0] - p1[0]) / 6
    const c2y = p2[1] - (p3[1] - p1[1]) / 6
    d += ` C${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(c2y)} ${r1(p2[0])} ${r1(p2[1])}`
  }
  return d
}

export function compileShapeOp(op: DrawOp): RoughStroke[] {
  switch (op.op) {
    case 'line': {
      const base = drawableToStrokes(
        generator.line(op.x1, op.y1, op.x2, op.y2, buildRoughOptions(op.id)),
        3.4
      )
      const arrows: RoughStroke[] = []
      if (op.arrow && op.arrow !== 'none') {
        arrows.push({ d: buildArrowhead(op.x1, op.y1, op.x2, op.y2), width: 3.4 })
      }
      if (op.arrow === 'both') {
        arrows.push({ d: buildArrowhead(op.x2, op.y2, op.x1, op.y1), width: 3.4 })
      }
      return [...base, ...arrows]
    }
    case 'rect': {
      const fill = op.fill ?? 'none'
      return orderOutlineThenFill(
        drawableToStrokes(
          generator.rectangle(op.x, op.y, op.w, op.h, buildRoughOptions(op.id, fill)),
          3.4
        )
      )
    }
    case 'ellipse': {
      const fill = op.fill ?? 'none'
      const fillStrokes =
        fill === 'none'
          ? []
          : drawableToStrokes(
              generator.ellipse(op.cx, op.cy, op.rx * 2, op.ry * 2, {
                ...buildRoughOptions(op.id, fill),
                stroke: 'none'
              }),
              3.4
            ).filter((s) => s.fill)
      return [
        { d: handEllipsePath(op.cx, op.cy, op.rx, op.ry, hashSeed(op.id)), width: 3.4 },
        ...fillStrokes
      ]
    }
    case 'path': {
      const width = op.width ?? 3.4
      const fill = op.fill ?? 'none'
      return orderOutlineThenFill(
        drawableToStrokes(
          generator.path(op.d, {
            ...buildRoughOptions(op.id, fill, width),
            roughness: 0.5,
            bowing: 0.3
          }),
          width
        )
      )
    }
    default:
      return []
  }
}
