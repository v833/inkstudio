import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  type BoardOp,
  type BoardStep,
  type DrawOp,
} from './protocol.js';

interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SAFE_MIN_X = 48;
const SAFE_MAX_X = BOARD_WIDTH - 48;
const SAFE_MIN_Y = 58;
const SAFE_MAX_Y = BOARD_HEIGHT - 44;

function estimateTextWidth(text: string, size: number): number {
  const lines = text.split('\n');
  let maxW = 0;
  for (const line of lines) {
    let w = 0;
    for (const ch of line) {
      w += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? size * 0.96 : size * 0.54;
    }
    if (w > maxW) maxW = w;
  }
  return Math.max(size, maxW);
}

export function estimateOpBox(op: DrawOp): RectBox {
  switch (op.op) {
    case 'text': {
      const w = estimateTextWidth(op.text, op.size);
      const lines = op.text.split('\n').length;
      const h = op.size * (1.22 * lines);
      const anchor = op.anchor ?? 'start';
      const x = anchor === 'middle' ? op.x - w / 2 : anchor === 'end' ? op.x - w : op.x;
      return { x, y: op.y - op.size * 0.88, w, h };
    }
    case 'math': {
      const cleanLen = Math.max(4, op.tex.replace(/\\[a-zA-Z]+|[{}\s]/g, 'x').length);
      return { x: op.x, y: op.y, w: cleanLen * op.size * 0.48, h: op.size * 1.55 };
    }
    case 'plot':
      return { x: op.x, y: op.y, w: op.w, h: op.h };
    case 'rect':
      return { x: op.x, y: op.y, w: op.w, h: op.h };
    case 'ellipse':
      return { x: op.cx - op.rx, y: op.cy - op.ry, w: op.rx * 2, h: op.ry * 2 };
    case 'line':
      return {
        x: Math.min(op.x1, op.x2),
        y: Math.min(op.y1, op.y2),
        w: Math.max(12, Math.abs(op.x2 - op.x1)),
        h: Math.max(12, Math.abs(op.y2 - op.y1)),
      };
    case 'path':
      return { x: 0, y: 0, w: 0, h: 0 };
  }
}

function overlapArea(a: RectBox, b: RectBox, pad = 12): number {
  const x1 = Math.max(a.x - pad, b.x);
  const y1 = Math.max(a.y - pad, b.y);
  const x2 = Math.min(a.x + a.w + pad, b.x + b.w);
  const y2 = Math.min(a.y + a.h + pad, b.y + b.h);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

function isInsideContainer(inner: RectBox, container: RectBox): boolean {
  const cx = inner.x + inner.w / 2;
  const cy = inner.y + inner.h / 2;
  return (
    cx >= container.x &&
    cx <= container.x + container.w &&
    cy >= container.y &&
    cy <= container.y + container.h &&
    inner.w <= container.w * 1.15 &&
    inner.h <= container.h * 1.1
  );
}

function shiftOp(op: DrawOp, dx: number, dy: number): DrawOp {
  if (op.op === 'text' || op.op === 'math' || op.op === 'plot') {
    return { ...op, x: Math.round(op.x + dx), y: Math.round(op.y + dy) };
  }
  return op;
}

function isWithinSafeCanvas(box: RectBox): boolean {
  return (
    box.x >= SAFE_MIN_X &&
    box.x + box.w <= SAFE_MAX_X &&
    box.y >= SAFE_MIN_Y &&
    box.y + box.h <= SAFE_MAX_Y
  );
}

/**
 * 2D Auto-Layout Anti-Collision Solver:
 * Detects overlapping text/math/plot elements against existing board elements
 * (while preserving intentional labels placed inside rect/ellipse containers)
 * and gently nudges colliding items to the nearest open slot in the 1600x900 safe zone.
 */
export function resolveStepCollisions(step: BoardStep, existingOps: DrawOp[]): { step: BoardStep; nextBoard: DrawOp[] } {
  const board = new Map<string, DrawOp>();
  for (const op of existingOps) {
    board.set(op.id, op);
  }

  // Pre-collect container shapes introduced in this step as well
  const stepContainers: RectBox[] = [];
  for (const op of step.ops) {
    if (op.op === 'rect' || op.op === 'ellipse') {
      stepContainers.push(estimateOpBox(op));
    }
  }

  const fixedOps: BoardOp[] = [];

  for (const rawOp of step.ops) {
    if (rawOp.op === 'erase') {
      if (rawOp.all) board.clear();
      for (const id of rawOp.ids) board.delete(id);
      fixedOps.push(rawOp);
      continue;
    }

    // Only auto-nudge text, math, and plot items; preserve geometric diagrams
    if (rawOp.op !== 'text' && rawOp.op !== 'math' && rawOp.op !== 'plot') {
      board.set(rawOp.id, rawOp);
      fixedOps.push(rawOp);
      continue;
    }

    const activeOps = [...board.values()].filter((o) => o.id !== rawOp.id);
    const containers = [
      ...stepContainers,
      ...activeOps.filter((o) => o.op === 'rect' || o.op === 'ellipse').map(estimateOpBox),
    ];
    const solidBoxes = activeOps
      .filter((o) => o.op === 'text' || o.op === 'math' || o.op === 'plot')
      .map(estimateOpBox);

    const initialBox = estimateOpBox(rawOp);
    const isContainerLabel =
      rawOp.op === 'text' && containers.some((c) => isInsideContainer(initialBox, c));

    const totalOverlap = (box: RectBox) =>
      solidBoxes.reduce((sum, other) => sum + overlapArea(box, other, 10), 0);

    let chosen: DrawOp = rawOp;
    const baseOverlap = totalOverlap(initialBox);

    if (!isContainerLabel && baseOverlap > 120) {
      // Spiral search for the closest collision-free slot (preferring downward shift first)
      const candidates: Array<[number, number]> = [];
      const stepsY = [46, 84, 126, -54, -96, 168, -140];
      const stepsX = [0, 80, -80, 180, -180, 300, -300];
      for (const dy of stepsY) {
        for (const dx of stepsX) {
          candidates.push([dx, dy]);
        }
      }
      candidates.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));

      let bestOp: DrawOp = rawOp;
      let bestScore = baseOverlap;

      for (const [dx, dy] of candidates) {
        const trial = shiftOp(rawOp, dx, dy);
        const box = estimateOpBox(trial);
        if (!isWithinSafeCanvas(box)) continue;
        const ov = totalOverlap(box);
        if (ov === 0) {
          bestOp = trial;
          bestScore = 0;
          break;
        }
        if (ov < bestScore * 0.6) {
          bestOp = trial;
          bestScore = ov;
        }
      }
      chosen = bestOp;
    }

    board.set(chosen.id, chosen);
    fixedOps.push(chosen);
  }

  return {
    step: { ...step, ops: fixedOps },
    nextBoard: [...board.values()],
  };
}
