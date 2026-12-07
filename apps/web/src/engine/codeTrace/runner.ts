/**
 * Runs the trace inside an isolated Web Worker so infinite loops can never freeze
 * the main thread. Falls back to synchronous execution where Worker is unavailable.
 */

import type { CodeTraceResult, CompileCodeOptions } from './types';
import { executeInstrumentedSync } from './sandbox';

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
    const worker = new Worker(new URL('../codeTraceWorker.ts', import.meta.url), { type: 'module' });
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
