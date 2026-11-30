import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GlyphData, GlyphMap } from '@whiteboard/shared';
import { BUILTIN_GLYPHS } from '../data/hersheyLatin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HANZI_DB_PATH = path.resolve(__dirname, '../../data/glyphs/hanzi.json');

class GlyphService {
  private readonly store = new Map<string, GlyphData>();
  private loaded = false;

  init(): void {
    if (this.loaded) return;
    this.loaded = true;

    // 1. Load built-in Latin/digit/punctuation single-line strokes
    for (const [ch, data] of Object.entries(BUILTIN_GLYPHS)) {
      this.store.set(ch, data);
    }

    // 2. Load MakeMeAHanzi full Chinese stroke DB if generated
    if (fs.existsSync(HANZI_DB_PATH)) {
      try {
        const raw = JSON.parse(fs.readFileSync(HANZI_DB_PATH, 'utf8')) as GlyphMap;
        for (const [ch, data] of Object.entries(raw)) {
          this.store.set(ch, data);
        }
        console.log(`[glyphService] Loaded ${Object.keys(raw).length} Hanzi strokes from hanzi.json`);
      } catch (err) {
        console.warn('[glyphService] Failed reading hanzi.json:', (err as Error).message);
      }
    }

    console.log(`[glyphService] Total ready glyphs: ${this.store.size}`);
  }

  getGlyphsForText(text: string): GlyphMap {
    this.init();
    const result: GlyphMap = {};
    for (const ch of text) {
      if (!ch.trim() || result[ch]) continue;
      const hit = this.store.get(ch);
      if (hit) result[ch] = hit;
    }
    return result;
  }

  getCount(): number {
    this.init();
    return this.store.size;
  }
}

export const glyphService = new GlyphService();
