import type { DrawOp } from '@whiteboard/shared';
import { layoutTextOp, sampleTextPen } from './glyphs';
import { handEllipsePath, hashSeed } from './rough';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PathSampler = (d: string, t: number) => { x: number; y: number } | null;

/** Estimate SVG path length without DOM layout */
export function estimatePathLength(d: string): number {
  let total = 0;
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const move = (nx: number, ny: number, draw: boolean) => {
    if (draw) total += Math.hypot(nx - x, ny - y);
    x = nx;
    y = ny;
  };

  for (const match of d.matchAll(/([MLHVCSQTAZmlhvcsqtaz])([^MLHVCSQTAZmlhvcsqtaz]*)/g)) {
    const cmd = match[1];
    const nums = (match[2].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const upper = cmd.toUpperCase();
    const rel = cmd !== upper;

    if (upper === 'Z') {
      move(sx, sy, true);
      continue;
    }
    if (upper === 'H' || upper === 'V') {
      for (const n of nums) {
        move(upper === 'H' ? (rel ? x + n : n) : x, upper === 'V' ? (rel ? y + n : n) : y, true);
      }
      continue;
    }

    const stride = upper === 'C' ? 6 : upper === 'S' || upper === 'Q' ? 4 : upper === 'A' ? 7 : 2;
    for (let i = 0; i + stride <= nums.length; i += stride) {
      const seg = nums.slice(i, i + stride);
      const bx = x;
      const by = y;
      if (upper !== 'A') {
        for (let k = 0; k < stride - 2; k += 2) {
          move(rel ? bx + seg[k] : seg[k], rel ? by + seg[k + 1] : seg[k + 1], true);
        }
      }
      move(
        rel ? bx + seg[stride - 2] : seg[stride - 2],
        rel ? by + seg[stride - 1] : seg[stride - 1],
        upper !== 'M' || i !== 0,
      );
      if (upper === 'A') total += 0.6 * Math.hypot(seg[0], seg[1]);
      if (upper === 'M' && i === 0) {
        sx = x;
        sy = y;
      }
    }
  }
  return total;
}

/** Split compound SVG path into individual M-started subpaths */
export function splitSubpaths(d: string): string[] {
  const parts = d
    .split(/(?=M)/)
    .map((p) => p.trim())
    .filter((p) => /[LlHhVvCcSsQqTtAaZz]/.test(p));
  return parts.length ? parts : [d];
}

export function getOpBox(op: DrawOp): Box {
  switch (op.op) {
    case 'text':
      return layoutTextOp(op).box;
    case 'math':
      return { x: op.x, y: op.y, w: op.tex.length * op.size * 0.4, h: 1.6 * op.size };
    case 'line':
      return {
        x: Math.min(op.x1, op.x2),
        y: Math.min(op.y1, op.y2),
        w: Math.abs(op.x2 - op.x1),
        h: Math.abs(op.y2 - op.y1),
      };
    case 'rect':
      return { x: op.x, y: op.y, w: op.w, h: op.h };
    case 'ellipse':
      return { x: op.cx - op.rx, y: op.cy - op.ry, w: op.rx * 2, h: op.ry * 2 };
    case 'plot':
      return { x: op.x, y: op.y, w: op.w, h: op.h };
    case 'path': {
      const nums = (op.d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      const xs = nums.filter((_, i) => i % 2 === 0);
      const ys = nums.filter((_, i) => i % 2 === 1);
      if (!xs.length || !ys.length) return { x: 0, y: 0, w: 0, h: 0 };
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      return { x: minX, y: minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
    }
  }
}

export function mergeBoxes(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w));
  const maxY = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: maxX - x, h: maxY - y };
}

function boxesIntersect(a: Box, b: Box, pad = 22): boolean {
  return !(
    a.x + a.w + pad < b.x ||
    b.x + b.w + pad < a.x ||
    a.y + a.h + pad < b.y ||
    b.y + b.h + pad < a.y
  );
}

function describeOp(op: DrawOp): string {
  switch (op.op) {
    case 'text':
      return `文字「${op.text}」`;
    case 'math':
      return `公式 ${op.tex}`;
    case 'rect':
      return `方框(${op.id})`;
    case 'ellipse':
      return `圆形/椭圆(${op.id})`;
    case 'plot':
      return `交互曲线「${op.title || op.paramName}」`;
    case 'line':
      return `连线/箭头(${op.id})`;
    case 'path':
      return `曲线图形(${op.id})`;
  }
}

/**
 * Circle-to-Ask spatial detector:
 * computes the bounding box of user freehand annotations and finds all
 * intersecting DrawOps currently visible on the whiteboard.
 */
export function detectCircledOps(
  strokes: Array<{ pts: Array<[number, number]> }>,
  onBoardOps: DrawOp[],
): { opIds: string[]; box: Box; summary: string[] } | null {
  const allPts = strokes.flatMap((s) => s.pts);
  if (!allPts.length) return null;
  const minX = Math.min(...allPts.map((p) => p[0]));
  const maxX = Math.max(...allPts.map((p) => p[0]));
  const minY = Math.min(...allPts.map((p) => p[1]));
  const maxY = Math.max(...allPts.map((p) => p[1]));
  const box: Box = {
    x: minX,
    y: minY,
    w: Math.max(12, maxX - minX),
    h: Math.max(12, maxY - minY),
  };

  const matched = onBoardOps.filter((op) => boxesIntersect(box, getOpBox(op), 24));
  return {
    opIds: matched.map((m) => m.id),
    box,
    summary: matched.map(describeOp),
  };
}

/** Sample pen tip position for any DrawOp at progress t in [0, 1] */
export function sampleOpPen(op: DrawOp, progress: number, samplePath: PathSampler): { x: number; y: number } {
  const t = Math.min(1, Math.max(0, progress));
  switch (op.op) {
    case 'text':
      return sampleTextPen(op, t);
    case 'math':
      return { x: op.x + op.tex.length * op.size * 0.4 * t, y: op.y + 0.8 * op.size };
    case 'line':
      return { x: op.x1 + (op.x2 - op.x1) * t, y: op.y1 + (op.y2 - op.y1) * t };
    case 'rect': {
      let dist = t * 2 * (op.w + op.h);
      if (dist < op.w) return { x: op.x + dist, y: op.y };
      dist -= op.w;
      if (dist < op.h) return { x: op.x + op.w, y: op.y + dist };
      dist -= op.h;
      if (dist < op.w) return { x: op.x + op.w - dist, y: op.y + op.h };
      dist -= op.w;
      return { x: op.x, y: op.y + op.h - dist };
    }
    case 'ellipse': {
      const outlineRatio = !op.fill || op.fill === 'none' ? 1 : 0.6;
      const d = handEllipsePath(op.cx, op.cy, op.rx, op.ry, hashSeed(op.id));
      return samplePath(d, Math.min(1, t / outlineRatio)) ?? { x: op.cx + op.rx, y: op.cy };
    }
    case 'plot':
      return { x: op.x + op.w * (0.12 + 0.78 * t), y: op.y + op.h * 0.45 };
    case 'path':
      return samplePath(op.d, t) ?? { x: 0, y: 0 };
  }
}
