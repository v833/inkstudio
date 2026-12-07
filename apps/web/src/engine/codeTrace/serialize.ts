/**
 * Converts arbitrary runtime values into bounded, JSON-safe trace snapshots.
 * Bounds exist so a huge array/object cannot blow up the NDJSON payload or the board.
 */

import type { TraceScalar, TraceValue } from './types';

export function safeCloneValue(val: unknown, depth = 0): TraceValue {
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

export function formatCompact(v: unknown): string {
  if (Array.isArray(v)) return `[${v.slice(0, 6).join(',')}${v.length > 6 ? ',…' : ''}]`;
  if (v && typeof v === 'object') return JSON.stringify(safeCloneValue(v, 1));
  return String(v);
}
