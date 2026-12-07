/**
 * Public entry point for the code-trace pipeline.
 *
 *   source code
 *     -> instrumenter  (inject __tick / __enter / __exit / __snap hooks)
 *     -> sandbox       (execute with step + stack guards, capture TraceFrames)
 *     -> boardCompiler (deterministic state diff -> BoardStep[])
 *
 * `runner` wraps `sandbox` in a Web Worker so runaway loops cannot freeze the UI.
 */

export type {
  CodeTraceResult,
  CodeTracePreset,
  CompileCodeOptions,
  TraceFrame,
  TraceScalar,
  TraceStackFrame,
  TraceValue,
} from './types';

export { CODE_TRACE_PRESETS } from './presets';
export { instrumentJsForTrace } from './instrumenter';
export { executeInstrumentedSync } from './sandbox';
export { runCodeTraceInWorker } from './runner';
export { compileTraceToBoardSteps } from './boardCompiler';
