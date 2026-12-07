/**
 * Contracts shared by the trace pipeline: instrumenter, sandbox, board compiler and UI.
 * Kept dependency-free so the Web Worker can import it without pulling in browser APIs.
 */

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
