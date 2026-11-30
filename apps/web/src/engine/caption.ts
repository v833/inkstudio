import type { WordTiming } from '@whiteboard/shared';

export interface CaptionWord {
  text: string;
  at: number; // ms relative to clause start
}

const CJK_CHAR = /[\u3400-\u9fff]/;
const NON_WORD = /[^\p{L}\p{N}]/gu;
const TOKEN_REGEX = /[\u3400-\u9fff][^\u3400-\u9fff\p{L}\p{N}]*|[\p{L}\p{N}'’-]+[^\u3400-\u9fff\p{L}\p{N}]*|[^\u3400-\u9fff\p{L}\p{N}]+/gu;

function normalizeWord(s: string): string {
  return s.replace(NON_WORD, '').toLowerCase();
}

function alignWithTimestamps(sentence: string, words: WordTiming[]): CaptionWord[] | null {
  let clean = '';
  const origIdx: number[] = [];
  for (const m of sentence.matchAll(/[\p{L}\p{N}]/gu)) {
    clean += m[0].toLowerCase();
    origIdx.push(m.index ?? 0);
  }

  const hits: Array<{ index: number; at: number }> = [];
  let cursor = 0;
  for (const w of words) {
    const key = normalizeWord(w.word);
    if (!key) continue;
    const pos = clean.indexOf(key, cursor);
    if (pos < 0) continue;
    hits.push({ index: origIdx[pos], at: w.start });
    cursor = pos + key.length;
  }

  if (!hits.length || hits.length < 0.6 * words.length) return null;
  hits[0].index = 0;
  return hits.map((h, i) => ({
    text: sentence.slice(h.index, hits[i + 1]?.index ?? sentence.length),
    at: h.at,
  }));
}

/** Map clause text + optional TTS word timings to per-word caption reveal timestamps */
export function buildCaptionWords(sentence: string, voiceMs: number, words?: WordTiming[] | null): CaptionWord[] {
  if (!sentence) return [];
  if (words?.length) {
    const aligned = alignWithTimestamps(sentence, words);
    if (aligned) return aligned;
  }

  // Fallback heuristic estimation based on CJK / Latin length + punctuation pauses
  const tokens = sentence.match(TOKEN_REGEX) ?? [];
  const weights = tokens.map((tok) => {
    const clean = normalizeWord(tok);
    const base = clean ? (CJK_CHAR.test(tok) ? 210 : 140 + 40 * clean.length) : 0;
    const pause = /[，。！？；：,.!?;:]\s*$/.test(tok) ? 180 : 0;
    return base + pause;
  });
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  return tokens.map((text, idx) => {
    const item = { text, at: (acc / total) * voiceMs };
    acc += weights[idx];
    return item;
  });
}

export function findHeardWordIndex(words: CaptionWord[], elapsedMs: number): number {
  let heard = -1;
  for (let i = 0; i < words.length && words[i].at <= elapsedMs; i++) {
    heard = i;
  }
  return heard;
}
