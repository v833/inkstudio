import { z } from 'zod';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  type BoardOp,
  type BoardQuiz,
  type BoardStep,
  type SpeakerId,
} from './protocol.js';

const inkColorSchema = z.enum(['black', 'blue', 'red', 'green', 'orange']).catch('black');
const fillStyleSchema = z.enum(['none', 'hachure', 'solid']).catch('none');
const speakerSchema = z
  .enum(['feynman', 'critic', 'buddy'])
  .optional()
  .catch(undefined) as z.ZodType<SpeakerId | undefined>;

const clamp = (val: number, min: number, max: number) => Math.min(max, Math.max(min, val));
const safeId = (prefix: string, idx: number) => `${prefix}_${idx}_${Math.random().toString(36).slice(2, 6)}`;

const textOpSchema = z.object({
  op: z.literal('text'),
  id: z.string().min(1).optional(),
  say: z.string().optional(),
  speaker: speakerSchema,
  text: z.string().min(1),
  x: z.number().finite(),
  y: z.number().finite(),
  size: z.number().finite().default(36),
  color: inkColorSchema.default('black'),
  anchor: z.enum(['start', 'middle', 'end']).default('start'),
  page: z.number().int().positive().optional(),
});

const mathOpSchema = z.object({
  op: z.literal('math'),
  id: z.string().min(1).optional(),
  say: z.string().optional(),
  speaker: speakerSchema,
  tex: z.string().min(1),
  x: z.number().finite(),
  y: z.number().finite(),
  size: z.number().finite().default(44),
  color: inkColorSchema.default('black'),
});

const lineOpSchema = z.object({
  op: z.literal('line'),
  id: z.string().min(1).optional(),
  say: z.string().optional(),
  speaker: speakerSchema,
  x1: z.number().finite(),
  y1: z.number().finite(),
  x2: z.number().finite(),
  y2: z.number().finite(),
  color: inkColorSchema.default('black'),
  arrow: z.enum(['none', 'end', 'both']).default('none'),
  dash: z.boolean().default(false),
});

const rectOpSchema = z.object({
  op: z.literal('rect'),
  id: z.string().min(1).optional(),
  say: z.string().optional(),
  speaker: speakerSchema,
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
  color: inkColorSchema.default('black'),
  fill: fillStyleSchema.default('none'),
  portalTargetPage: z.number().int().positive().optional().catch(undefined),
  portalLabel: z.string().trim().min(1).max(32).optional().catch(undefined),
});

const ellipseOpSchema = z.object({
  op: z.literal('ellipse'),
  id: z.string().min(1).optional(),
  say: z.string().optional(),
  speaker: speakerSchema,
  cx: z.number().finite(),
  cy: z.number().finite(),
  rx: z.number().finite().positive(),
  ry: z.number().finite().positive(),
  color: inkColorSchema.default('black'),
  fill: fillStyleSchema.default('none'),
  portalTargetPage: z.number().int().positive().optional().catch(undefined),
  portalLabel: z.string().trim().min(1).max(32).optional().catch(undefined),
});

const pathOpSchema = z.object({
  op: z.literal('path'),
  id: z.string().min(1).optional(),
  say: z.string().optional(),
  speaker: speakerSchema,
  d: z.string().min(2),
  color: inkColorSchema.default('black'),
  width: z.number().finite().positive().default(3.4),
  fill: fillStyleSchema.default('none'),
});

const plotOpSchema = z.object({
  op: z.literal('plot'),
  id: z.string().min(1).optional(),
  say: z.string().optional(),
  speaker: speakerSchema,
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive().default(520),
  h: z.number().finite().positive().default(300),
  color: inkColorSchema.default('blue'),
  preset: z.enum(['wave', 'parabola', 'compound', 'line', 'gaussian']).catch('wave'),
  title: z.string().optional(),
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
  paramName: z.string().min(1).default('参数 k'),
  paramMin: z.number().finite().default(0.5),
  paramMax: z.number().finite().default(4),
  paramDefault: z.number().finite().default(1.5),
  paramStep: z.number().finite().positive().optional(),
  paramUnit: z.string().optional(),
});

const eraseOpSchema = z.object({
  op: z.literal('erase'),
  ids: z.array(z.string()).default([]),
  all: z.boolean().default(false),
  say: z.string().optional(),
  speaker: speakerSchema,
});

const rawOpSchema = z.discriminatedUnion('op', [
  textOpSchema,
  mathOpSchema,
  lineOpSchema,
  rectOpSchema,
  ellipseOpSchema,
  pathOpSchema,
  plotOpSchema,
  eraseOpSchema,
]);

const quizSchema = z.object({
  prompt: z.string().min(1),
  options: z
    .array(
      z.object({
        key: z.enum(['A', 'B', 'C']),
        label: z.string().min(1),
      }),
    )
    .min(2)
    .max(3),
  correct: z.enum(['A', 'B', 'C']),
  explanation: z.string().optional(),
});

export const rawStepSchema = z.object({
  type: z.literal('step').default('step'),
  title: z.string().optional(),
  speaker: speakerSchema,
  degraded: z.boolean().optional(),
  say: z.string().default(''),
  ops: z.array(z.unknown()).default([]),
  quiz: z.unknown().optional(),
});

export function sanitizeBoardOp(raw: unknown, idx: number): BoardOp | null {
  const parsed = rawOpSchema.safeParse(raw);
  if (!parsed.success) return null;
  const op = parsed.data;

  switch (op.op) {
    case 'text':
      return {
        ...op,
        id: op.id || safeId('txt', idx),
        x: clamp(op.x, 30, BOARD_WIDTH - 30),
        y: clamp(op.y, 40, BOARD_HEIGHT - 20),
        size: clamp(op.size, 18, 96),
      };
    case 'math':
      return {
        ...op,
        id: op.id || safeId('math', idx),
        x: clamp(op.x, 30, BOARD_WIDTH - 80),
        y: clamp(op.y, 30, BOARD_HEIGHT - 60),
        size: clamp(op.size, 20, 84),
      };
    case 'line':
      return {
        ...op,
        id: op.id || safeId('line', idx),
        x1: clamp(op.x1, 10, BOARD_WIDTH - 10),
        y1: clamp(op.y1, 10, BOARD_HEIGHT - 10),
        x2: clamp(op.x2, 10, BOARD_WIDTH - 10),
        y2: clamp(op.y2, 10, BOARD_HEIGHT - 10),
      };
    case 'rect':
      return {
        ...op,
        id: op.id || safeId('rect', idx),
        x: clamp(op.x, 10, BOARD_WIDTH - 20),
        y: clamp(op.y, 10, BOARD_HEIGHT - 20),
        w: clamp(op.w, 12, BOARD_WIDTH - 20),
        h: clamp(op.h, 12, BOARD_HEIGHT - 20),
      };
    case 'ellipse':
      return {
        ...op,
        id: op.id || safeId('ell', idx),
        cx: clamp(op.cx, 20, BOARD_WIDTH - 20),
        cy: clamp(op.cy, 20, BOARD_HEIGHT - 20),
        rx: clamp(op.rx, 8, BOARD_WIDTH / 2),
        ry: clamp(op.ry, 8, BOARD_HEIGHT / 2),
      };
    case 'path':
      return {
        ...op,
        id: op.id || safeId('path', idx),
        width: clamp(op.width, 1.5, 10),
      };
    case 'plot': {
      const minV = Math.min(op.paramMin, op.paramMax - 0.1);
      const maxV = Math.max(op.paramMax, minV + 0.1);
      return {
        ...op,
        id: op.id || safeId('plot', idx),
        x: clamp(op.x, 40, BOARD_WIDTH - 360),
        y: clamp(op.y, 60, BOARD_HEIGHT - 240),
        w: clamp(op.w, 320, 960),
        h: clamp(op.h, 220, 560),
        paramMin: minV,
        paramMax: maxV,
        paramDefault: clamp(op.paramDefault, minV, maxV),
      };
    }
    case 'erase':
      return op;
  }
}

export function sanitizeBoardStep(raw: unknown): BoardStep | null {
  const parsed = rawStepSchema.safeParse(raw);
  if (!parsed.success) return null;

  const ops: BoardOp[] = [];
  parsed.data.ops.forEach((item, idx) => {
    const clean = sanitizeBoardOp(item, idx);
    if (clean) ops.push(clean);
  });

  let quiz: BoardQuiz | undefined;
  if (parsed.data.quiz) {
    const qRes = quizSchema.safeParse(parsed.data.quiz);
    if (qRes.success) quiz = qRes.data;
  }

  if (!ops.length && !parsed.data.say.trim() && !quiz) return null;

  return {
    type: 'step',
    title: parsed.data.title?.trim() || undefined,
    ...(parsed.data.speaker ? { speaker: parsed.data.speaker } : {}),
    ...(parsed.data.degraded ? { degraded: true } : {}),
    say: parsed.data.say.trim(),
    ops,
    ...(quiz ? { quiz } : {}),
  };
}

export function extractStepTextChars(step: BoardStep): string {
  const chars = new Set<string>();
  for (const op of step.ops) {
    if (op.op === 'text') {
      for (const ch of op.text) {
        if (ch.trim()) chars.add(ch);
      }
    }
  }
  return [...chars].join('');
}
