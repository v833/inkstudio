/**
 * Executes instrumented JS with hard guards.
 *
 * SECURITY NOTE: this is a *robustness* sandbox, not a security boundary. Parameter
 * shadowing blocks direct global access, but `constructor` chains (e.g.
 * `[].constructor.constructor('return fetch')()`) and dynamic `import()` can still
 * reach network APIs. Run untrusted code in a sandboxed iframe if that matters.
 */

import type { CodeTraceResult, TraceFrame, TraceStackFrame, TraceValue } from './types';
import { instrumentJsForTrace } from './instrumenter';
import { formatCompact, safeCloneValue } from './serialize';

const SHADOWED_GLOBALS = [
  'window', 'document', 'self', 'globalThis', 'fetch', 'XMLHttpRequest', 'WebSocket',
  'importScripts', 'localStorage', 'sessionStorage', 'indexedDB', 'caches',
  'navigator', 'location', 'postMessage', 'Worker', 'SharedWorker', 'BroadcastChannel',
  'process', 'require', 'module', 'exports', 'Function',
] as const;

const MAX_LOG_ENTRIES = 20;
const MAX_STACK_DEPTH = 24;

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
    if (stack.length >= MAX_STACK_DEPTH) {
      throw new Error(`递归调用栈过深（超过 ${MAX_STACK_DEPTH} 层，位于 ${fn} 第 ${line} 行），已中止执行`);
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

  const pushLog = (...args: unknown[]) => {
    if (logs.length < MAX_LOG_ENTRIES) logs.push(args.map(formatCompact).join(' '));
  };
  const safeConsole = { log: pushLog, warn: pushLog, error: pushLog };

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
