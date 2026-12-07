import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { extractStepTextChars, type GlyphMap, type SessionRecord, type SessionSummary } from '@whiteboard/shared';
import { glyphService } from './glyphService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_DIR = path.resolve(__dirname, '../../data');
const DB_PATH = path.join(DB_DIR, 'inkstudio.db');

interface SessionRow {
  id: string;
  title: string;
  style: string;
  voice_id: string;
  steps_json: string;
  history_json: string;
  user_strokes_json: string;
  created_at: number;
  updated_at: number;
}

class SessionStore {
  private db: DatabaseSync | null = null;

  init(): void {
    if (this.db) return;
    fs.mkdirSync(DB_DIR, { recursive: true });
    this.db = new DatabaseSync(DB_PATH);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        style TEXT NOT NULL DEFAULT 'feynman',
        voice_id TEXT NOT NULL DEFAULT 'zh-CN-XiaoxiaoNeural',
        steps_json TEXT NOT NULL,
        history_json TEXT NOT NULL,
        user_strokes_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
    `);
  }

  private toRecord(row: SessionRow): SessionRecord {
    return {
      id: row.id,
      title: row.title,
      style: (row.style as SessionRecord['style']) || 'feynman',
      voiceId: row.voice_id || 'zh-CN-XiaoxiaoNeural',
      steps: JSON.parse(row.steps_json || '[]'),
      history: JSON.parse(row.history_json || '[]'),
      userStrokes: JSON.parse(row.user_strokes_json || '[]'),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  list(limit = 30): SessionSummary[] {
    this.init();
    // Only select lightweight columns; count steps in SQL instead of parsing the
    // full steps_json blob for every row just to show a list.
    const stmt = this.db!.prepare(
      `SELECT id, title, style, voice_id,
              json_array_length(steps_json) AS step_count,
              created_at, updated_at
         FROM sessions
        ORDER BY updated_at DESC
        LIMIT ?`,
    );
    const rows = stmt.all(limit) as unknown as Array<
      Omit<SessionRow, 'steps_json' | 'history_json' | 'user_strokes_json'> & { step_count: number }
    >;
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      style: (r.style as SessionSummary['style']) || 'feynman',
      voiceId: r.voice_id || 'zh-CN-XiaoxiaoNeural',
      stepCount: r.step_count ?? 0,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  get(id: string): { session: SessionRecord; glyphs: GlyphMap } | null {
    this.init();
    const stmt = this.db!.prepare(
      'SELECT id, title, style, voice_id, steps_json, history_json, user_strokes_json, created_at, updated_at FROM sessions WHERE id = ?',
    );
    const row = stmt.get(id) as unknown as SessionRow | undefined;
    if (!row) return null;
    const session = this.toRecord(row);
    let chars = '';
    for (const s of session.steps) chars += extractStepTextChars(s);
    return { session, glyphs: glyphService.getGlyphsForText(chars) };
  }

  upsert(record: SessionRecord): SessionRecord {
    this.init();
    const now = Date.now();
    const createdAt = record.createdAt || now;
    const updatedAt = record.updatedAt || now;
    const stmt = this.db!.prepare(`
      INSERT INTO sessions (id, title, style, voice_id, steps_json, history_json, user_strokes_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        style = excluded.style,
        voice_id = excluded.voice_id,
        steps_json = excluded.steps_json,
        history_json = excluded.history_json,
        user_strokes_json = excluded.user_strokes_json,
        updated_at = excluded.updated_at
    `);
    stmt.run(
      record.id,
      record.title,
      record.style || 'feynman',
      record.voiceId || 'zh-CN-XiaoxiaoNeural',
      JSON.stringify(record.steps ?? []),
      JSON.stringify(record.history ?? []),
      JSON.stringify(record.userStrokes ?? []),
      createdAt,
      updatedAt,
    );
    return { ...record, createdAt, updatedAt };
  }

  remove(id: string): boolean {
    this.init();
    const res = this.db!.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }
}

export const sessionStore = new SessionStore();
