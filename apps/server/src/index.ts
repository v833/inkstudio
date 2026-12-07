import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import compress from '@fastify/compress';
import fastifyStatic from '@fastify/static';
import { glyphService } from './services/glyphService.js';
import { TTS_CACHE_DIR } from './services/ttsService.js';
import { sessionStore } from './services/sessionStore.js';
import { okfService } from './services/okfService.js';
import { whiteboardRoutes } from './routes/whiteboard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DIR = path.resolve(__dirname, '../data/demo');
const WEB_DIST_DIR = path.resolve(__dirname, '../../web/dist');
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
  // gzip/br for JSON, JS, CSS and SVG payloads (SSE is hijacked and bypasses this)
  await app.register(compress, { global: true, threshold: 1024 });

  await app.register(fastifyStatic, {
    root: TTS_CACHE_DIR,
    prefix: '/static/tts/',
    decorateReply: false,
    // Filenames are content hashes, so they can be cached forever
    maxAge: '1y',
    immutable: true,
  });

  await app.register(fastifyStatic, {
    root: DEMO_DIR,
    prefix: '/static/demo/',
    decorateReply: false,
    maxAge: '1h',
  });

  await app.register(whiteboardRoutes);

  // In production (when apps/web/dist is built), serve the frontend SPA from the same origin
  if (fs.existsSync(WEB_DIST_DIR)) {
    const indexHtmlPath = path.join(WEB_DIST_DIR, 'index.html');
    // Vite emits content-hashed filenames under /assets/ — safe to cache forever.
    await app.register(fastifyStatic, {
      root: path.join(WEB_DIST_DIR, 'assets'),
      prefix: '/assets/',
      decorateReply: false,
      maxAge: '1y',
      immutable: true,
    });

    // index.html and other root files must revalidate so new deploys are picked up.
    await app.register(fastifyStatic, {
      root: WEB_DIST_DIR,
      prefix: '/',
      decorateReply: false,
      maxAge: 0,
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/static/')) {
        return reply.code(404).send({ error: 'Not Found' });
      }
      if (req.method === 'GET' && fs.existsSync(indexHtmlPath)) {
        return reply.type('text/html; charset=utf-8').send(fs.readFileSync(indexHtmlPath));
      }
      return reply.code(404).send({ error: 'Not Found' });
    });
    console.log(`[server] Serving frontend static bundle from ${WEB_DIST_DIR}`);
  }

  const port = Number(process.env.PORT || 3001);
  const host = process.env.HOST || '0.0.0.0';
  await app.listen({ port, host });
  console.log(`[server] InkStudio backend listening at http://${host}:${port}`);
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
