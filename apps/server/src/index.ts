import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { glyphService } from './services/glyphService.js';
import { TTS_CACHE_DIR } from './services/ttsService.js';
import { sessionStore } from './services/sessionStore.js';
import { okfService } from './services/okfService.js';
import { whiteboardRoutes } from './routes/whiteboard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DIR = path.resolve(__dirname, '../data/demo');
fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
fs.mkdirSync(DEMO_DIR, { recursive: true });

async function start() {
  glyphService.init();
  sessionStore.init();
  okfService.init();

  const app = Fastify({
    logger: { level: 'info' },
    bodyLimit: 15 * 1024 * 1024, // 15MB for pasted screenshots & PDFs
  });
  await app.register(cors, { origin: true });

  await app.register(fastifyStatic, {
    root: TTS_CACHE_DIR,
    prefix: '/static/tts/',
    decorateReply: false,
  });

  await app.register(fastifyStatic, {
    root: DEMO_DIR,
    prefix: '/static/demo/',
    decorateReply: false,
  });

  await app.register(whiteboardRoutes);

  const port = Number(process.env.PORT || 3001);
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`[server] InkStudio backend listening at http://localhost:${port}`);
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
