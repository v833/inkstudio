import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { SpeechResponse, WordTiming } from '@whiteboard/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const TTS_CACHE_DIR = path.resolve(__dirname, '../../data/tts-cache');

export interface TTSProvider {
  synthesize(text: string, voiceId: string): Promise<{ audio: Buffer; words: WordTiming[]; mime: string }>;
}

function pickDefaultVoice(text: string, voiceId?: string): string {
  if (voiceId && voiceId.trim()) return voiceId.trim();
  const hasCjk = /[\u3400-\u9fff]/.test(text);
  if (hasCjk) return process.env.TTS_DEFAULT_VOICE_ZH || 'zh-CN-XiaoxiaoNeural';
  return process.env.TTS_DEFAULT_VOICE_EN || 'en-US-AriaNeural';
}

interface EdgeMetadataEvent {
  Type?: string;
  Data?: {
    Offset?: number;
    Duration?: number;
    text?: { Text?: string };
  };
}

class EdgeTTSProvider implements TTSProvider {
  async synthesize(text: string, voiceId: string): Promise<{ audio: Buffer; words: WordTiming[]; mime: string }> {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voiceId, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
      wordBoundaryEnabled: true,
      sentenceBoundaryEnabled: false,
    });

    const { audioStream, metadataStream } = tts.toStream(text);
    const audioChunks: Buffer[] = [];
    const words: WordTiming[] = [];

    const audioDone = new Promise<void>((resolve, reject) => {
      audioStream.on('data', (chunk: Buffer) => audioChunks.push(Buffer.from(chunk)));
      audioStream.on('end', () => resolve());
      audioStream.on('error', reject);
    });

    if (metadataStream) {
      metadataStream.on('data', (chunk: Buffer) => {
        try {
          const parsed = JSON.parse(chunk.toString('utf8')) as { Metadata?: EdgeMetadataEvent[] };
          for (const ev of parsed.Metadata ?? []) {
            if (ev.Type === 'WordBoundary' && ev.Data?.text?.Text) {
              const start = Math.round((ev.Data.Offset ?? 0) / 10_000);
              const dur = Math.max(40, Math.round((ev.Data.Duration ?? 0) / 10_000));
              const token = ev.Data.text.Text;
              const chars = [...token];
              // Subdivide multi-character CJK phrases into smooth character-level timings
              if (chars.length > 1 && /[\u3400-\u9fff]/.test(token)) {
                const perChar = dur / chars.length;
                chars.forEach((ch, idx) => {
                  const s = Math.round(start + idx * perChar);
                  const e = Math.round(start + (idx + 1) * perChar);
                  words.push({ word: ch, start: s, end: Math.max(s + 20, e) });
                });
              } else {
                words.push({ word: token, start, end: start + dur });
              }
            }
          }
        } catch {
          // ignore malformed metadata chunk
        }
      });
    }

    try {
      await Promise.race([
        audioDone,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Edge-TTS synthesis timeout (15s)')), 15_000),
        ),
      ]);
    } finally {
      try {
        tts.close();
      } catch {
        // ignore close errors
      }
    }

    return {
      audio: Buffer.concat(audioChunks),
      words,
      mime: 'audio/mpeg',
    };
  }
}

/**
 * Caps concurrent Edge-TTS websocket connections. The frontend prefetches several
 * steps ahead, so without a gate we open a burst of connections and get throttled.
 */
class Semaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

class TTSService {
  private readonly provider: TTSProvider = new EdgeTTSProvider();
  private readonly inflight = new Map<string, Promise<SpeechResponse>>();
  private readonly gate = new Semaphore(3);

  constructor() {
    fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
  }

  async synthesize(text: string, requestedVoiceId?: string, link = true): Promise<SpeechResponse> {
    const cleanText = text.trim();
    if (!cleanText) return { words: [] };

    const voiceId = pickDefaultVoice(cleanText, requestedVoiceId);
    const key = crypto.createHash('sha256').update(`${voiceId}\n${cleanText}`).digest('hex').slice(0, 24);
    const mp3File = path.join(TTS_CACHE_DIR, `${key}.mp3`);
    const metaFile = path.join(TTS_CACHE_DIR, `${key}.json`);

    // 1. Disk cache hit
    if (fs.existsSync(mp3File) && fs.existsSync(metaFile)) {
      const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as { words: WordTiming[]; mime: string };
      if (link) {
        return { url: `/static/tts/${key}.mp3`, words: meta.words };
      }
      const audio = fs.readFileSync(mp3File).toString('base64');
      return { audio, mime: meta.mime, words: meta.words };
    }

    // 2. Deduplicate concurrent identical requests
    const pending = this.inflight.get(key);
    if (pending) return pending;

    const job = (async (): Promise<SpeechResponse> => {
      const { audio, words, mime } = await this.gate.run(() => this.provider.synthesize(cleanText, voiceId));
      if (audio.length > 0) {
        fs.writeFileSync(mp3File, audio);
        fs.writeFileSync(metaFile, JSON.stringify({ words, mime }), 'utf8');
      }
      if (link) {
        return { url: `/static/tts/${key}.mp3`, words };
      }
      return { audio: audio.toString('base64'), mime, words };
    })();

    this.inflight.set(key, job);
    try {
      return await job;
    } finally {
      this.inflight.delete(key);
    }
  }
}

export const ttsService = new TTSService();
