import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type {
  BoardStep,
  FeynmanEvalRequest,
  OkfConcept,
  OkfProfile,
  SessionRecord,
  StreamTutorRequest,
} from '@whiteboard/shared';
import { glyphService } from '../services/glyphService.js';
import { getDebateCriticLlmEndpoint, getPrimaryLlmEndpoint } from '../services/llmClient.js';
import { ttsService } from '../services/ttsService.js';
import { evaluateFeynmanTeaching, streamTutorSteps } from '../services/tutorAgent.js';
import { getDemoLesson } from '../services/demoLesson.js';
import { sessionStore } from '../services/sessionStore.js';
import { extractUploadedFile } from '../services/fileExtractor.js';
import { okfService } from '../services/okfService.js';

export async function whiteboardRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/health', async () => {
    const primary = getPrimaryLlmEndpoint();
    const debateCritic = getDebateCriticLlmEndpoint();
    return {
      ok: true,
      glyphsLoaded: glyphService.getCount(),
      models: {
        primary: primary?.model ?? null,
        debateCritic: debateCritic?.model ?? null,
      },
    };
  });

  app.get<{ Querystring: { text?: string } }>('/api/whiteboard/glyphs', async (req) => {
    const text = req.query.text ?? '';
    return glyphService.getGlyphsForText(text);
  });

  app.post<{ Body: { text?: string; voiceId?: string; link?: boolean } }>(
    '/api/whiteboard/speech',
    async (req, reply) => {
      const text = req.body?.text?.trim();
      if (!text) {
        return reply.code(400).send({ error: 'text is required' });
      }
      try {
        return await ttsService.synthesize(text, req.body?.voiceId, req.body?.link ?? true);
      } catch (err) {
        req.log.error(err, 'TTS synthesis failed');
        return reply.code(502).send({ error: (err as Error).message });
      }
    },
  );

  // Extract text from uploaded PDF / code / markdown files
  app.post<{ Body: { name?: string; data?: string } }>(
    '/api/whiteboard/extract-file',
    async (req, reply) => {
      const name = req.body?.name?.trim();
      const data = req.body?.data;
      if (!name || !data) {
        return reply.code(400).send({ error: 'name and data are required' });
      }
      try {
        return extractUploadedFile(name, data);
      } catch (err) {
        return reply.code(422).send({ error: (err as Error).message });
      }
    },
  );

  // ==================== Open Knowledge Format (OKF) User Profile & Knowledge Graph ====================

  app.get('/api/okf', async () => {
    return okfService.getSnapshot();
  });

  app.put<{ Body: Partial<OkfProfile> }>('/api/okf/profile', async (req) => {
    const profile = okfService.updateProfile(req.body ?? {});
    return { profile };
  });

  app.get<{ Params: { id: string } }>('/api/okf/concepts/:id/raw', async (req, reply) => {
    const raw = okfService.getConceptRaw(req.params.id);
    if (raw === null) return reply.code(404).send({ error: 'Concept not found' });
    return { id: req.params.id, raw };
  });

  app.put<{ Params: { id: string }; Body: Partial<OkfConcept> & { rawMarkdown?: string } }>(
    '/api/okf/concepts/:id',
    async (req) => {
      if (typeof req.body?.rawMarkdown === 'string') {
        const concept = okfService.saveConceptRawMarkdown(req.params.id, req.body.rawMarkdown);
        return { concept };
      }
      const concept = okfService.upsertConcept({
        ...req.body,
        id: req.params.id,
        title: req.body?.title || req.params.id,
      });
      return { concept };
    },
  );

  app.delete<{ Params: { id: string } }>('/api/okf/concepts/:id', async (req) => {
    return { ok: okfService.deleteConcept(req.params.id) };
  });

  app.post<{
    Body: {
      sessionId?: string;
      topic: string;
      quizPrompt: string;
      chosenLabel: string;
      isCorrect: boolean;
      explanation?: string;
    };
  }>('/api/okf/quiz-feedback', async (req, reply) => {
    if (!req.body?.topic || !req.body?.quizPrompt) {
      return reply.code(400).send({ error: 'topic and quizPrompt are required' });
    }
    const concept = okfService.recordQuizResult(req.body);
    return { concept };
  });

  app.post<{ Body: { conceptIds?: string[]; worked: boolean; analogyText: string } }>(
    '/api/okf/analogy-feedback',
    async (req, reply) => {
      if (!req.body?.analogyText) {
        return reply.code(400).send({ error: 'analogyText is required' });
      }
      okfService.recordAnalogyFeedback({
        conceptIds: req.body.conceptIds ?? [],
        worked: Boolean(req.body.worked),
        analogyText: req.body.analogyText,
      });
      return { ok: true };
    },
  );

  app.post<{ Body: { files?: Array<{ name: string; content: string }> } }>(
    '/api/okf/import',
    async (req, reply) => {
      const files = req.body?.files;
      if (!Array.isArray(files) || !files.length) {
        return reply.code(400).send({ error: 'files array is required' });
      }
      const imported = okfService.importMarkdownNotes(files);
      return { count: imported.length, concepts: imported };
    },
  );

  app.get('/api/okf/export', async () => {
    return { files: okfService.exportBundle() };
  });

  app.get('/api/okf/review-due', async () => {
    return { items: okfService.getReviewDue(3) };
  });

  app.get('/api/okf/sync-config', async () => {
    return okfService.getSyncConfig();
  });

  app.put<{ Body: { localDir?: string } }>('/api/okf/sync-config', async (req) => {
    return okfService.setSyncConfig(req.body?.localDir ?? '');
  });

  app.post<{ Body: { localDir?: string } }>('/api/okf/sync-now', async (req, reply) => {
    try {
      return okfService.syncWithLocalDir(req.body?.localDir);
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  // Feynman Reversal Classroom evaluation (user draws & teaches AI)
  app.post<{ Body: FeynmanEvalRequest }>('/api/whiteboard/feynman-eval', async (req, reply) => {
    if (!req.body?.topic?.trim()) {
      return reply.code(400).send({ error: 'topic is required' });
    }
    try {
      const result = await evaluateFeynmanTeaching(req.body);
      if (result.passed) {
        okfService.recordFeynmanPass(req.body.topic, result.score, req.body.spokenText || '');
      }
      return result;
    } catch (err) {
      req.log.error(err, 'Feynman eval failed');
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  // ==================== SQLite Sessions CRUD & Share ====================

  app.get('/api/sessions', async () => {
    return { sessions: sessionStore.list(30) };
  });

  app.get<{ Params: { id: string } }>('/api/sessions/:id', async (req, reply) => {
    const found = sessionStore.get(req.params.id);
    if (!found) return reply.code(404).send({ error: 'Session not found' });
    return found;
  });

  app.put<{ Params: { id: string }; Body: Partial<SessionRecord> }>('/api/sessions/:id', async (req, reply) => {
    const body = req.body;
    if (!body?.title || !Array.isArray(body.steps)) {
      return reply.code(400).send({ error: 'title and steps are required' });
    }
    const saved = sessionStore.upsert({
      id: req.params.id,
      title: body.title,
      style: body.style || 'feynman',
      voiceId: body.voiceId || 'zh-CN-XiaoxiaoNeural',
      steps: body.steps,
      history: Array.isArray(body.history) ? body.history : [],
      userStrokes: Array.isArray(body.userStrokes) ? body.userStrokes : [],
      createdAt: body.createdAt || Date.now(),
      updatedAt: Date.now(),
    });
    return { session: saved };
  });

  app.delete<{ Params: { id: string } }>('/api/sessions/:id', async (req) => {
    return { ok: sessionStore.remove(req.params.id) };
  });

  app.get<{ Params: { lang: string } }>('/api/demo/lesson/:lang', async (req) => {
    return getDemoLesson(req.params.lang || 'zh');
  });

  // ==================== Live AI Tutor SSE (with OKF Personalization) ====================

  app.post<{ Body: StreamTutorRequest }>('/api/whiteboard/stream', async (req, reply) => {
    const prompt = req.body?.prompt?.trim();
    if (!prompt) {
      return reply.code(400).send({ error: 'prompt is required' });
    }

    const partId = `part_${crypto.randomBytes(6).toString('hex')}`;
    const controller = new AbortController();

    reply.raw.on('close', () => {
      if (!reply.raw.writableEnded) {
        controller.abort();
      }
    });

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    const sendEvent = (event: string, data: unknown) => {
      if (reply.raw.writableEnded) return;
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    // Zero-latency (<1ms) OKF graph lookup before starting generation
    const okfMatch = okfService.retrieveForPrompt(prompt);
    if (okfMatch.anchors.length || okfMatch.profile.background.length || okfMatch.misconceptions.length) {
      sendEvent('okf_context', {
        type: 'okf_context',
        anchors: okfMatch.anchors,
        backgroundUsed: [...okfMatch.profile.background, ...okfMatch.profile.interests],
        misconceptions: okfMatch.misconceptions,
      });
    }

    const producedSteps: BoardStep[] = [];
    try {
      for await (const chunk of streamTutorSteps(req.body, controller.signal, okfMatch.promptBlock)) {
        if (controller.signal.aborted) break;
        producedSteps.push(chunk.step);
        sendEvent('board_step', {
          type: 'board_step',
          partId,
          index: chunk.index,
          step: chunk.step,
          glyphs: chunk.glyphs,
        });
      }
      if (!controller.signal.aborted) {
        sendEvent('done', { type: 'done', partId });
        // Async background OKF distillation (never blocks user playback)
        if (producedSteps.length > 0) {
          void okfService
            .recordLessonOutcome({
              sessionId: req.body.sessionId,
              prompt,
              steps: producedSteps,
              usedAnchorIds: okfMatch.anchors.map((a) => a.id),
            })
            .catch(() => void 0);
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        sendEvent('error', { type: 'error', message: (err as Error).message });
      }
    } finally {
      if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    }
  });
}
