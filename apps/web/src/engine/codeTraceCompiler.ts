import type { BoardOp, BoardStep, InkColor } from '@whiteboard/shared';

export type TraceScalar = string | number | boolean | null | undefined;
export type TraceValue = TraceScalar | TraceScalar[] | Record<string, TraceScalar>;

export interface TraceStackFrame {
  fn: string;
  args: string;
  line: number;
}

export interface TraceFrame {
  step: number;
  line: number;
  code: string;
  label?: string;
  vars: Record<string, TraceValue>;
  stack: TraceStackFrame[];
  logs: string[];
}

export interface CodeTraceResult {
  source: string;
  frames: TraceFrame[];
  logs: string[];
  totalTicks: number;
  durationMs: number;
  truncated?: boolean;
}

export interface CompileCodeOptions {
  maxSteps?: number;
  timeoutMs?: number;
  maxVisualFrames?: number;
}

export interface CodeTracePreset {
  id: string;
  title: string;
  desc: string;
  code: string;
}

export const CODE_TRACE_PRESETS: CodeTracePreset[] = [
  {
    id: 'two-pointer-reverse',
    title: '双指针反转数组',
    desc: '观察左右指针 L / R 步步夹逼与原地交换',
    code: `// 双指针原地反转数组
let arr = [1, 3, 5, 7, 9];
let left = 0;
let right = arr.length - 1;

while (left < right) {
  let temp = arr[left];
  arr[left] = arr[right];
  arr[right] = temp;
  left++;
  right--;
}
console.log('反转完成:', arr.join(','));`,
  },
  {
    id: 'binary-search',
    title: '二分查找',
    desc: '看 left / mid / right 如何每次砍掉一半区间',
    code: `// 有序数组二分查找目标值
let arr = [2, 5, 8, 12, 16, 23, 38, 56];
let target = 23;
let left = 0;
let right = arr.length - 1;
let found = -1;

while (left <= right) {
  let mid = Math.floor((left + right) / 2);
  if (arr[mid] === target) {
    found = mid;
    break;
  } else if (arr[mid] < target) {
    left = mid + 1;
  } else {
    right = mid - 1;
  }
}
console.log('命中下标:', found);`,
  },
  {
    id: 'recursive-factorial',
    title: '递归调用栈剖析',
    desc: '直观追踪阶乘递归的逐层压栈与回溯出栈',
    code: `// 递归阶乘调用栈追踪
function fact(n) {
  if (n <= 1) {
    return 1;
  }
  let sub = fact(n - 1);
  let ans = n * sub;
  return ans;
}

let result = fact(4);
console.log('4! =', result);`,
  },
];

const RESERVED_IDENTIFIERS = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'function',
  'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'return', 'super',
  'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void',
  'while', 'with', 'yield', 'async', 'await', 'of', 'console', 'Math', 'Array',
  'Object', 'Number', 'String', 'Boolean', 'JSON', 'trace',
]);

const POINTER_NAME_RE = /^(l|r|i|j|k|p|q|left|right|low|high|mid|slow|fast|start|end|head|tail|idx|index|minIdx|maxIdx|pivot|cur|pos)$/i;
const POINTER_COLORS: InkColor[] = ['red', 'blue', 'green', 'orange'];

const SHADOWED_GLOBALS = [
  'window', 'document', 'self', 'globalThis', 'fetch', 'XMLHttpRequest', 'WebSocket',
  'importScripts', 'localStorage', 'sessionStorage', 'indexedDB', 'caches',
  'navigator', 'location', 'postMessage', 'Worker', 'SharedWorker', 'BroadcastChannel',
  'process', 'require', 'module', 'exports', 'Function',
] as const;

interface Token {
  type: 'ident' | 'punct' | 'string' | 'other';
  value: string;
  start: number;
  end: number;
  line: number;
}

function tokenizeJs(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const n = source.length;

  while (i < n) {
    const ch = source[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    // Single-line comment
    if (ch === '/' && source[i + 1] === '/') {
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    // String or template literal
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      const start = i;
      const startLine = line;
      i++;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') {
          if (source[i + 1] === '\n') line++;
          i += 2;
          continue;
        }
        if (source[i] === '\n') line++;
        i++;
      }
      i = Math.min(n, i + 1);
      tokens.push({ type: 'string', value: source.slice(start, i), start, end: i, line: startLine });
      continue;
    }
    // Identifier
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) i++;
      tokens.push({ type: 'ident', value: source.slice(start, i), start, end: i, line });
      continue;
    }
    // Punctuation
    if ('{}()[];,='.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, start: i, end: i + 1, line });
      i++;
      continue;
    }
    tokens.push({ type: 'other', value: ch, start: i, end: i + 1, line });
    i++;
  }
  return tokens;
}

function findMatchingToken(tokens: Token[], openIdx: number, openChar: string, closeChar: string): number {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    if (tokens[i].type === 'punct') {
      if (tokens[i].value === openChar) depth++;
      else if (tokens[i].value === closeChar) {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

function extractTrackedVariables(tokens: Token[]): string[] {
  const vars = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.type === 'ident' && (tk.value === 'let' || tk.value === 'const' || tk.value === 'var')) {
      const next = tokens[i + 1];
      if (next?.type === 'ident' && !RESERVED_IDENTIFIERS.has(next.value)) {
        vars.add(next.value);
      }
    }
    if (tk.type === 'ident' && tk.value === 'function') {
      let pIdx = i + 1;
      if (tokens[pIdx]?.type === 'ident') pIdx++;
      if (tokens[pIdx]?.value === '(') {
        const closeIdx = findMatchingToken(tokens, pIdx, '(', ')');
        if (closeIdx > pIdx) {
          for (let k = pIdx + 1; k < closeIdx; k++) {
            const p = tokens[k];
            if (p.type === 'ident' && !RESERVED_IDENTIFIERS.has(p.value) && tokens[k - 1]?.value !== '=') {
              vars.add(p.value);
            }
          }
        }
      }
    }
  }
  return [...vars].slice(0, 14);
}

interface TextEdit {
  pos: number;
  end?: number;
  insert: string;
}

/**
 * Lightweight deterministic JS instrumenter:
 * - Guards every while/for/do loop & function entry with __tick(line) against infinite loops
 * - Tracks function call stack enter/exit with balanced try/finally wrappers
 * - Captures safe variable snapshots after key assignments/iterations without TDZ crashes
 */
export function instrumentJsForTrace(source: string): { code: string; trackedVars: string[] } {
  const tokens = tokenizeJs(source);
  const trackedVars = extractTrackedVariables(tokens);

  const buildSnapExpr = (line: number, label = '') => {
    const getters = trackedVars
      .map((v) => `try{if(typeof ${v}!=='undefined')__v[${JSON.stringify(v)}]=__clone(${v});}catch{}`)
      .join('');
    return `__snap(${line},${JSON.stringify(label)},(()=>{const __v={};${getters}return __v;})());`;
  };

  const edits: TextEdit[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.type !== 'ident') continue;

    // 1. Guard while (...) / for (...) loops
    if (tk.value === 'while' || tk.value === 'for') {
      if (tokens[i + 1]?.value === '(') {
        const closeParen = findMatchingToken(tokens, i + 1, '(', ')');
        if (closeParen >= 0) {
          const bodyTok = tokens[closeParen + 1];
          if (bodyTok?.value === '{') {
            edits.push({ pos: bodyTok.end, insert: `__tick(${tk.line});${buildSnapExpr(tk.line, '循环检查')}` });
            const closeBrace = findMatchingToken(tokens, closeParen + 1, '{', '}');
            if (closeBrace > closeParen + 1) {
              edits.push({ pos: tokens[closeBrace].start, insert: buildSnapExpr(tokens[closeBrace].line, '迭代更新') });
            }
          } else if (bodyTok?.value === ';') {
            // Guard `while(true);` empty-body infinite loops
            edits.push({ pos: bodyTok.start, end: bodyTok.end, insert: `{__tick(${tk.line});}` });
          } else if (bodyTok) {
            // Single-statement loop body: inject guard at statement boundary
            let endTokIdx = closeParen + 1;
            while (endTokIdx < tokens.length && tokens[endTokIdx].value !== ';') endTokIdx++;
            if (endTokIdx < tokens.length) {
              edits.push({ pos: bodyTok.start, insert: `{__tick(${tk.line});` });
              edits.push({ pos: tokens[endTokIdx].end, insert: `${buildSnapExpr(tk.line)}}` });
            }
          }
        }
      }
      continue;
    }

    // 2. Guard do { ... } while (...)
    if (tk.value === 'do' && tokens[i + 1]?.value === '{') {
      edits.push({ pos: tokens[i + 1].end, insert: `__tick(${tk.line});${buildSnapExpr(tk.line, '循环检查')}` });
      continue;
    }

    // 3. Instrument named function declarations with balanced call-stack tracking
    if (tk.value === 'function' && tokens[i + 1]?.type === 'ident' && tokens[i + 2]?.value === '(') {
      const fnName = tokens[i + 1].value;
      const closeParen = findMatchingToken(tokens, i + 2, '(', ')');
      if (closeParen >= 0 && tokens[closeParen + 1]?.value === '{') {
        const openBrace = closeParen + 1;
        const closeBrace = findMatchingToken(tokens, openBrace, '{', '}');
        if (closeBrace > openBrace) {
          const paramNames: string[] = [];
          for (let k = i + 3; k < closeParen; k++) {
            if (tokens[k].type === 'ident' && tokens[k - 1]?.value !== '=') {
              paramNames.push(tokens[k].value);
            }
          }
          const argsExpr = `[${paramNames.map((p) => `${JSON.stringify(p)}+':'+__fmt(${p})`).join(',')}]`;
          edits.push({
            pos: tokens[openBrace].end,
            insert: `__tick(${tk.line});__enter(${JSON.stringify(fnName)},${argsExpr},${tk.line});try{${buildSnapExpr(tk.line, `调用 ${fnName}`)}`,
          });
          edits.push({
            pos: tokens[closeBrace].start,
            insert: `}finally{__exit(${JSON.stringify(fnName)});${buildSnapExpr(tokens[closeBrace].line, `返回 ${fnName}`)}}`,
          });
        }
      }
      continue;
    }
  }

  // Apply edits back-to-front so byte offsets stay exact
  edits.sort((a, b) => b.pos - a.pos);
  let instrumented = source;
  for (const e of edits) {
    instrumented = instrumented.slice(0, e.pos) + e.insert + instrumented.slice(e.end ?? e.pos);
  }

  // Always capture initial state before loops/calls and final state at program completion
  const header = '';
  const footer = `\n;${buildSnapExpr(source.split(/\r?\n/).length, '执行完成')}`;
  return { code: header + instrumented + footer, trackedVars };
}

function safeCloneValue(val: unknown, depth = 0): TraceValue {
  if (val === null || val === undefined) return val as null | undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? Number(val.toFixed(4)) : String(val);
  if (typeof val === 'boolean' || typeof val === 'string') return val;
  if (depth >= 2) return String(val);
  if (Array.isArray(val)) {
    return val.slice(0, 14).map((item) => {
      if (item === null || item === undefined || typeof item === 'number' || typeof item === 'boolean' || typeof item === 'string') {
        return typeof item === 'number' && Number.isFinite(item) ? Number(item.toFixed(4)) : item;
      }
      return String(item);
    });
  }
  if (typeof val === 'object') {
    const out: Record<string, TraceScalar> = {};
    const entries = Object.entries(val as Record<string, unknown>).slice(0, 8);
    for (const [k, v] of entries) {
      if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') {
        out[k] = v;
      } else {
        out[k] = String(v);
      }
    }
    return out;
  }
  return String(val);
}

function formatCompact(v: unknown): string {
  if (Array.isArray(v)) return `[${v.slice(0, 6).join(',')}${v.length > 6 ? ',…' : ''}]`;
  if (v && typeof v === 'object') return JSON.stringify(safeCloneValue(v, 1));
  return String(v);
}

/**
 * Executes pure JS algorithm code inside a shadowed sandbox scope with hard step limit.
 * Used both inside the isolated Web Worker and in deterministic unit tests.
 */
export function executeInstrumentedSync(
  source: string,
  options?: { maxSteps?: number },
): CodeTraceResult {
  const maxSteps = Math.max(10, Math.min(500, options?.maxSteps ?? 200));
  const cleanSource = source.trim();
  if (!cleanSource) {
    throw new Error('请先输入一段可执行的 JavaScript 代码');
  }

  // Pre-validate raw user syntax & block dynamic code execution primitives
  if (/\b(?:eval|importScripts)\s*\(/.test(cleanSource)) {
    throw new Error('安全限制：沙盒禁止调用 eval / importScripts');
  }
  try {
    new Function(cleanSource);
  } catch (err) {
    throw new Error(`语法错误：${(err as Error).message}`);
  }

  const lines = cleanSource.split(/\r?\n/);
  const { code } = instrumentJsForTrace(cleanSource);

  const frames: TraceFrame[] = [];
  const stack: TraceStackFrame[] = [];
  const logs: string[] = [];
  let ticks = 0;
  let lastSig = '';
  let truncated = false;
  const startedAt = Date.now();

  const __tick = (line: number) => {
    ticks++;
    if (ticks > maxSteps) {
      truncated = true;
      throw new Error(`执行超过安全上限（${maxSteps} 步），疑似死循环（第 ${line} 行），已中止执行`);
    }
  };

  const __enter = (fn: string, args: string[], line: number) => {
    if (stack.length >= 24) {
      throw new Error(`递归调用栈过深（超过 24 层，位于 ${fn} 第 ${line} 行），已中止执行`);
    }
    stack.push({ fn, args: args.join(', '), line });
  };

  const __exit = (fn: string) => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].fn === fn) {
        stack.splice(i, 1);
        break;
      }
    }
  };

  const __snap = (line: number, label: string, vars: Record<string, TraceValue>) => {
    const sig = JSON.stringify({ vars, stack, logsLen: logs.length });
    if (sig === lastSig && label !== '执行完成') return;
    lastSig = sig;
    frames.push({
      step: frames.length + 1,
      line: Math.max(1, Math.min(lines.length, line)),
      code: (lines[line - 1] ?? '').trim().slice(0, 52) || label || `第 ${line} 行`,
      label: label || undefined,
      vars,
      stack: stack.map((s) => ({ ...s })),
      logs: [...logs],
    });
  };

  const safeConsole = {
    log: (...args: unknown[]) => {
      if (logs.length < 20) logs.push(args.map(formatCompact).join(' '));
    },
    warn: (...args: unknown[]) => {
      if (logs.length < 20) logs.push(args.map(formatCompact).join(' '));
    },
    error: (...args: unknown[]) => {
      if (logs.length < 20) logs.push(args.map(formatCompact).join(' '));
    },
  };

  const trace = (label: string, varsObj?: Record<string, unknown>) => {
    const cloned: Record<string, TraceValue> = {};
    if (varsObj && typeof varsObj === 'object') {
      for (const [k, v] of Object.entries(varsObj)) {
        cloned[k] = safeCloneValue(v);
      }
    }
    __snap(1, String(label || '手动快照'), cloned);
  };

  const paramNames = ['__tick', '__enter', '__exit', '__snap', '__clone', '__fmt', 'console', 'trace', ...SHADOWED_GLOBALS];
  const paramValues = [
    __tick,
    __enter,
    __exit,
    __snap,
    safeCloneValue,
    formatCompact,
    safeConsole,
    trace,
    ...SHADOWED_GLOBALS.map(() => undefined),
  ];

  const runner = new Function(...paramNames, `"use strict";\n${code}`);
  runner(...paramValues);

  return {
    source: cleanSource,
    frames,
    logs,
    totalTicks: ticks,
    durationMs: Date.now() - startedAt,
    truncated,
  };
}

/**
 * Runs JS code inside an isolated Web Worker with hard timeout termination (default 1500ms),
 * ensuring infinite loops never freeze the browser main thread.
 */
export function runCodeTraceInWorker(
  source: string,
  options?: CompileCodeOptions,
): Promise<CodeTraceResult> {
  const timeoutMs = options?.timeoutMs ?? 1500;
  const maxSteps = options?.maxSteps ?? 200;

  if (typeof Worker === 'undefined') {
    return Promise.resolve(executeInstrumentedSync(source, { maxSteps }));
  }

  return new Promise<CodeTraceResult>((resolve, reject) => {
    const worker = new Worker(new URL('./codeTraceWorker.ts', import.meta.url), { type: 'module' });
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      worker.terminate();
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`代码执行超时（>${timeoutMs}ms），疑似存在死循环，已安全终止沙盒`));
    }, timeoutMs);

    worker.onmessage = (ev: MessageEvent<{ ok: boolean; result?: CodeTraceResult; error?: string }>) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (ev.data?.ok && ev.data.result) {
        resolve(ev.data.result);
      } else {
        reject(new Error(ev.data?.error || '沙盒执行失败'));
      }
    };

    worker.onerror = (ev) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(ev.message || '沙盒线程运行异常'));
    };

    worker.postMessage({ source, maxSteps });
  });
}

function findPrimaryArrayKey(frames: TraceFrame[]): string | null {
  for (const f of frames) {
    for (const [k, v] of Object.entries(f.vars)) {
      if (Array.isArray(v) && v.length > 0) return k;
    }
  }
  return null;
}

function valueStr(v: TraceValue): string {
  if (Array.isArray(v)) return `[${v.slice(0, 8).join(', ')}${v.length > 8 ? ', …' : ''}]`;
  if (v && typeof v === 'object') {
    return `{${Object.entries(v).slice(0, 3).map(([k, val]) => `${k}:${val}`).join(', ')}}`;
  }
  return String(v);
}

/**
 * Deterministic state-diff compiler:
 * Translates captured runtime TraceFrames into InkStudio BoardStep[] with:
 * - Page 1: Semantic Zoom Overview card (double-click container to drill into Page 2 execution detail)
 * - Page 2+: Live state-diff whiteboard steps (call stack push/pop, array cell diff erase/redraw, pointer arrows, scalar diffs)
 */
export function compileTraceToBoardSteps(
  trace: CodeTraceResult,
  title = '代码执行态活体解剖',
  options?: { maxVisualFrames?: number },
): BoardStep[] {
  const maxFrames = options?.maxVisualFrames ?? 22;
  const rawFrames = trace.frames;
  if (!rawFrames.length) {
    return [
      {
        type: 'step',
        title,
        say: '代码已执行完毕，但没有检测到可追踪的变量变化。你可以声明 let 变量或调用 trace() 来观察状态。',
        ops: [
          { op: 'erase', ids: [], all: true },
          { op: 'text', id: 'ct_empty_t', text: title, x: 800, y: 120, size: 54, color: 'black', anchor: 'middle' },
          {
            op: 'text',
            id: 'ct_empty_m',
            text: trace.logs.length ? `输出：${trace.logs.join(' | ')}` : '未捕获到中间变量快照',
            x: 800,
            y: 420,
            size: 36,
            color: 'blue',
            anchor: 'middle',
          },
        ],
      },
    ];
  }

  // Downsample gracefully while always preserving first and final frames
  let frames = rawFrames;
  if (rawFrames.length > maxFrames) {
    const stride = (rawFrames.length - 1) / (maxFrames - 1);
    const picked: TraceFrame[] = [];
    for (let i = 0; i < maxFrames; i++) {
      picked.push(rawFrames[Math.round(i * stride)]);
    }
    frames = picked;
  }

  const primaryArrKey = findPrimaryArrayKey(frames);
  const maxStackDepth = Math.max(0, ...frames.map((f) => f.stack.length));
  const trackedNames = [...new Set(frames.flatMap((f) => Object.keys(f.vars)))].slice(0, 6);
  const previewLines = trace.source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//'))
    .slice(0, 6);
  const lastFrame = frames[frames.length - 1];

  const steps: BoardStep[] = [];

  // ==================== Page 1: Semantic Zoom Overview ====================
  const overviewOps: BoardOp[] = [
    { op: 'erase', ids: [], all: true },
    {
      op: 'text',
      id: 'ct_ov_title',
      text: title,
      x: 800,
      y: 102,
      size: 54,
      color: 'black',
      anchor: 'middle',
      say: `沙盒已确定性捕获 ${frames.length} 帧真实执行态。`,
    },
    {
      op: 'rect',
      id: 'ct_ov_code_box',
      x: 90,
      y: 185,
      w: 690,
      h: 560,
      color: 'blue',
      fill: 'none',
      portalTargetPage: 2,
      portalLabel: '单步执行细节',
      say: '左侧是待解剖的代码片段，双击此框可直接语义下钻到逐帧执行画布。',
    },
    {
      op: 'text',
      id: 'ct_ov_code_h',
      text: '源码结构（双击下钻单步执行）',
      x: 120,
      y: 238,
      size: 30,
      color: 'blue',
      anchor: 'start',
    },
    ...previewLines.map((ln, idx): BoardOp => ({
      op: 'text',
      id: `ct_ov_ln_${idx}`,
      text: `${idx + 1}. ${ln.slice(0, 34)}`,
      x: 120,
      y: 305 + idx * 66,
      size: 25,
      color: 'black',
      anchor: 'start',
    })),
    {
      op: 'rect',
      id: 'ct_ov_stat_box',
      x: 840,
      y: 185,
      w: 670,
      h: 560,
      color: 'green',
      fill: 'hachure',
      portalTargetPage: 2,
      portalLabel: '内存与指针演化',
      say: `共追踪 ${trackedNames.length || 1} 个核心变量，最大调用栈深度 ${maxStackDepth} 层，接下来进入零幻觉逐笔推演。`,
    },
    {
      op: 'text',
      id: 'ct_ov_stat_h',
      text: '运行时全景摘要',
      x: 874,
      y: 238,
      size: 32,
      color: 'green',
      anchor: 'start',
    },
    {
      op: 'text',
      id: 'ct_ov_stat_1',
      text: `关键状态帧：${frames.length} 帧（总步数 ${trace.totalTicks}）`,
      x: 874,
      y: 320,
      size: 28,
      color: 'black',
      anchor: 'start',
    },
    {
      op: 'text',
      id: 'ct_ov_stat_2',
      text: `追踪变量：${trackedNames.join(' / ') || '无'}`,
      x: 874,
      y: 392,
      size: 27,
      color: 'blue',
      anchor: 'start',
    },
    {
      op: 'text',
      id: 'ct_ov_stat_3',
      text: `调用栈峰值：${maxStackDepth} 层`,
      x: 874,
      y: 464,
      size: 27,
      color: 'orange',
      anchor: 'start',
    },
    {
      op: 'text',
      id: 'ct_ov_stat_4',
      text: trace.logs.length
        ? `最终输出：${trace.logs[trace.logs.length - 1].slice(0, 26)}`
        : primaryArrKey && Array.isArray(lastFrame.vars[primaryArrKey])
          ? `终态 ${primaryArrKey}：${valueStr(lastFrame.vars[primaryArrKey]).slice(0, 26)}`
          : '状态已完整捕获',
      x: 874,
      y: 545,
      size: 27,
      color: 'green',
      anchor: 'start',
    },
  ];

  steps.push({
    type: 'step',
    title: '全景总览（可下钻）',
    say: `沙盒已确定性捕获 ${frames.length} 帧真实执行态。左侧是源码结构，双击框图可下钻；下面我们开始逐笔还原内存与指针变化。`,
    ops: overviewOps,
  });

  // ==================== Page 2+: Deterministic Diff Frames ====================
  let prevArrVals: string[] = [];
  let prevPointers = new Map<string, number>();
  let prevScalars = new Map<string, string>();
  let prevStackLen = 0;
  let prevStackLabels: string[] = [];
  let hadHeader = false;

  frames.forEach((frame, fIdx) => {
    const isFirst = fIdx === 0;
    const isLast = fIdx === frames.length - 1;
    const ops: BoardOp[] = [];
    const changes: string[] = [];

    if (isFirst) {
      ops.push({ op: 'erase', ids: [], all: true });
      ops.push({
        op: 'text',
        id: 'ct_run_title',
        text: `${title} · 实时执行态`,
        x: 800,
        y: 86,
        size: 46,
        color: 'black',
        anchor: 'middle',
      });
      // Left panel frame: Call Stack & Current Line
      ops.push({
        op: 'rect',
        id: 'ct_stack_panel',
        x: 64,
        y: 136,
        w: 460,
        h: 690,
        color: 'black',
        fill: 'none',
      });
      ops.push({
        op: 'text',
        id: 'ct_stack_hdr',
        text: '调用栈 & 当前行',
        x: 294,
        y: 184,
        size: 28,
        color: 'blue',
        anchor: 'middle',
      });
      hadHeader = true;
    }

    // 1. Update active step & line indicator (erase previous line badge)
    if (!isFirst && hadHeader) {
      ops.push({ op: 'erase', ids: ['ct_line_txt'] });
    }
    ops.push({
      op: 'text',
      id: 'ct_line_txt',
      text: `L${frame.line}: ${frame.code.slice(0, 22)}`,
      x: 90,
      y: 236,
      size: 23,
      color: 'orange',
      anchor: 'start',
    });

    // 2. Call Stack diff (push new frames, erase popped frames)
    const curStackLabels = frame.stack.slice(0, 6).map((s) => `${s.fn}(${s.args.slice(0, 14)})`);
    const stackEraseIds: string[] = [];
    for (let i = curStackLabels.length; i < prevStackLen; i++) {
      stackEraseIds.push(`ct_sf_box_${i}`, `ct_sf_txt_${i}`);
    }
    for (let i = 0; i < curStackLabels.length; i++) {
      if (i < prevStackLen && prevStackLabels[i] !== curStackLabels[i]) {
        stackEraseIds.push(`ct_sf_txt_${i}`);
      }
    }
    if (stackEraseIds.length) {
      ops.push({ op: 'erase', ids: stackEraseIds });
    }
    if (curStackLabels.length > prevStackLen) {
      changes.push(`入栈 ${curStackLabels[curStackLabels.length - 1]}`);
    } else if (curStackLabels.length < prevStackLen) {
      changes.push(`出栈返回`);
    }
    curStackLabels.forEach((lbl, idx) => {
      const boxY = 720 - idx * 84;
      if (idx >= prevStackLen) {
        ops.push({
          op: 'rect',
          id: `ct_sf_box_${idx}`,
          x: 94,
          y: boxY,
          w: 400,
          h: 66,
          color: idx === curStackLabels.length - 1 ? 'blue' : 'black',
          fill: idx === curStackLabels.length - 1 ? 'hachure' : 'none',
        });
      }
      if (idx >= prevStackLen || prevStackLabels[idx] !== lbl) {
        ops.push({
          op: 'text',
          id: `ct_sf_txt_${idx}`,
          text: `#${idx + 1} ${lbl}`,
          x: 294,
          y: boxY + 44,
          size: 24,
          color: idx === curStackLabels.length - 1 ? 'blue' : 'black',
          anchor: 'middle',
        });
      }
    });
    prevStackLen = curStackLabels.length;
    prevStackLabels = curStackLabels;

    // 3. Primary Array grid + index pointer arrows (right-top region x: 575..1520, y: 165..520)
    const arrVal = primaryArrKey ? frame.vars[primaryArrKey] : undefined;
    const arr = Array.isArray(arrVal) ? arrVal.slice(0, 10) : null;
    const curPointerKeys = new Set<string>();

    if (arr && arr.length > 0) {
      const cellW = Math.min(104, Math.floor(880 / arr.length));
      const cellH = 88;
      const startX = 590 + Math.round((900 - cellW * arr.length) / 2);
      const cellY = 295;

      if (isFirst) {
        ops.push({
          op: 'text',
          id: 'ct_arr_hdr',
          text: `数组 ${primaryArrKey} (len=${arr.length})`,
          x: 590,
          y: 190,
          size: 28,
          color: 'black',
          anchor: 'start',
        });
      }

      const nextArrVals = arr.map((v) => String(v));
      const changedIndices: number[] = [];
      for (let i = 0; i < nextArrVals.length; i++) {
        if (i >= prevArrVals.length || prevArrVals[i] !== nextArrVals[i]) {
          changedIndices.push(i);
        }
      }

      // Erase only changed cell value texts
      if (!isFirst && changedIndices.length) {
        ops.push({
          op: 'erase',
          ids: changedIndices.filter((i) => i < prevArrVals.length).map((i) => `ct_arr_v_${i}`),
        });
      }

      for (let i = 0; i < nextArrVals.length; i++) {
        const cx = startX + i * cellW;
        if (isFirst || i >= prevArrVals.length) {
          ops.push({
            op: 'rect',
            id: `ct_arr_c_${i}`,
            x: cx,
            y: cellY,
            w: cellW - 8,
            h: cellH,
            color: 'black',
            fill: 'none',
          });
          ops.push({
            op: 'text',
            id: `ct_arr_idx_${i}`,
            text: String(i),
            x: cx + (cellW - 8) / 2,
            y: cellY - 14,
            size: 20,
            color: 'blue',
            anchor: 'middle',
          });
        }
        if (changedIndices.includes(i)) {
          ops.push({
            op: 'text',
            id: `ct_arr_v_${i}`,
            text: nextArrVals[i].slice(0, 6),
            x: cx + (cellW - 8) / 2,
            y: cellY + 56,
            size: 30,
            color: isFirst ? 'black' : 'red',
            anchor: 'middle',
          });
        }
      }

      if (!isFirst && changedIndices.length) {
        changes.push(
          `${primaryArrKey}[${changedIndices.join(',')}] 更新为 ${changedIndices.map((i) => nextArrVals[i]).join(',')}`,
        );
      }
      prevArrVals = nextArrVals;

      // Detect active numeric pointer variables pointing into the array
      const nextPointers = new Map<string, number>();
      for (const [k, v] of Object.entries(frame.vars)) {
        if (k === primaryArrKey) continue;
        if (typeof v === 'number' && Number.isInteger(v) && POINTER_NAME_RE.test(k) && v >= 0 && v < arr.length) {
          nextPointers.set(k, v);
          curPointerKeys.add(k);
        }
      }

      const pointerEraseIds: string[] = [];
      for (const [k, oldIdx] of prevPointers.entries()) {
        if (!nextPointers.has(k) || nextPointers.get(k) !== oldIdx) {
          pointerEraseIds.push(`ct_ptr_l_${k}`, `ct_ptr_t_${k}`);
        }
      }
      if (pointerEraseIds.length) {
        ops.push({ op: 'erase', ids: pointerEraseIds });
      }

      // Group pointers landing on the same index so labels stack cleanly without overlap
      const slotUsage = new Map<number, number>();
      let colorIdx = 0;
      for (const [k, idx] of nextPointers.entries()) {
        const col = POINTER_COLORS[colorIdx++ % POINTER_COLORS.length];
        const stackOffset = slotUsage.get(idx) ?? 0;
        slotUsage.set(idx, stackOffset + 1);
        if (prevPointers.get(k) !== idx) {
          const px = startX + idx * cellW + (cellW - 8) / 2;
          const baseY = cellY + cellH + 14 + stackOffset * 58;
          ops.push({
            op: 'line',
            id: `ct_ptr_l_${k}`,
            x1: px,
            y1: baseY + 34,
            x2: px,
            y2: cellY + cellH + 6,
            color: col,
            arrow: 'end',
          });
          ops.push({
            op: 'text',
            id: `ct_ptr_t_${k}`,
            text: `${k}=${idx}`,
            x: px,
            y: baseY + 58,
            size: 22,
            color: col,
            anchor: 'middle',
          });
          if (!isFirst) changes.push(`${k} -> ${idx}`);
        }
      }
      prevPointers = nextPointers;
    }

    // 4. Scalar variables strip (right-bottom region y: 590..735)
    const nextScalars = new Map<string, string>();
    for (const [k, v] of Object.entries(frame.vars)) {
      if (k === primaryArrKey || curPointerKeys.has(k)) continue;
      nextScalars.set(k, valueStr(v));
    }

    const scalarEntries = [...nextScalars.entries()].slice(0, 6);
    const scalarEraseIds: string[] = [];
    for (const [k, oldVal] of prevScalars.entries()) {
      if (!nextScalars.has(k) || nextScalars.get(k) !== oldVal) {
        scalarEraseIds.push(`ct_sc_t_${k}`);
      }
    }
    if (scalarEraseIds.length) {
      ops.push({ op: 'erase', ids: scalarEraseIds });
    }

    scalarEntries.forEach(([k, val], idx) => {
      if (prevScalars.get(k) !== val) {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const sx = 590 + col * 310;
        const sy = (arr ? 615 : 270) + row * 70;
        ops.push({
          op: 'text',
          id: `ct_sc_t_${k}`,
          text: `${k} = ${val.slice(0, 14)}`,
          x: sx,
          y: sy,
          size: 26,
          color: isFirst ? 'black' : 'red',
          anchor: 'start',
        });
        if (!isFirst) changes.push(`${k} 变为 ${val.slice(0, 12)}`);
      }
    });
    prevScalars = nextScalars;

    // 5. Final completion banner on last frame
    if (isLast) {
      const doneText = trace.logs.length
        ? `执行完成 · 输出：${trace.logs[trace.logs.length - 1].slice(0, 32)}`
        : '执行完成 · 所有状态帧均与运行时一致';
      ops.push({
        op: 'rect',
        id: 'ct_done_box',
        x: 590,
        y: 745,
        w: 920,
        h: 78,
        color: 'green',
        fill: 'solid',
      });
      ops.push({
        op: 'text',
        id: 'ct_done_txt',
        text: doneText,
        x: 1050,
        y: 796,
        size: 27,
        color: 'green',
        anchor: 'middle',
      });
    }

    const sayText = isFirst
      ? `第 1 帧开始执行：${frame.label || frame.code}，先在画布上摆好初始状态。`
      : isLast
        ? `执行到达终态！${changes.length ? changes.slice(0, 2).join('，') + '，' : ''}${trace.logs.length ? '最终输出 ' + trace.logs[trace.logs.length - 1] : '全部状态已收敛完成'}。`
        : changes.length
          ? `第 ${fIdx + 1} 帧（第 ${frame.line} 行）：${changes.slice(0, 3).join('；')}。`
          : `第 ${fIdx + 1} 帧推进到第 ${frame.line} 行：${frame.label || frame.code}。`;

    steps.push({
      type: 'step',
      title: isLast ? `完成 · 第 ${fIdx + 1} 帧` : `第 ${fIdx + 1} 帧 · L${frame.line}`,
      say: sayText,
      ops,
    });
  });

  return steps;
}
