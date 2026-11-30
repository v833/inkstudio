/**
 * Offline script to build the normalized Chinese handwriting stroke database
 * from MakeMeAHanzi (graphics.txt).
 *
 * Coordinate conversion:
 *   MakeMeAHanzi space: x in [0, 1024], y in [-124, 900] (y points UP, baseline near y=0, top near y=900)
 *   Whiteboard glyph space: x in [0, 1], y in [-0.88, +0.12] (y points DOWN, baseline at y=0)
 *
 * Usage:
 *   yarn build:glyphs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GlyphMap } from '@whiteboard/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../data/glyphs');
const OUT_FILE = path.join(OUT_DIR, 'hanzi.json');

const SOURCES = [
  'https://cdn.jsdelivr.net/gh/skishore/makemeahanzi@master/graphics.txt',
  'https://raw.githubusercontent.com/skishore/makemeahanzi/master/graphics.txt',
];

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function simplifyStroke(points: number[][]): number[] {
  const flat: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const [rawX, rawY] = points[i];
    const x = round3(rawX / 1024);
    // MakeMeAHanzi medians: y=900 is top, y=0 is near bottom, y=-124 is descender
    // Map y=900 -> -0.82, y=0 -> +0.06
    const y = round3((900 - rawY) / 1024 - 0.82);
    if (flat.length >= 2) {
      const px = flat[flat.length - 2];
      const py = flat[flat.length - 1];
      if (Math.hypot(x - px, y - py) < 0.015 && i < points.length - 1) continue;
    }
    flat.push(x, y);
  }
  return flat;
}

const LOCAL_SRC = path.join(OUT_DIR, 'graphics.txt');

async function fetchGraphicsTxt(): Promise<string> {
  if (fs.existsSync(LOCAL_SRC)) {
    console.log(`Using local MakeMeAHanzi graphics.txt -> ${LOCAL_SRC}`);
    return fs.readFileSync(LOCAL_SRC, 'utf8');
  }
  let lastErr: unknown;
  for (const url of SOURCES) {
    try {
      console.log(`Downloading MakeMeAHanzi graphics.txt from ${url} ...`);
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      console.warn(`Failed from ${url}:`, (err as Error).message);
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('Unable to download graphics.txt');
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const text = await fetchGraphicsTxt();
  const lines = text.split(/\r?\n/);
  const glyphs: GlyphMap = {};
  let count = 0;

  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as { character?: string; medians?: number[][][] };
      if (!row.character || !Array.isArray(row.medians) || !row.medians.length) continue;
      const strokes = row.medians
        .map((m) => simplifyStroke(m))
        .filter((s) => s.length >= 4);
      if (strokes.length) {
        glyphs[row.character] = { w: 1, s: strokes };
        count++;
      }
    } catch {
      // Skip malformed line
    }
  }

  fs.writeFileSync(OUT_FILE, JSON.stringify(glyphs), 'utf8');
  console.log(`Built ${count} Hanzi glyphs -> ${OUT_FILE}`);
}

main().catch((err) => {
  console.error('build-glyph-db failed:', err);
  process.exit(1);
});
