/// <reference lib="webworker" />
import { executeInstrumentedSync } from './codeTraceCompiler';

self.onmessage = (ev: MessageEvent<{ source: string; maxSteps?: number }>) => {
  try {
    const result = executeInstrumentedSync(ev.data?.source ?? '', {
      maxSteps: ev.data?.maxSteps ?? 200,
    });
    self.postMessage({ ok: true, result });
  } catch (err) {
    self.postMessage({
      ok: false,
      error: (err as Error)?.message || '代码沙盒执行出错',
    });
  }
};
