/**
 * Compatibility shim.
 *
 * The pipeline used to live in this single file; it is now split by responsibility
 * under `./codeTrace/`. This module re-exports the same public surface so existing
 * imports (`CodeTraceModal`, `LiveTutorStage`, the worker) keep working unchanged.
 */

export * from './codeTrace/index';
