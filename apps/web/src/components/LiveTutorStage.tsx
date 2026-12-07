import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import {
  ArrowUp,
  Award,
  BookOpen,
  Brain,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileCode,
  FileText,
  Film,
  Grid2x2,
  Hand,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Share2,
  Sparkles,
  Square,
  Target,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  extractStepTextChars,
  getSpeakerProfile,
  TUTOR_STYLES,
  VOICE_PRESETS,
  type AttachmentPayload,
  type BoardStep,
  type GlyphMap,
  type OkfReviewItem,
  type SessionRecord,
  type SessionSummary,
  type StreamBoardStepEvent,
  type StreamOkfContextEvent,
  type TutorStyle,
} from '@whiteboard/shared';
import { INK_VAR } from '../engine/rough';
import { exportWhiteboardPng } from '../engine/exportBoard';
import { exportLessonMarkdown, exportLessonPrintablePdf } from '../engine/exportNotes';
import { triggerCelebration } from '../engine/feedbackFx';
import { detectCircledOps } from '../engine/geometry';
import { hasGlyph, registerGlyphs } from '../engine/glyphs';
import { startWhiteboardRecording, type LessonRecorder } from '../engine/recordLesson';
import { groupStepClauses, reduceBoardState, splitStepsIntoPages } from '../engine/scheduler';
import { SpeechPool } from '../engine/speech';
import { usePlayback } from '../engine/usePlayback';
import { useVoiceInput } from '../engine/useVoiceInput';
import { CaptionBar } from './CaptionBar';
import { CodeTraceModal } from './CodeTraceModal';
import { KnowledgeProfilePanel } from './KnowledgeProfilePanel';
import { MarkerTray } from './MarkerTray';
import { ScrubBar } from './ScrubBar';
import {
  Whiteboard,
  type BoardTexture,
  type PortalBreadcrumb,
  type UserDrawTool,
  type UserStroke,
  type WhiteboardHandle,
} from './Whiteboard';
import type { CodeTraceResult } from '../engine/codeTraceCompiler';

const TOPIC_LIBRARY: Array<{ category: string; title: string; prompt: string }> = [
  { category: '数学直觉', title: '勾股定理的面积拼接', prompt: '用几何面积拼接法直观讲解勾股定理' },
  { category: '数学直觉', title: '导数与瞬时变化率', prompt: '在白板上用切线逼近画图解释什么是导数' },
  { category: '计算机网络', title: 'TCP 三次握手', prompt: '为什么 TCP 建立连接需要三次握手而不是两次？画时序图讲清楚' },
  { category: '数据结构', title: '哈希表与哈希冲突', prompt: '用储物柜类比画图解释哈希表工作原理与哈希冲突' },
  { category: '物理现象', title: '多普勒效应', prompt: '画波前示意图解释为什么救护车开过时声音会变低' },
  { category: '人工智能', title: '注意力机制 Attention', prompt: '用简洁图示和 Q/K/V 关系解释 Transformer 的注意力机制' },
  { category: '经济学', title: '复利与 72 法则', prompt: '画增长曲线对比单利与复利，并解释 72 法则' },
  { category: '生物学', title: 'CRISPR 基因剪刀', prompt: '画示意图通俗解释 CRISPR-Cas9 是如何精准定位并剪切 DNA 的' },
];

const QUICK_FOLLOWUPS = [
  { label: '举个生活例子', prompt: '结合刚才白板的内容，举一个通俗的生活例子并在空白处补充标注' },
  { label: '这一步没听懂', prompt: '刚才这一步我没完全听懂，请放慢节奏换个更直观的画法再讲一遍' },
  { label: '画个对比图', prompt: '在白板上画一个清晰的对比图，帮我区分最容易混淆的关键点' },
  { label: '翻新页总结', prompt: '翻一页新白板（先清屏），把刚才讲的全部知识点整理成结构清晰的总结笔记' },
];

const TEXTURE_CYCLE: Array<{ id: BoardTexture; label: string }> = [
  { id: 'plain', label: '纯白板' },
  { id: 'dots', label: '点阵纸' },
  { id: 'grid', label: '方格纸' },
];

async function ensureGlyphsForSteps(steps: BoardStep[]): Promise<boolean> {
  const missing = new Set<string>();
  for (const st of steps) {
    for (const ch of extractStepTextChars(st)) {
      if (!hasGlyph(ch)) missing.add(ch);
    }
  }
  if (!missing.size) return false;
  try {
    const res = await fetch(`/api/whiteboard/glyphs?text=${encodeURIComponent([...missing].join(''))}`);
    if (!res.ok) return false;
    const map = (await res.json()) as GlyphMap;
    registerGlyphs(map);
    return true;
  } catch {
    return false;
  }
}

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

export function LiveTutorStage({
  sharedSessionId,
  openProfileSignal = 0,
  onExitShare,
  onGoFeynman,
  onRegisterTitle,
}: {
  sharedSessionId?: string | null;
  openProfileSignal?: number;
  onExitShare?: () => void;
  onGoFeynman?: (topic: string) => void;
  onRegisterTitle?: (title: string | null) => void;
}) {
  const boardRef = useRef<WhiteboardHandle | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<LessonRecorder | null>(null);

  const readOnly = Boolean(sharedSessionId);

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionTitle, setSessionTitle] = useState<string>('');
  const [steps, setSteps] = useState<BoardStep[]>([]);
  const [history, setHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [cursor, setCursor] = useState(0);
  const [stepDone, setStepDone] = useState(true);
  const [playSeq, setPlaySeq] = useState(0);
  const [glyphRev, setGlyphRev] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [style, setStyle] = useState<TutorStyle>('feynman');
  const [voiceId, setVoiceId] = useState<string>(VOICE_PRESETS[0].id);
  const [serverModels, setServerModels] = useState<{ primary: string | null; debateCritic: string | null } | null>(
    null,
  );

  const [streaming, setStreaming] = useState(false);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentPayload[]>([]);
  const [draggingFile, setDraggingFile] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Studio UI controls
  const [texture, setTexture] = useState<BoardTexture>('dots');
  const [sidebarOpen, setSidebarOpen] = useState(!readOnly);
  const [sidebarTab, setSidebarTab] = useState<'outline' | 'profile' | 'library'>('outline');
  const [focusMode, setFocusMode] = useState(false);
  const [userTool, setUserTool] = useState<UserDrawTool>(null);
  const [userStrokes, setUserStrokes] = useState<UserStroke[]>([]);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [codeTraceOpen, setCodeTraceOpen] = useState(false);
  const [portalBreadcrumbs, setPortalBreadcrumbs] = useState<PortalBreadcrumb[]>([]);
  const [recording, setRecording] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  // OKF Personalization state
  const [okfContext, setOkfContext] = useState<StreamOkfContextEvent | null>(null);
  const [okfRefresh, setOkfRefresh] = useState(0);
  const [analogyVoted, setAnalogyVoted] = useState<'worked' | 'avoid' | null>(null);

  // Quiz answer state per step index
  const [quizAnswers, setQuizAnswers] = useState<Record<number, { choice: string; correct: boolean }>>({});

  // Creator Step Studio Editor state
  const [editingStepIdx, setEditingStepIdx] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSay, setEditSay] = useState('');
  const liveCaptionRef = useRef('');

  // Progressive discovery coachmark for Circle-to-Ask
  const [drawTipDismissed, setDrawTipDismissed] = useState(() => {
    try {
      return localStorage.getItem('inkstudio_draw_tip_seen') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (openProfileSignal > 0) {
      setFocusMode(false);
      setSidebarOpen(true);
      setSidebarTab('profile');
    }
  }, [openProfileSignal]);

  const speech = useMemo(() => new SpeechPool(), []);

  useEffect(() => {
    speech.setVoice(voiceId);
  }, [speech, voiceId]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{ models?: { primary: string | null; debateCritic: string | null } }>)
          : null,
      )
      .then((data) => {
        if (data?.models) setServerModels(data.models);
      })
      .catch(() => void 0);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      speech.dispose();
    };
  }, [speech]);

  // Load SQLite sessions list (or shared session when in ?share= mode)
  useEffect(() => {
    if (sharedSessionId) {
      fetch(`/api/sessions/${encodeURIComponent(sharedSessionId)}`)
        .then((r) => {
          if (!r.ok) throw new Error('分享的课堂不存在或已被删除');
          return r.json() as Promise<{ session: SessionRecord; glyphs: GlyphMap }>;
        })
        .then(({ session, glyphs }) => {
          registerGlyphs(glyphs);
          setGlyphRev((v) => v + 1);
          setActiveSessionId(session.id);
          setSessionTitle(session.title);
          setStyle(session.style || 'feynman');
          setVoiceId(session.voiceId || VOICE_PRESETS[0].id);
          setSteps(session.steps);
          setHistory(session.history);
          setUserStrokes(session.userStrokes ?? []);
          setCursor(0);
          setStepDone(false);
          setPlaySeq((n) => n + 1);
        })
        .catch((err) => setErrorMsg((err as Error).message));
      return;
    }

    fetch('/api/sessions')
      .then((r) => (r.ok ? (r.json() as Promise<{ sessions: SessionSummary[] }>) : null))
      .then((data) => {
        if (data?.sessions) setSessions(data.sessions);
      })
      .catch(() => void 0);
  }, [sharedSessionId]);

  useEffect(() => {
    onRegisterTitle?.(sessionTitle || null);
  }, [sessionTitle, onRegisterTitle]);

  const currentStep = steps[cursor];
  const isPlaying = Boolean(currentStep && !stepDone);
  const pendingQuiz = Boolean(stepDone && currentStep?.quiz && !quizAnswers[cursor]);

  const onStepFinished = useCallback(() => {
    setStepDone(true);
  }, []);

  const playback = usePlayback({
    step: currentStep,
    playKey: `${cursor}:${playSeq}:${glyphRev}`,
    active: isPlaying,
    paused,
    muted,
    speed,
    speech,
    onFinished: onStepFinished,
  });

  // Auto-advance between steps (halts cleanly if current step has an unanswered quiz)
  useEffect(() => {
    if (!stepDone || paused || pendingQuiz) return;
    if (cursor + 1 < steps.length) {
      const timer = window.setTimeout(() => {
        setCursor((c) => c + 1);
        setStepDone(false);
        setPlaySeq((n) => n + 1);
      }, 420);
      return () => window.clearTimeout(timer);
    }
  }, [stepDone, paused, pendingQuiz, cursor, steps.length]);

  // Prefetch next 3 steps' voices (respecting per-speaker voice & stereo pan in debate mode)
  useEffect(() => {
    if (muted) return;
    for (const s of steps.slice(cursor, cursor + 3)) {
      const sp = getSpeakerProfile(s.speaker);
      const voiceOpts = sp ? { voiceId: sp.voiceId, pan: sp.pan } : undefined;
      // stepVoices can reject (e.g. network failure); swallow so it never surfaces
      // as an unhandled rejection. Failures are retried naturally on actual playback.
      speech.stepVoices(groupStepClauses(s).map((c) => c.say), voiceOpts).catch(() => void 0);
    }
  }, [muted, speech, steps, cursor]);

  // Visible board ops & Circle-to-Ask spatial detection
  const visibleOps = useMemo(() => {
    const count = currentStep && stepDone ? cursor + 1 : Math.min(cursor + 1, steps.length);
    return reduceBoardState(steps.slice(0, count));
  }, [steps, cursor, stepDone, currentStep]);

  const circleSelection = useMemo(
    () => (userStrokes.length > 0 ? detectCircledOps(userStrokes, visibleOps) : null),
    [userStrokes, visibleOps],
  );

  // Multi-page whiteboard pages
  const pages = useMemo(() => splitStepsIntoPages(steps), [steps]);
  const activePageNumber = useMemo(() => {
    const found = pages.find((p) => cursor >= p.startStep && cursor <= p.endStep);
    return found?.pageNumber ?? 1;
  }, [pages, cursor]);
  const availablePageNumbers = useMemo(() => pages.map((p) => p.pageNumber), [pages]);

  const handlePortalDrillIn = useCallback(
    (targetPage: number, label: string) => {
      const target = pages.find((p) => p.pageNumber === targetPage);
      if (!target) return;
      const originPage = pages.find((p) => p.pageNumber === activePageNumber);
      setPortalBreadcrumbs((prev) => {
        const base = prev.length
          ? prev
          : [{ pageNumber: activePageNumber, label: originPage?.title || '全景总览' }];
        const existingIdx = base.findIndex((c) => c.pageNumber === targetPage);
        if (existingIdx >= 0) return base.slice(0, existingIdx + 1);
        return [...base, { pageNumber: targetPage, label }];
      });
      setCursor(target.startStep);
      setStepDone(false);
      setPaused(false);
      setPlaySeq((n) => n + 1);
    },
    [pages, activePageNumber],
  );

  const handlePortalJumpBack = useCallback(
    (crumbIndex: number) => {
      const crumb = portalBreadcrumbs[crumbIndex];
      if (!crumb) return;
      const target = pages.find((p) => p.pageNumber === crumb.pageNumber);
      setPortalBreadcrumbs((prev) => (crumbIndex <= 0 ? [] : prev.slice(0, crumbIndex + 1)));
      if (target) {
        setCursor(target.endStep);
        setStepDone(true);
        setPaused(false);
      }
    },
    [portalBreadcrumbs, pages],
  );

  // Persist session to SQLite backend
  const syncSessionToServer = useCallback(
    async (record: SessionRecord) => {
      try {
        const res = await fetch(`/api/sessions/${encodeURIComponent(record.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(record),
        });
        if (res.ok) {
          const { session } = (await res.json()) as { session: SessionRecord };
          const summary: SessionSummary = {
            id: session.id,
            title: session.title,
            style: session.style,
            voiceId: session.voiceId,
            stepCount: session.steps.length,
            createdAt: session.createdAt,
            updatedAt: session.updatedAt,
          };
          setSessions((prev) => [summary, ...prev.filter((s) => s.id !== summary.id)].slice(0, 30));
        }
      } catch {
        // ignore transient save error
      }
    },
    [],
  );

  const flashNotice = useCallback((msg: string) => {
    setNoticeMsg(msg);
    window.setTimeout(() => setNoticeMsg((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const handleCodeTraceCompiled = useCallback(
    async ({ title: traceTitle, steps: compiledSteps, trace }: { title: string; steps: BoardStep[]; trace: CodeTraceResult }) => {
      abortRef.current?.abort();
      setStreaming(false);
      setErrorMsg(null);
      setPortalBreadcrumbs([]);
      setUserTool(null);
      setUserStrokes([]);
      setQuizAnswers({});
      setOkfContext(null);

      await ensureGlyphsForSteps(compiledSteps);
      setGlyphRev((v) => v + 1);

      const newSessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const nextHistory = [
        { role: 'user' as const, content: `代码步进解剖：${traceTitle}\n\`\`\`js\n${trace.source}\n\`\`\`` },
        { role: 'assistant' as const, content: `已在隔离沙盒确定性执行并生成 ${compiledSteps.length} 步代码状态板书。` },
      ];

      setActiveSessionId(newSessionId);
      setSessionTitle(traceTitle);
      setSteps(compiledSteps);
      setHistory(nextHistory);
      setCursor(0);
      setStepDone(false);
      setPaused(false);
      setPlaySeq((n) => n + 1);
      setSidebarTab('outline');
      flashNotice(`沙盒执行完成（${trace.frames.length} 帧 / ${trace.durationMs}ms），双击总览框可语义下钻`);

      if (!readOnly) {
        await syncSessionToServer({
          id: newSessionId,
          title: traceTitle,
          style,
          voiceId,
          steps: compiledSteps,
          history: nextHistory,
          userStrokes: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      }
    },
    [flashNotice, readOnly, style, voiceId, syncSessionToServer],
  );

  const askTutor = useCallback(
    async (
      question: string,
      options?: { fresh?: boolean; displayTitle?: string; useCircle?: boolean },
    ) => {
      const prompt = question.trim();
      if (!prompt && !attachments.length) return;
      const finalPrompt = prompt || `请根据我上传的资料（${attachments.map((a) => a.name).join('、')}）在白板上边画边讲`;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const isFresh = Boolean(options?.fresh) || steps.length === 0;
      const completedCount = isFresh
        ? 0
        : stepDone
          ? Math.min(cursor + 1, steps.length)
          : Math.min(cursor, steps.length);
      const retainedSteps = isFresh ? [] : steps.slice(0, completedCount);
      const retainedHistory = isFresh ? [] : history;
      const currentBoardOps = reduceBoardState(retainedSteps);

      const sessionId = isFresh || !activeSessionId ? `sess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` : activeSessionId;
      const nextTitle = isFresh
        ? options?.displayTitle || (finalPrompt.length > 22 ? `${finalPrompt.slice(0, 22)}…` : finalPrompt)
        : sessionTitle || finalPrompt.slice(0, 22);

      const sendAttachments = [...attachments];
      const sendCircle = !isFresh && (options?.useCircle ?? Boolean(circleSelection)) ? circleSelection : null;

      setActiveSessionId(sessionId);
      setSessionTitle(nextTitle);
      setSteps(retainedSteps);
      setHistory(retainedHistory);
      setCursor(Math.max(0, retainedSteps.length - 1));
      setStepDone(true);
      setPaused(false);
      setErrorMsg(null);
      setStreaming(true);
      setInput('');
      setAttachments([]);
      setUserTool(null);
      setAnalogyVoted(null);
      if (isFresh) {
        setUserStrokes([]);
        setQuizAnswers({});
        setOkfContext(null);
        setPortalBreadcrumbs([]);
      }
      setSidebarTab('outline');

      const startIndex = retainedSteps.length;
      let receivedFirst = false;
      const collectedSteps: BoardStep[] = [...retainedSteps];
      const assistantTexts: string[] = [];

      try {
        const res = await fetch('/api/whiteboard/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId,
            prompt: finalPrompt,
            style,
            currentBoardOps,
            history: retainedHistory,
            attachments: sendAttachments.length ? sendAttachments : undefined,
            circleSelection: sendCircle,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`服务请求失败 (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() ?? '';

          for (const block of blocks) {
            const dataLines = block
              .split('\n')
              .filter((l) => l.startsWith('data:'))
              .map((l) => l.slice(5).trim());
            if (!dataLines.length) continue;

            const payload = JSON.parse(dataLines.join('\n')) as
              | StreamOkfContextEvent
              | StreamBoardStepEvent
              | { type: string; message?: string };
            if (payload.type === 'okf_context') {
              setOkfContext(payload as StreamOkfContextEvent);
            } else if (payload.type === 'board_step') {
              const ev = payload as StreamBoardStepEvent;
              registerGlyphs(ev.glyphs);
              if (ev.step.degraded) {
                flashNotice('严谨派模型暂时不可用，本步已自动由主讲模型降级接力');
              }
              collectedSteps.push(ev.step);
              assistantTexts.push(ev.step.say);
              setSteps([...collectedSteps]);
              if (!receivedFirst) {
                receivedFirst = true;
                setCursor(startIndex);
                setStepDone(false);
                setPlaySeq((n) => n + 1);
              }
            } else if (payload.type === 'error') {
              setErrorMsg(payload.message || '生成出错');
            }
          }
        }

        const nextHistory = [
          ...retainedHistory,
          { role: 'user' as const, content: finalPrompt },
          ...(assistantTexts.length ? [{ role: 'assistant' as const, content: assistantTexts.join(' ') }] : []),
        ];
        setHistory(nextHistory);

        if (collectedSteps.length > 0 && !readOnly) {
          await syncSessionToServer({
            id: sessionId,
            title: nextTitle,
            style,
            voiceId,
            steps: collectedSteps,
            history: nextHistory,
            userStrokes: isFresh ? [] : userStrokes,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
          // Refresh OKF panel shortly after background distillation finishes
          window.setTimeout(() => setOkfRefresh((v) => v + 1), 1600);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setErrorMsg((err as Error).message || '网络异常，请重试');
        }
      } finally {
        if (abortRef.current === controller) {
          setStreaming(false);
        }
      }
    },
    [
      attachments,
      steps,
      stepDone,
      cursor,
      history,
      activeSessionId,
      sessionTitle,
      circleSelection,
      style,
      voiceId,
      userStrokes,
      readOnly,
      syncSessionToServer,
    ],
  );

  const handleInterrupt = useCallback(() => {
    abortRef.current?.abort();
    setStreaming(false);
    setPaused(true);
    inputRef.current?.focus();
  }, []);

  // Voice interrupt input hook
  const voice = useVoiceInput({
    lang: voiceId.startsWith('en') ? 'en-US' : 'zh-CN',
    onStart: () => {
      if (streaming || (isPlaying && !paused)) {
        handleInterrupt();
      }
    },
    onFinal: (spoken) => {
      askTutor(spoken);
    },
  });

  // File / Image upload, paste, and drag-drop handler
  const ingestFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).slice(0, 3);
      for (const file of list) {
        if (file.type.startsWith('image/')) {
          const dataUrl = await compressImageFile(file);
          setAttachments((prev) => [...prev, { kind: 'image', name: file.name || '粘贴截图.jpg', dataUrl }]);
          flashNotice(`已添加图片：${file.name || '粘贴截图'}`);
        } else {
          const dataUrl = await readFileAsDataUrl(file);
          const res = await fetch('/api/whiteboard/extract-file', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: file.name, data: dataUrl }),
          });
          if (!res.ok) {
            setErrorMsg(`无法解析文件 ${file.name}`);
            continue;
          }
          const parsed = (await res.json()) as { kind: 'pdf' | 'text'; text: string; pages?: number; warning?: string };
          if (parsed.warning && !parsed.text) {
            setErrorMsg(parsed.warning);
            continue;
          }
          setAttachments((prev) => [
            ...prev,
            {
              kind: parsed.kind,
              name: parsed.pages ? `${file.name} (${parsed.pages}页)` : file.name,
              text: parsed.text,
            },
          ]);
          flashNotice(`已载入资料：${file.name}`);
        }
      }
    },
    [flashNotice],
  );

  const handlePaste = useCallback(
    (e: ClipboardEvent<HTMLElement>) => {
      if (readOnly) return;
      const items = e.clipboardData?.files;
      if (items && items.length > 0) {
        e.preventDefault();
        ingestFiles(items);
      }
    },
    [readOnly, ingestFiles],
  );

  const handleDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      setDraggingFile(false);
      if (readOnly) return;
      if (e.dataTransfer?.files?.length) {
        ingestFiles(e.dataTransfer.files);
      }
    },
    [readOnly, ingestFiles],
  );

  const handleNewBoard = useCallback(() => {
    abortRef.current?.abort();
    setStreaming(false);
    setActiveSessionId(null);
    setSessionTitle('');
    setSteps([]);
    setHistory([]);
    setCursor(0);
    setStepDone(true);
    setPaused(false);
    setUserTool(null);
    setUserStrokes([]);
    setQuizAnswers({});
    setAttachments([]);
    setErrorMsg(null);
    boardRef.current?.resetViewport();
  }, []);

  // List entries are summaries only; fetch the full session (steps/history) on open.
  const handleOpenSession = useCallback(async (sess: SessionSummary) => {
    abortRef.current?.abort();
    setStreaming(false);
    setActiveSessionId(sess.id);
    setSessionTitle(sess.title);
    setStyle(sess.style || 'feynman');
    setVoiceId(sess.voiceId || VOICE_PRESETS[0].id);
    setUserTool(null);
    setQuizAnswers({});
    setErrorMsg(null);
    setPaused(false);
    setSidebarTab('outline');
    boardRef.current?.resetViewport();

    let full: SessionRecord;
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sess.id)}`);
      if (!res.ok) throw new Error('课堂不存在或已被删除');
      const data = (await res.json()) as { session: SessionRecord; glyphs: GlyphMap };
      full = data.session;
      registerGlyphs(data.glyphs);
      setGlyphRev((v) => v + 1);
    } catch (err) {
      setErrorMsg((err as Error).message);
      return;
    }

    setSteps(full.steps);
    setHistory(full.history);
    setUserStrokes(full.userStrokes ?? []);

    const loadedNew = await ensureGlyphsForSteps(full.steps);
    if (loadedNew) setGlyphRev((v) => v + 1);

    setCursor(0);
    setStepDone(false);
    setPlaySeq((n) => n + 1);
  }, []);

  const handleDeleteSession = useCallback(
    async (id: string) => {
      await fetch(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => void 0);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (activeSessionId === id) {
        handleNewBoard();
      }
    },
    [activeSessionId, handleNewBoard],
  );

  const jumpToStep = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= steps.length) return;
      setPaused(false);
      setCursor(idx);
      setStepDone(false);
      setPlaySeq((n) => n + 1);
    },
    [steps.length],
  );

  const handleCopyShareLink = useCallback(async () => {
    if (!activeSessionId || !steps.length) return;
    // Ensure latest state is persisted before sharing
    if (!readOnly) {
      await syncSessionToServer({
        id: activeSessionId,
        title: sessionTitle || '白板课程',
        style,
        voiceId,
        steps,
        history,
        userStrokes,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
    const url = `${window.location.origin}/?share=${encodeURIComponent(activeSessionId)}`;
    await navigator.clipboard?.writeText(url).catch(() => void 0);
    setCopiedShare(true);
    flashNotice('已复制只读分享链接，可直接发给他人回放');
    window.setTimeout(() => setCopiedShare(false), 2200);
  }, [activeSessionId, steps, readOnly, syncSessionToServer, sessionTitle, style, voiceId, history, userStrokes, flashNotice]);

  const handleToggleRecord = useCallback(async () => {
    if (recording && recorderRef.current) {
      await recorderRef.current.stop();
      recorderRef.current = null;
      setRecording(false);
      flashNotice('带配音与字幕的高清微课视频 (.webm) 已导出下载');
      return;
    }
    try {
      const slug = (sessionTitle || 'inkstudio-lesson').replace(/[\\/:*?"<>|\s]+/g, '-');
      const audioStream = muted ? null : speech.getAudioCaptureStream();
      recorderRef.current = startWhiteboardRecording({
        getSvg: () => boardRef.current?.getSvgElement() ?? null,
        getCaption: () => liveCaptionRef.current,
        audioStream,
        filename: `${slug}.webm`,
      });
      setRecording(true);
      setExportMenuOpen(false);
      if (steps.length > 0) {
        setPaused(false);
        setCursor(0);
        setStepDone(false);
        setPlaySeq((n) => n + 1);
      }
      flashNotice('正在合流录制白板动画 + 配音 + 字幕… 播完点「停止并保存视频」');
    } catch (err) {
      setErrorMsg((err as Error).message || '当前浏览器不支持录制');
    }
  }, [recording, sessionTitle, muted, speech, steps.length, flashNotice]);

  const handleSaveStepEdit = useCallback(
    async (idx: number) => {
      const nextSteps = steps.map((s, i) =>
        i === idx
          ? {
              ...s,
              title: editTitle.trim() || undefined,
              say: editSay.trim() || s.say,
              ops: s.ops.map((op) => (op.say ? { ...op, say: undefined } : op)),
            }
          : s,
      );
      setSteps(nextSteps);
      setEditingStepIdx(null);
      if (activeSessionId && !readOnly) {
        await syncSessionToServer({
          id: activeSessionId,
          title: sessionTitle || '白板课程',
          style,
          voiceId,
          steps: nextSteps,
          history,
          userStrokes,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      }
      // Replay the edited step immediately with refreshed TTS voiceover
      setPaused(false);
      setCursor(idx);
      setStepDone(false);
      setPlaySeq((n) => n + 1);
      flashNotice(`已更新第 ${idx + 1} 步台词并重新配音`);
    },
    [steps, editTitle, editSay, activeSessionId, readOnly, syncSessionToServer, sessionTitle, style, voiceId, history, userStrokes, flashNotice],
  );

  const handleStartMicroReview = useCallback(
    (items: OkfReviewItem[]) => {
      if (!items.length) return;
      const summary = items
        .map((it) => `「${it.title}」(${it.reason}${it.misconceptions[0] ? `，曾误解：${it.misconceptions[0]}` : ''})`)
        .join('；');
      askTutor(
        `请为我画一堂 3 分钟「遗忘曲线唤醒微复习课」，快速帮我重温以下知识点并针对历史易错点出 1 道变式小测：${summary}`,
        { fresh: true, displayTitle: `今日微复习：${items[0].title}` },
      );
    },
    [askTutor],
  );

  const handleCloneShared = useCallback(async () => {
    if (!steps.length) return;
    const cloneId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await syncSessionToServer({
      id: cloneId,
      title: `${sessionTitle || '白板课'} (副本)`,
      style,
      voiceId,
      steps,
      history,
      userStrokes,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setActiveSessionId(cloneId);
    onExitShare?.();
    flashNotice('已克隆到你的工作台，现在可以继续追问与批注');
  }, [steps, syncSessionToServer, sessionTitle, style, voiceId, history, userStrokes, onExitShare, flashNotice]);

  const cycleTexture = useCallback(() => {
    setTexture((prev) => {
      const idx = TEXTURE_CYCLE.findIndex((t) => t.id === prev);
      return TEXTURE_CYCLE[(idx + 1) % TEXTURE_CYCLE.length].id;
    });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (e.key === 'Escape') {
        if (exportMenuOpen) {
          setExportMenuOpen(false);
          return;
        }
        if (userTool) {
          setUserTool(null);
          return;
        }
        if (streaming || (isPlaying && !paused)) {
          handleInterrupt();
        }
        return;
      }

      if (typing) return;

      if (e.code === 'Space' && isPlaying) {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === 'ArrowLeft' && cursor > 0) {
        e.preventDefault();
        jumpToStep(cursor - 1);
      } else if (e.key === 'ArrowRight' && cursor < steps.length - 1) {
        e.preventDefault();
        jumpToStep(cursor + 1);
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'f') {
        setFocusMode((f) => !f);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exportMenuOpen, userTool, streaming, isPlaying, paused, cursor, steps.length, handleInterrupt, jumpToStep]);

  const isEmpty = steps.length === 0 && !streaming;
  const activeClauses = isPlaying ? (playback.schedule?.clauses ?? null) : null;
  liveCaptionRef.current = currentStep?.say ?? '';
  const currentTextureLabel = TEXTURE_CYCLE.find((t) => t.id === texture)?.label ?? '纯白板';
  const showSidebar = sidebarOpen && !focusMode;

  return (
    <div
      className={`studio-grid${showSidebar ? '' : ' is-wide'}${focusMode ? ' is-focus' : ''}${draggingFile ? ' is-drop-active' : ''}`}
      onPaste={handlePaste}
      onDragOver={(e) => {
        e.preventDefault();
        if (!readOnly) setDraggingFile(true);
      }}
      onDragLeave={() => setDraggingFile(false)}
      onDrop={handleDrop}
    >
      {/* Hidden file picker for image / PDF / code */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.pdf,.txt,.md,.ts,.tsx,.js,.jsx,.py,.java,.go,.json,.csv"
        hidden
        onChange={(e) => {
          if (e.target.files?.length) ingestFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Primary Whiteboard Stage */}
      <section className="studio-stage" aria-label="AI 实时白板舞台">
        {/* Shared Read-only Banner */}
        {readOnly && (
          <div className="share-banner">
            <span>你正在浏览一堂只读分享白板课</span>
            <div className="share-banner-actions">
              <button type="button" className="share-clone-btn" onClick={handleCloneShared}>
                克隆到我的工作台继续追问
              </button>
              <button type="button" className="ribbon-btn" onClick={onExitShare}>
                回到首页
              </button>
            </div>
          </div>
        )}

        {/* Stage Action Ribbon */}
        <div className="stage-ribbon">
          <div className="stage-ribbon-left">
            <span className={`live-dot${streaming ? ' is-streaming' : isPlaying && !paused ? ' is-playing' : ''}`} />
            <span className="stage-status-text">
              {streaming
                ? 'AI 正在构思并书写板书…'
                : isPlaying && !paused
                  ? `讲解中 · 第 ${cursor + 1}/${steps.length} 步`
                  : steps.length > 0
                    ? `已完成 ${steps.length} 步板书`
                    : 'AI 私教已就绪'}
            </span>

            {/* Style Selector (#6) */}
            {!readOnly && (
              <select
                className="ribbon-select"
                value={style}
                onChange={(e) => setStyle(e.target.value as TutorStyle)}
                title="切换讲解风格与板书深度"
                aria-label="讲解风格"
              >
                {TUTOR_STYLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    风格：{s.label}
                  </option>
                ))}
              </select>
            )}

            {/* Voice Selector (#9) */}
            {style === 'debate' ? (
              <span
                className="ribbon-select is-debate-audio"
                title={
                  serverModels?.primary && serverModels?.debateCritic
                    ? `双师辩论模式：直觉派 ${serverModels.primary}（左声道 L）× 严谨派 ${serverModels.debateCritic}（右声道 R）同台接力`
                    : '双师辩论模式：自动按角色分配左/右声道空间声场（直觉派 L · 严谨派 R）'
                }
              >
                {serverModels?.primary && serverModels?.debateCritic
                  ? `双师：${serverModels.primary}(L) × ${serverModels.debateCritic}(R)`
                  : '声场：双师左/右声道'}
              </span>
            ) : (
              <select
                className="ribbon-select"
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                title="切换 AI 讲解音色"
                aria-label="讲解音色"
              >
                {VOICE_PRESETS.map((v) => (
                  <option key={v.id} value={v.id}>
                    音色：{v.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="stage-ribbon-actions">
            {recording && (
              <button type="button" className="ribbon-btn is-recording" onClick={handleToggleRecord}>
                <Square size={12} fill="currentColor" />
                <span>停止并保存视频</span>
              </button>
            )}

            {!readOnly && (
              <button
                type="button"
                className="ribbon-btn"
                onClick={() => setCodeTraceOpen(true)}
                title="在隔离沙盒中运行 JS 算法代码并编译为确定性手绘板书"
              >
                <FileCode size={14} strokeWidth={1.8} />
                <span>代码步进</span>
              </button>
            )}

            <button type="button" className="ribbon-btn" onClick={cycleTexture} title="切换白板表面底纹">
              <Grid2x2 size={14} strokeWidth={1.8} />
              <span>{currentTextureLabel}</span>
            </button>

            {/* Unified Export Dropdown (#7 & #8) */}
            <div className="export-wrap">
              <button
                type="button"
                className={`ribbon-btn${exportMenuOpen ? ' is-active' : ''}`}
                disabled={isEmpty}
                onClick={() => setExportMenuOpen((o) => !o)}
              >
                <Download size={14} strokeWidth={1.8} />
                <span>导出</span>
              </button>
              {exportMenuOpen && (
                <div className="export-menu" role="menu">
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      const slug = (sessionTitle || 'inkstudio-board').replace(/[\\/:*?"<>|\s]+/g, '-');
                      exportWhiteboardPng(boardRef.current?.getSvgElement() ?? null, `${slug}.png`);
                    }}
                  >
                    <ImageIcon size={14} /> 导出当前帧高清 PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      exportLessonMarkdown(sessionTitle || '墨板学习笔记', steps);
                      flashNotice('已导出 Markdown 图文讲义');
                    }}
                  >
                    <FileText size={14} /> 导出整课 Markdown 讲义
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      exportLessonPrintablePdf(sessionTitle || '墨板学习笔记', steps);
                    }}
                  >
                    <Printer size={14} /> 导出图文 PDF 讲义（打印）
                  </button>
                  <button type="button" onClick={handleToggleRecord}>
                    <Film size={14} /> {recording ? '停止录制并保存 WebM' : '从头录制微课视频 (.webm)'}
                  </button>
                </div>
              )}
            </div>

            {/* Share Link Button (#9) */}
            {!isEmpty && activeSessionId && (
              <button type="button" className="ribbon-btn" onClick={handleCopyShareLink} title="复制只读分享链接">
                {copiedShare ? <Check size={14} /> : <Share2 size={14} strokeWidth={1.8} />}
                <span>{copiedShare ? '已复制' : '分享'}</span>
              </button>
            )}

            <button
              type="button"
              className="ribbon-btn"
              onClick={() => setFocusMode((f) => !f)}
              title="专注全屏模式 (F)"
            >
              {focusMode ? <Minimize2 size={14} strokeWidth={1.8} /> : <Maximize2 size={14} strokeWidth={1.8} />}
              <span>{focusMode ? '退出专注' : '专注'}</span>
            </button>

            {!focusMode && (
              <button
                type="button"
                className="ribbon-btn"
                onClick={() => setSidebarOpen((o) => !o)}
                title={sidebarOpen ? '收起学习脉络面板' : '展开学习脉络面板'}
              >
                {sidebarOpen ? (
                  <PanelRightClose size={14} strokeWidth={1.8} />
                ) : (
                  <PanelRightOpen size={14} strokeWidth={1.8} />
                )}
                <span>{sidebarOpen ? '收起侧栏' : '脉络与主题'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Toast feedback banner */}
        {noticeMsg && <div className="studio-toast">{noticeMsg}</div>}

        {/* OKF Personalization Connection Bar (visible analogy anchoring + instant feedback) */}
        {!isEmpty && okfContext && (okfContext.anchors.length > 0 || okfContext.backgroundUsed.length > 0) && (
          <div className="okf-context-bar">
            <div className="okf-context-left">
              <Brain size={14} />
              <span>已结合你的 OKF 知识画像：</span>
              {okfContext.anchors.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="okf-anchor-chip"
                  title={a.sourceSessionId ? '点击回看原白板课' : `掌握度：${a.mastery}`}
                  onClick={() => {
                    if (a.sourceSessionId) {
                      const hit = sessions.find((s) => s.id === a.sourceSessionId);
                      if (hit) handleOpenSession(hit);
                    } else {
                      setSidebarOpen(true);
                      setSidebarTab('profile');
                    }
                  }}
                >
                  {a.title}
                </button>
              ))}
              {okfContext.anchors.length === 0 &&
                okfContext.backgroundUsed.slice(0, 3).map((bg) => (
                  <span key={bg} className="okf-anchor-chip is-static">
                    {bg}
                  </span>
                ))}
            </div>

            {!readOnly && (
              <div className="okf-context-feedback">
                <button
                  type="button"
                  className={`okf-fb-btn${analogyVoted === 'worked' ? ' is-on' : ''}`}
                  onClick={async () => {
                    setAnalogyVoted('worked');
                    await fetch('/api/okf/analogy-feedback', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        conceptIds: okfContext.anchors.map((a) => a.id),
                        worked: true,
                        analogyText: currentStep?.title || sessionTitle || '本次类比讲解',
                      }),
                    }).catch(() => void 0);
                    setOkfRefresh((v) => v + 1);
                    triggerCelebration('已记住这个奏效的类比！', '下次讲解新概念时会优先沿用你喜欢的思维方式', 'soft', muted);
                  }}
                >
                  <ThumbsUp size={12} /> 秒懂
                </button>
                <button
                  type="button"
                  className={`okf-fb-btn${analogyVoted === 'avoid' ? ' is-warn' : ''}`}
                  disabled={streaming}
                  onClick={async () => {
                    setAnalogyVoted('avoid');
                    await fetch('/api/okf/analogy-feedback', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        conceptIds: okfContext.anchors.map((a) => a.id),
                        worked: false,
                        analogyText: currentStep?.title || sessionTitle || '上次比喻',
                      }),
                    }).catch(() => void 0);
                    setOkfRefresh((v) => v + 1);
                    askTutor('刚才这个比喻我没太 get 到，请换一个更贴近日常生活的全新类比在白板上重画讲解！');
                  }}
                >
                  <RefreshCw size={12} /> 换个比喻
                </button>
              </div>
            )}
          </div>
        )}

        {/* Multi-page Whiteboard Tabs (#3) */}
        {pages.length > 1 && (
          <div className="board-pages-bar" role="tablist" aria-label="多页白板切换">
            {pages.map((p) => (
              <button
                key={p.pageNumber}
                type="button"
                role="tab"
                aria-selected={p.pageNumber === activePageNumber}
                className={`board-page-tab${p.pageNumber === activePageNumber ? ' is-active' : ''}`}
                onClick={() => {
                  setPortalBreadcrumbs([]);
                  jumpToStep(p.endStep);
                }}
              >
                <span>P.{p.pageNumber}</span>
                <em>{p.title}</em>
              </button>
            ))}
          </div>
        )}

        {/* Whiteboard Frame + Floating Magnetic Ink Tool Dock */}
        <div className="lbd-board">
          <Whiteboard
            ref={boardRef}
            steps={steps}
            cursor={cursor}
            stepDone={stepDone}
            clock={playback.clock}
            schedule={isPlaying ? playback.schedule : null}
            thinking={streaming && (!isPlaying || !playback.schedule)}
            texture={texture}
            userTool={userTool}
            userStrokes={userStrokes}
            highlightedOpIds={circleSelection?.opIds ?? []}
            activePageNumber={activePageNumber}
            availablePageNumbers={availablePageNumbers}
            portalBreadcrumbs={portalBreadcrumbs}
            onPortalDrillIn={handlePortalDrillIn}
            onPortalJumpBack={handlePortalJumpBack}
            onUserStrokesChange={setUserStrokes}
          >
            {isEmpty && (
              <div className="wb-intro-layer">
                <div className="wb-intro-badge">
                  <Sparkles size={13} />
                  <span>由 AI 驱动实时板书 · 支持 Ctrl+V 贴图 / 拖入 PDF 与代码</span>
                </div>
                <div className="wb-intro-prompt-title">今天想把什么概念彻底画明白？</div>
                <form
                  className="wb-intro-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    askTutor(input, { fresh: true });
                  }}
                >
                  <button
                    type="button"
                    className="wb-intro-attach"
                    onClick={() => fileInputRef.current?.click()}
                    title="上传题目截图、PDF 或代码文件"
                  >
                    <Paperclip size={17} />
                  </button>
                  <input
                    type="text"
                    className="wb-intro-input"
                    placeholder="输入知识点、公式，或粘贴一道题目截图…"
                    value={voice.listening && voice.interim ? voice.interim : input}
                    onChange={(e) => setInput(e.target.value)}
                  />
                  {voice.supported && (
                    <button
                      type="button"
                      className={`wb-intro-mic${voice.listening ? ' is-listening' : ''}`}
                      onClick={voice.toggle}
                      title="语音提问"
                    >
                      {voice.listening ? <MicOff size={16} /> : <Mic size={16} />}
                    </button>
                  )}
                  <button
                    type="submit"
                    className="wb-intro-go"
                    disabled={!input.trim() && !attachments.length}
                    aria-label="开始讲解"
                  >
                    <ArrowUp size={18} />
                  </button>
                </form>

                {attachments.length > 0 && (
                  <div className="attach-strip is-centered">
                    {attachments.map((att, idx) => (
                      <span key={idx} className="attach-chip">
                        {att.kind === 'image' && att.dataUrl ? (
                          <img src={att.dataUrl} alt={att.name} className="attach-thumb" />
                        ) : (
                          <FileCode size={13} />
                        )}
                        <span>{att.name}</span>
                        <button
                          type="button"
                          onClick={() => setAttachments((p) => p.filter((_, i) => i !== idx))}
                          aria-label="移除附件"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="wb-intro-chips">
                  {TOPIC_LIBRARY.slice(0, 4).map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      className="wb-chip"
                      onClick={() => askTutor(item.prompt, { fresh: true, displayTitle: item.title })}
                    >
                      <span className="wb-chip-cat">{item.category}</span>
                      {item.title}
                    </button>
                  ))}
                </div>

                <div className="wb-intro-features" aria-label="核心特色">
                  <span>Ctrl+V 贴图解题</span>
                  <i>·</i>
                  <span>拿笔圈画原地追问</span>
                  <i>·</i>
                  <span>可拖拽交互曲线</span>
                  <i>·</i>
                  <span>OKF 个人知识图谱</span>
                </div>
              </div>
            )}

            {draggingFile && (
              <div className="wb-drop-overlay">
                松开鼠标，立即将图片 / PDF / 代码交给 AI 在白板上精读拆解
              </div>
            )}

            {paused && isPlaying && (
              <div className="wb-paused">已暂停 · 按 Space 继续，或在下方直接追问</div>
            )}
          </Whiteboard>

          <MarkerTray
            clock={playback.clock}
            ops={isPlaying ? (playback.schedule?.ops ?? null) : null}
            userTool={userTool}
            userStrokeCount={userStrokes.length}
            showDrawTip={!readOnly && !isEmpty && !drawTipDismissed && userStrokes.length === 0 && !streaming}
            onDismissDrawTip={() => {
              setDrawTipDismissed(true);
              try {
                localStorage.setItem('inkstudio_draw_tip_seen', '1');
              } catch {
                // ignore
              }
            }}
            onSelectTool={setUserTool}
            onClearAnnotations={() => setUserStrokes([])}
          />
        </div>

        {/* Lesson Complete Next-Step Action Bar (non-intrusive positive closure) */}
        {!isEmpty && !streaming && stepDone && cursor === steps.length - 1 && !pendingQuiz && !readOnly && (
          <div className="lesson-complete-bar">
            <div className="lesson-complete-left">
              <Sparkles size={15} />
              <span>本轮 {steps.length} 步板书已讲完！趁热打铁效果最好：</span>
            </div>
            <div className="lesson-complete-actions">
              {onGoFeynman && (
                <button
                  type="button"
                  className="lesson-complete-btn is-primary"
                  onClick={() => onGoFeynman(sessionTitle || steps[0]?.title || '')}
                >
                  <Award size={13} /> 去费曼验收讲给 AI 听
                </button>
              )}
              <button
                type="button"
                className="lesson-complete-btn"
                onClick={() => exportLessonPrintablePdf(sessionTitle || '墨板学习笔记', steps)}
              >
                <Printer size={13} /> 导出图文讲义
              </button>
              <button type="button" className="lesson-complete-btn" onClick={handleNewBoard}>
                <Plus size={13} /> 学下一个主题
              </button>
            </div>
          </div>
        )}

        {/* Dynamic Live Quiz Checkpoint Card (#4) */}
        {stepDone && currentStep?.quiz && (
          <div className="live-quiz-card">
            <div className="live-quiz-head">
              <span className="live-quiz-badge">随堂直觉小测</span>
              <p className="live-quiz-prompt">{currentStep.quiz.prompt}</p>
            </div>
            <div className="live-quiz-options">
              {currentStep.quiz.options.map((opt) => {
                const answered = quizAnswers[cursor];
                const isPicked = answered?.choice === opt.key;
                const isRight = answered && opt.key === currentStep.quiz!.correct;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    className={`lbd-option${isRight ? ' is-right' : ''}${isPicked && !answered.correct ? ' is-wrong' : ''}`}
                    onClick={() => {
                      const ok = opt.key === currentStep.quiz!.correct;
                      setQuizAnswers((prev) => ({ ...prev, [cursor]: { choice: opt.key, correct: ok } }));
                      if (ok) {
                        triggerCelebration(
                          '回答正确！掌握度提升',
                          '已自动同步更新到你的 OKF 个人知识画像',
                          'soft',
                          muted,
                        );
                      }
                      if (!readOnly) {
                        fetch('/api/okf/quiz-feedback', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            sessionId: activeSessionId || undefined,
                            topic: sessionTitle || currentStep.title || '课堂知识点',
                            quizPrompt: currentStep.quiz!.prompt,
                            chosenLabel: opt.label,
                            isCorrect: ok,
                            explanation: currentStep.quiz!.explanation,
                          }),
                        })
                          .then(() => setOkfRefresh((v) => v + 1))
                          .catch(() => void 0);
                      }
                    }}
                  >
                    <span className="lbd-option-key">{opt.key}</span>
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {quizAnswers[cursor] && (
              <div className={`live-quiz-feedback${quizAnswers[cursor].correct ? ' is-ok' : ' is-err'}`}>
                <span>
                  {quizAnswers[cursor].correct
                    ? `答对了！${currentStep.quiz.explanation || '直觉非常准确。'}`
                    : `正确答案是 ${currentStep.quiz.correct}。${currentStep.quiz.explanation || ''}`}
                </span>
                {!quizAnswers[cursor].correct && !readOnly && (
                  <button
                    type="button"
                    className="quiz-remediate-btn"
                    onClick={() => {
                      const picked = currentStep.quiz!.options.find((o) => o.key === quizAnswers[cursor].choice);
                      askTutor(
                        `刚才的随堂测验题“${currentStep.quiz!.prompt}”我错选了 ${quizAnswers[cursor].choice}（${picked?.label ?? ''}），请在白板上针对我的这个误区画一个直观反例纠正我！`,
                      );
                    }}
                  >
                    让 AI 在白板上画反例纠正我
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Scrubbable Timeline + Caption + Transport */}
        {!isEmpty && (
          <div className="stage-controls-card">
            {isPlaying && playback.schedule && (
              <ScrubBar
                clock={playback.clock}
                duration={playback.schedule.end}
                onSeek={playback.seek}
                speed={speed}
                onSpeedChange={setSpeed}
              />
            )}

            <div className="lbd-bar">
              <div className="lbd-beats">
                <span className="lbd-beat-ticks">
                  {steps.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`beat-tick-btn${idx <= cursor ? ' is-on' : ''}${idx === cursor ? ' is-current' : ''}`}
                      onClick={() => jumpToStep(idx)}
                      title={`跳至第 ${idx + 1} 步`}
                      aria-label={`跳至第 ${idx + 1} 步`}
                    />
                  ))}
                </span>
                <span className="lbd-beat-title">
                  {currentStep?.title || `第 ${cursor + 1} / ${steps.length} 步`}
                </span>
              </div>

              <div className="lbd-said">
                {activeClauses && (
                  <CaptionBar
                    clock={playback.clock}
                    clauses={activeClauses}
                    speaker={currentStep?.speaker}
                    degraded={currentStep?.degraded}
                  />
                )}
                {!activeClauses && (errorMsg || voice.error) && (
                  <span className="wb-error-text">{errorMsg || voice.error}</span>
                )}
                {!activeClauses && !errorMsg && !voice.error && currentStep?.say && (() => {
                  const sp = getSpeakerProfile(currentStep.speaker);
                  return (
                    <div className="wb-caption">
                      {sp && (
                        <span
                          className={`wb-speaker-badge${currentStep.degraded ? ' is-degraded' : ''}`}
                          style={{ borderColor: INK_VAR[sp.color] }}
                        >
                          <i className="wb-speaker-dot" style={{ background: INK_VAR[sp.color] }} />
                          <span>{sp.shortName}</span>
                          <em className="wb-speaker-ch">{sp.channelTag}</em>
                          {currentStep.degraded && <em className="wb-speaker-degraded">降级</em>}
                        </span>
                      )}
                      <p className="wb-caption-static">{currentStep.say}</p>
                    </div>
                  );
                })()}
              </div>

              <div className="lbd-controls">
                <button
                  type="button"
                  className="lbd-icon"
                  onClick={() => jumpToStep(cursor - 1)}
                  disabled={cursor <= 0}
                  title="上一步 (←)"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  className="lbd-icon is-primary"
                  onClick={() => {
                    if (stepDone) jumpToStep(cursor);
                    else setPaused((p) => !p);
                  }}
                  title={paused || stepDone ? '播放/重放当前步 (Space)' : '暂停 (Space)'}
                >
                  {paused || stepDone ? <Play size={15} strokeWidth={2} /> : <Pause size={15} strokeWidth={2} />}
                </button>
                <button
                  type="button"
                  className="lbd-icon"
                  onClick={() => jumpToStep(cursor + 1)}
                  disabled={cursor >= steps.length - 1}
                  title="下一步 (→)"
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  className="lbd-icon"
                  onClick={() => setMuted((m) => !m)}
                  title={muted ? '打开声音 (M)' : '静音 (M)'}
                >
                  {muted ? <VolumeX size={15} strokeWidth={1.8} /> : <Volume2 size={15} strokeWidth={1.8} />}
                </button>
                <button type="button" className="lbd-icon" onClick={() => jumpToStep(0)} title="从第 1 步重播">
                  <RotateCcw size={15} strokeWidth={1.8} />
                </button>
                {!readOnly && (
                  <button type="button" className="lbd-icon" onClick={handleNewBoard} title="新建空白白板">
                    <Trash2 size={15} strokeWidth={1.8} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Circle-to-Ask Banner + Quick Follow-ups + Voice/Multimodal Ask Dock */}
        {!isEmpty && !readOnly && (
          <div className="dock-cluster">
            {/* Circle-to-Ask contextual ribbon (#1) */}
            {circleSelection && (
              <div className="circle-ask-bar">
                <Target size={14} />
                <span className="circle-ask-text">
                  {circleSelection.summary.length > 0
                    ? `已精准识别你圈选的 ${circleSelection.summary.length} 处板书：${circleSelection.summary.slice(0, 2).join('、')}`
                    : '已捕获你的白板圈选区域'}
                </span>
                <button
                  type="button"
                  className="circle-ask-btn"
                  disabled={streaming}
                  onClick={() => askTutor('请针对我刚才在白板上圈选出来的这部分内容，拉引线原地放大拆解一下！', { useCircle: true })}
                >
                  原地拉引线拆解
                </button>
              </div>
            )}

            <div className="quick-followups" aria-label="快捷追问">
              {QUICK_FOLLOWUPS.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  className="followup-pill"
                  disabled={streaming}
                  onClick={() => askTutor(q.prompt)}
                >
                  {q.label}
                </button>
              ))}
            </div>

            {attachments.length > 0 && (
              <div className="attach-strip">
                {attachments.map((att, idx) => (
                  <span key={idx} className="attach-chip">
                    {att.kind === 'image' && att.dataUrl ? (
                      <img src={att.dataUrl} alt={att.name} className="attach-thumb" />
                    ) : (
                      <FileCode size={13} />
                    )}
                    <span>{att.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((p) => p.filter((_, i) => i !== idx))}
                      aria-label="移除附件"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <form
              className="wb-dock"
              onSubmit={(e) => {
                e.preventDefault();
                askTutor(input);
              }}
            >
              {(streaming || (isPlaying && !paused)) && (
                <button type="button" className="wb-interrupt-btn" onClick={handleInterrupt} title="立即打断 (Esc)">
                  <Hand size={14} /> 打断
                </button>
              )}
              <button
                type="button"
                className="wb-dock-tool"
                onClick={() => fileInputRef.current?.click()}
                title="附带图片、PDF 或代码文件（也支持直接 Ctrl+V 粘贴）"
              >
                <Paperclip size={16} />
              </button>
              <input
                ref={inputRef}
                type="text"
                className="wb-dock-input"
                placeholder={
                  voice.listening
                    ? '正在倾听你的提问，说完自动发送…'
                    : circleSelection
                      ? '输入你想问圈选部分的问题（留空可点上方「原地拉引线拆解」）…'
                      : '随时打断追问、粘贴截图，或点右侧麦克风直接开口问…'
                }
                value={voice.listening && voice.interim ? voice.interim : input}
                onChange={(e) => setInput(e.target.value)}
              />
              {voice.supported && (
                <button
                  type="button"
                  className={`wb-dock-tool${voice.listening ? ' is-listening' : ''}`}
                  onClick={voice.toggle}
                  title={voice.listening ? '停止语音并发送' : '点击说话随时语音打断提问'}
                  aria-label="语音提问"
                >
                  {voice.listening ? <MicOff size={16} /> : <Mic size={16} />}
                </button>
              )}
              <button
                type="submit"
                className="wb-dock-send"
                disabled={!input.trim() && !attachments.length}
                aria-label="发送追问"
              >
                <ArrowUp size={16} />
              </button>
            </form>
          </div>
        )}
      </section>

      {/* Collapsible Right Studio Inspector Panel */}
      {showSidebar && (
        <aside className="studio-aside" aria-label="课程脉络与知识画像">
          <div className="aside-tabs is-three" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'outline'}
              className={`aside-tab${sidebarTab === 'outline' ? ' is-active' : ''}`}
              onClick={() => setSidebarTab('outline')}
            >
              <Layers size={14} />
              <span>脉络</span>
              {steps.length > 0 && <em className="aside-count">{steps.length}</em>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'profile'}
              className={`aside-tab${sidebarTab === 'profile' ? ' is-active' : ''}`}
              onClick={() => setSidebarTab('profile')}
            >
              <Brain size={14} />
              <span>知识画像</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'library'}
              className={`aside-tab${sidebarTab === 'library' ? ' is-active' : ''}`}
              onClick={() => setSidebarTab('library')}
            >
              <BookOpen size={14} />
              <span>归档</span>
              {sessions.length > 0 && <em className="aside-count">{sessions.length}</em>}
            </button>
          </div>

          <div className="aside-body">
            {sidebarTab === 'profile' ? (
              <KnowledgeProfilePanel
                refreshSignal={okfRefresh}
                onNotify={flashNotice}
                onStartReview={handleStartMicroReview}
                onJumpToSession={(sid) => {
                  const found = sessions.find((s) => s.id === sid);
                  if (found) handleOpenSession(found);
                  else flashNotice('未在当前归档中找到对应课堂');
                }}
              />
            ) : sidebarTab === 'outline' ? (
              steps.length === 0 ? (
                <div className="aside-empty">
                  <p className="aside-empty-title">暂无板书步骤</p>
                  <p className="aside-empty-desc">
                    在左侧白板输入问题、粘贴一道题目截图，或从下方挑一个主题，AI 会分步板书并在关键节点出随堂小测。
                  </p>
                  <div className="aside-topic-list">
                    {TOPIC_LIBRARY.slice(0, 5).map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        className="topic-row"
                        onClick={() => askTutor(item.prompt, { fresh: true, displayTitle: item.title })}
                      >
                        <span className="topic-row-cat">{item.category}</span>
                        <span className="topic-row-title">{item.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="outline-list">
                  <div className="outline-head">
                    <span className="outline-session-name">{sessionTitle || '当前课堂'}</span>
                    {!readOnly && (
                      <div className="outline-head-btns">
                        {onGoFeynman && (
                          <button
                            type="button"
                            className="aside-new-btn is-accent"
                            onClick={() => onGoFeynman(sessionTitle || steps[0]?.title || '')}
                            title="切换费曼反转课堂，由你来给 AI 讲一遍验收掌握度"
                          >
                            <Award size={12} /> 费曼验收
                          </button>
                        )}
                        <button type="button" className="aside-new-btn" onClick={handleNewBoard}>
                          <Plus size={13} /> 新课
                        </button>
                      </div>
                    )}
                  </div>
                  {steps.map((st, idx) => {
                    const active = idx === cursor;
                    const done = idx < cursor || (idx === cursor && stepDone);
                    const editing = editingStepIdx === idx;
                    return (
                      <div key={idx} className={`outline-card${active ? ' is-active' : ''}${done ? ' is-done' : ''}`}>
                        {editing ? (
                          <div className="step-editor">
                            <input
                              type="text"
                              className="step-editor-title"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              placeholder="步骤短标题"
                            />
                            <textarea
                              className="step-editor-say"
                              rows={3}
                              value={editSay}
                              onChange={(e) => setEditSay(e.target.value)}
                              placeholder="微调本步配音讲稿…"
                            />
                            <div className="okf-raw-actions">
                              <button type="button" className="okf-raw-save" onClick={() => handleSaveStepEdit(idx)}>
                                <Check size={12} /> 保存并重播
                              </button>
                              <button type="button" onClick={() => setEditingStepIdx(null)}>
                                <X size={12} /> 取消
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="outline-card-top">
                              <button type="button" className="outline-jump-head" onClick={() => jumpToStep(idx)}>
                                <span className="outline-step-num">{String(idx + 1).padStart(2, '0')}</span>
                                {(() => {
                                  const sp = getSpeakerProfile(st.speaker);
                                  return sp ? (
                                    <span
                                      className="outline-speaker-pill"
                                      style={{ borderColor: INK_VAR[sp.color], color: INK_VAR[sp.color] }}
                                    >
                                      {sp.shortName}
                                    </span>
                                  ) : null;
                                })()}
                                <span className="outline-step-title">{st.title || `板书步骤 ${idx + 1}`}</span>
                              </button>
                              {st.quiz && <span className="outline-quiz-tag">小测</span>}
                              {!readOnly && (
                                <button
                                  type="button"
                                  className="outline-edit-btn"
                                  title="微调本步标题与配音台词"
                                  onClick={() => {
                                    setEditingStepIdx(idx);
                                    setEditTitle(st.title || '');
                                    setEditSay(st.say);
                                  }}
                                >
                                  <Pencil size={12} />
                                </button>
                              )}
                            </div>
                            <p className="outline-step-say" onClick={() => jumpToStep(idx)}>
                              {st.say}
                            </p>
                          </>
                        )}
                      </div>
                    );
                  })}
                  {streaming && (
                    <div className="outline-skeleton">
                      <span className="skeleton-line short" />
                      <span className="skeleton-line" />
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="library-pane">
                <div className="library-section">
                  <div className="library-section-head">
                    <span>
                      <Clock size={13} /> 历史课堂归档
                    </span>
                    {!readOnly && (
                      <button type="button" className="aside-new-btn" onClick={handleNewBoard}>
                        <Plus size={13} /> 新建
                      </button>
                    )}
                  </div>
                  {sessions.length === 0 ? (
                    <p className="library-empty">还没有保存的课堂，提问后会自动归档至服务端数据库。</p>
                  ) : (
                    <div className="session-list">
                      {sessions.map((s) => (
                        <div key={s.id} className={`session-item${s.id === activeSessionId ? ' is-active' : ''}`}>
                          <button type="button" className="session-item-main" onClick={() => handleOpenSession(s)}>
                            <span className="session-item-title">{s.title}</span>
                            <span className="session-item-meta">{s.stepCount} 步板书</span>
                          </button>
                          <button
                            type="button"
                            className="session-item-del"
                            onClick={() => {
                              const url = `${window.location.origin}/?share=${encodeURIComponent(s.id)}`;
                              navigator.clipboard?.writeText(url).catch(() => void 0);
                              flashNotice('已复制该课堂的分享链接');
                            }}
                            title="复制分享链接"
                            aria-label="复制分享链接"
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            type="button"
                            className="session-item-del"
                            onClick={() => handleDeleteSession(s.id)}
                            title="删除该课堂记录"
                            aria-label="删除"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="library-section">
                  <div className="library-section-head">
                    <span>
                      <Sparkles size={13} /> 精选学科主题
                    </span>
                  </div>
                  <div className="aside-topic-list">
                    {TOPIC_LIBRARY.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        className="topic-row"
                        onClick={() => askTutor(item.prompt, { fresh: true, displayTitle: item.title })}
                      >
                        <span className="topic-row-cat">{item.category}</span>
                        <span className="topic-row-title">{item.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      <CodeTraceModal
        open={codeTraceOpen}
        onClose={() => setCodeTraceOpen(false)}
        onCompiled={handleCodeTraceCompiled}
      />
    </div>
  );
}
