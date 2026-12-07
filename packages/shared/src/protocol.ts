export type InkColor = 'black' | 'blue' | 'red' | 'green' | 'orange';
export type FillStyle = 'none' | 'hachure' | 'solid';
export type TextAnchor = 'start' | 'middle' | 'end';
export type ArrowType = 'none' | 'end' | 'both';
export type TutorStyle = 'feynman' | 'exam' | 'engineer';

export interface BaseDrawOp {
  id: string;
  say?: string;
}

export interface TextOp extends BaseDrawOp {
  op: 'text';
  text: string;
  x: number;
  y: number;
  size: number;
  color: InkColor;
  anchor?: TextAnchor;
  page?: number;
}

export interface MathOp extends BaseDrawOp {
  op: 'math';
  tex: string;
  x: number;
  y: number;
  size: number;
  color: InkColor;
}

export interface LineOp extends BaseDrawOp {
  op: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: InkColor;
  arrow?: ArrowType;
  dash?: boolean;
}

export interface RectOp extends BaseDrawOp {
  op: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  color: InkColor;
  fill?: FillStyle;
}

export interface EllipseOp extends BaseDrawOp {
  op: 'ellipse';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  color: InkColor;
  fill?: FillStyle;
}

export interface PathOp extends BaseDrawOp {
  op: 'path';
  d: string;
  color: InkColor;
  width?: number;
  fill?: FillStyle;
}

export type PlotPreset = 'wave' | 'parabola' | 'compound' | 'line' | 'gaussian';

export interface PlotOp extends BaseDrawOp {
  op: 'plot';
  x: number;
  y: number;
  w: number;
  h: number;
  color: InkColor;
  preset: PlotPreset;
  title?: string;
  xLabel?: string;
  yLabel?: string;
  paramName: string;
  paramMin: number;
  paramMax: number;
  paramDefault: number;
  paramStep?: number;
  paramUnit?: string;
}

export interface EraseOp {
  op: 'erase';
  ids: string[];
  all?: boolean;
  say?: string;
}

export type DrawOp = TextOp | MathOp | LineOp | RectOp | EllipseOp | PathOp | PlotOp;
export type BoardOp = DrawOp | EraseOp;

export interface BoardQuizOption {
  key: 'A' | 'B' | 'C';
  label: string;
}

export interface BoardQuiz {
  prompt: string;
  options: BoardQuizOption[];
  correct: 'A' | 'B' | 'C';
  explanation?: string;
}

export interface BoardStep {
  type: 'step';
  title?: string;
  say: string;
  ops: BoardOp[];
  quiz?: BoardQuiz;
}

export interface GlyphData {
  w: number;
  s: number[][];
}

export type GlyphMap = Record<string, GlyphData>;

export interface WordTiming {
  word: string;
  start: number;
  end: number;
}

export interface SpeechResponse {
  url?: string;
  audio?: string;
  mime?: string;
  words: WordTiming[];
}

export interface LessonVoiceEntry {
  src: string;
  words: WordTiming[];
}

export interface LessonPayload {
  intro: BoardStep[];
  replies: {
    right: BoardStep;
    wrong: BoardStep;
  };
  outro: BoardStep[];
  correct: 'A' | 'B';
  glyphs: GlyphMap;
  voices: Record<string, LessonVoiceEntry>;
}

export interface StreamBoardStepEvent {
  type: 'board_step';
  partId: string;
  index: number;
  step: BoardStep;
  glyphs: GlyphMap;
}

export interface StreamDoneEvent {
  type: 'done';
  partId: string;
}

export interface StreamErrorEvent {
  type: 'error';
  message: string;
}

export type MasteryLevel = 'unknown' | 'learning' | 'familiar' | 'mastered';

export interface OkfProfile {
  background: string[];
  interests: string[];
  preferredAnalogies: string[];
  avoidAnalogies: string[];
  notes: string;
  updatedAt: string;
}

export interface OkfConcept {
  id: string;
  title: string;
  domain: string[];
  mastery: MasteryLevel;
  masteryScore: number;
  lastReviewed: string;
  analogiesWorked: string[];
  avoidAnalogies: string[];
  misconceptions: string[];
  related: string[];
  sourceSessions: string[];
  body: string;
  rusty?: boolean;
}

export interface OkfAnchorRef {
  id: string;
  title: string;
  mastery: MasteryLevel;
  rusty?: boolean;
  analogiesWorked: string[];
  sourceSessionId?: string;
}

export interface StreamOkfContextEvent {
  type: 'okf_context';
  anchors: OkfAnchorRef[];
  backgroundUsed: string[];
  misconceptions: Array<{ conceptId: string; title: string; items: string[] }>;
}

export interface FeynmanEvalRequest {
  topic: string;
  spokenText: string;
  boardImageDataUrl?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface FeynmanEvalResponse {
  score: number;
  passed: boolean;
  praise: string;
  challengeQuestion: string;
  missingPoints: string[];
}

export interface OkfReviewItem {
  id: string;
  title: string;
  mastery: MasteryLevel;
  daysSinceReview: number;
  reason: string;
  misconceptions: string[];
  sourceSessionId?: string;
}

export type BoardStreamEvent = StreamOkfContextEvent | StreamBoardStepEvent | StreamDoneEvent | StreamErrorEvent;

export interface AttachmentPayload {
  kind: 'image' | 'text' | 'pdf';
  name: string;
  /** Data URL for images (e.g. data:image/jpeg;base64,...) */
  dataUrl?: string;
  /** Extracted plain text / code / paginated PDF text */
  text?: string;
}

export interface CircleSelection {
  opIds: string[];
  box: { x: number; y: number; w: number; h: number };
  summary: string[];
}

export interface StreamTutorRequest {
  sessionId?: string;
  prompt: string;
  style?: TutorStyle;
  currentBoardOps?: DrawOp[];
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  attachments?: AttachmentPayload[];
  circleSelection?: CircleSelection | null;
}

export interface StoredUserStroke {
  id: string;
  color: InkColor;
  pts: Array<[number, number]>;
}

export interface SessionRecord {
  id: string;
  title: string;
  style: TutorStyle;
  voiceId: string;
  steps: BoardStep[];
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userStrokes?: StoredUserStroke[];
  createdAt: number;
  updatedAt: number;
}

/** Lightweight list entry — omits the heavy steps/history/strokes payloads. */
export interface SessionSummary {
  id: string;
  title: string;
  style: TutorStyle;
  voiceId: string;
  stepCount: number;
  createdAt: number;
  updatedAt: number;
}

export const VOICE_PRESETS = [
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 温润女声', lang: 'zh' },
  { id: 'zh-CN-YunxiNeural', label: '云希 · 沉稳男声', lang: 'zh' },
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊 · 轻快女声', lang: 'zh' },
  { id: 'en-US-AriaNeural', label: 'Aria · English', lang: 'en' },
] as const;

export const TUTOR_STYLES: Array<{ id: TutorStyle; label: string; desc: string }> = [
  { id: 'feynman', label: '费曼通俗', desc: '多生活类比、图大字少、直觉优先' },
  { id: 'exam', label: '推导提分', desc: '公式严密、标注边界条件与易错点' },
  { id: 'engineer', label: '架构工程', desc: '框图/时序图/数据流与复杂度权衡' },
];

export const BOARD_WIDTH = 1600;
export const BOARD_HEIGHT = 900;
export const INK_COLORS: readonly InkColor[] = ['black', 'blue', 'red', 'green', 'orange'] as const;
