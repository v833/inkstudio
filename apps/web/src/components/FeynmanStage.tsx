import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useMotionValue } from 'framer-motion';
import {
  Award,
  CheckCircle2,
  Grid2x2,
  HelpCircle,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import type { FeynmanEvalResponse } from '@whiteboard/shared';
import { triggerCelebration } from '../engine/feedbackFx';
import { useVoiceInput } from '../engine/useVoiceInput';
import { MarkerTray } from './MarkerTray';
import {
  Whiteboard,
  type BoardTexture,
  type UserDrawTool,
  type UserStroke,
  type WhiteboardHandle,
} from './Whiteboard';

const TEXTURES: Array<{ id: BoardTexture; label: string }> = [
  { id: 'dots', label: '点阵纸' },
  { id: 'grid', label: '方格纸' },
  { id: 'plain', label: '纯白板' },
];

const QUICK_TOPICS = ['多普勒效应', 'TCP 三次握手', '哈希表与哈希冲突', '勾股定理', '布隆过滤器'];

async function rasterizeSvgToJpeg(svgEl: SVGSVGElement | null): Promise<string | undefined> {
  if (!svgEl) return undefined;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '960');
  clone.setAttribute('height', '540');
  clone.querySelectorAll('[data-capture-skip]').forEach((n) => n.remove());

  const computed = getComputedStyle(document.documentElement);
  let xml = new XMLSerializer().serializeToString(clone);
  for (const v of ['--wb-ink-black', '--wb-ink-blue', '--wb-ink-red', '--wb-ink-green', '--wb-ink-orange']) {
    xml = xml.replaceAll(`var(${v})`, computed.getPropertyValue(v).trim() || '#1e2022');
  }

  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#faf8f2';
    ctx.fillRect(0, 0, 960, 540);
    ctx.drawImage(img, 0, 0, 960, 540);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface DialogueTurn {
  round: number;
  spoken: string;
  eval: FeynmanEvalResponse;
}

export function FeynmanStage({
  initialTopic,
}: {
  initialTopic?: string | null;
}) {
  const boardRef = useRef<WhiteboardHandle | null>(null);
  const idleClock = useMotionValue(0);

  const [topic, setTopic] = useState(initialTopic || '');
  const [spokenText, setSpokenText] = useState('');
  const [texture, setTexture] = useState<BoardTexture>('dots');
  const [userTool, setUserTool] = useState<UserDrawTool>('black');
  const [userStrokes, setUserStrokes] = useState<UserStroke[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [turns, setTurns] = useState<DialogueTurn[]>([]);

  useEffect(() => {
    if (initialTopic) setTopic(initialTopic);
  }, [initialTopic]);

  const voice = useVoiceInput({
    lang: 'zh-CN',
    onFinal: (text) => {
      setSpokenText((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    },
  });

  const handleSubmitTeach = useCallback(async () => {
    const cleanTopic = topic.trim();
    if (!cleanTopic) {
      setErrorMsg('请先填写你要给 AI 学生讲解的知识点主题');
      return;
    }
    if (!spokenText.trim() && userStrokes.length === 0) {
      setErrorMsg('请在白板上画一点草图，或用语音/文字讲出你的理解再提交验收');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const boardImageDataUrl =
        userStrokes.length > 0 ? await rasterizeSvgToJpeg(boardRef.current?.getSvgElement() ?? null) : undefined;

      const history = turns.flatMap((t) => [
        { role: 'user' as const, content: t.spoken },
        { role: 'assistant' as const, content: `${t.eval.praise} 追问：${t.eval.challengeQuestion}` },
      ]);

      const res = await fetch('/api/whiteboard/feynman-eval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: cleanTopic,
          spokenText: spokenText.trim(),
          boardImageDataUrl,
          history,
        }),
      });
      if (!res.ok) throw new Error(`验收服务错误 (${res.status})`);
      const data = (await res.json()) as FeynmanEvalResponse;
      setTurns((prev) => [...prev, { round: prev.length + 1, spoken: spokenText.trim() || '（纯图示讲解）', eval: data }]);
      setSpokenText('');
      if (data.passed) {
        triggerCelebration(
          '通过费曼黄金认证！',
          `「${cleanTopic}」得分 ${data.score} 分，已同步点亮 OKF 掌握库`,
          'grand',
        );
      }
    } catch (err) {
      setErrorMsg((err as Error).message || '提交失败，请重试');
    } finally {
      setSubmitting(false);
    }
  }, [topic, spokenText, userStrokes, turns]);

  const handleReset = () => {
    setUserStrokes([]);
    setSpokenText('');
    setTurns([]);
    setErrorMsg(null);
  };

  const latest = turns[turns.length - 1]?.eval ?? null;
  const textureLabel = TEXTURES.find((t) => t.id === texture)?.label ?? '点阵纸';

  return (
    <div className="studio-grid">
      <section className="studio-stage" aria-label="费曼反转课堂白板">
        <div className="stage-ribbon">
          <div className="stage-ribbon-left">
            <span className={`live-dot${latest?.passed ? ' is-playing' : ''}`} />
            <span className="stage-status-text">
              费曼反转课堂 · 现在由你当老师，在白板上边画边讲给 AI 学生听
            </span>
          </div>
          <div className="stage-ribbon-actions">
            <button
              type="button"
              className="ribbon-btn"
              onClick={() =>
                setTexture((t) => TEXTURES[(TEXTURES.findIndex((x) => x.id === t) + 1) % TEXTURES.length].id)
              }
            >
              <Grid2x2 size={14} strokeWidth={1.8} />
              <span>{textureLabel}</span>
            </button>
            <button type="button" className="ribbon-btn" onClick={handleReset}>
              <RotateCcw size={14} strokeWidth={1.8} />
              <span>重新开讲</span>
            </button>
          </div>
        </div>

        {/* Topic Input Bar */}
        <div className="feynman-topic-bar">
          <span className="feynman-topic-label">本次验收主题</span>
          <input
            type="text"
            className="feynman-topic-input"
            placeholder="输入你要讲透的概念，如：多普勒效应、TCP 三次握手…"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
          <div className="feynman-quick-topics">
            {QUICK_TOPICS.map((t) => (
              <button key={t} type="button" className="okf-tag" onClick={() => setTopic(t)}>
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Drawable Student->Teacher Whiteboard */}
        <div className="lbd-board">
          <Whiteboard
            ref={boardRef}
            steps={[]}
            cursor={0}
            stepDone={true}
            clock={idleClock}
            schedule={null}
            texture={texture}
            userTool={userTool}
            userStrokes={userStrokes}
            onUserStrokesChange={setUserStrokes}
          >
            {userStrokes.length === 0 && (
              <div className="feynman-canvas-watermark" aria-hidden="true">
                拿起下方任意色笔，像老师一样在这里画图讲解…
              </div>
            )}
          </Whiteboard>

          <MarkerTray
            clock={idleClock}
            ops={null}
            userTool={userTool}
            userStrokeCount={userStrokes.length}
            onSelectTool={setUserTool}
            onClearAnnotations={() => setUserStrokes([])}
          />
        </div>

        {/* Voice & Text Explanation Dock */}
        <div className="feynman-speak-dock">
          <textarea
            className="feynman-textarea"
            rows={2}
            placeholder={
              voice.listening
                ? '正在实时记录你的口述讲解…'
                : '一边在白板上画草图，一边点麦克风口述（或直接打字）把核心原理讲给 AI 学生听…'
            }
            value={voice.listening && voice.interim ? `${spokenText} ${voice.interim}`.trim() : spokenText}
            onChange={(e) => setSpokenText(e.target.value)}
          />
          <div className="feynman-speak-actions">
            {errorMsg && <span className="wb-error-text">{errorMsg}</span>}
            <div className="feynman-speak-btns">
              {voice.supported && (
                <button
                  type="button"
                  className={`feynman-mic-btn${voice.listening ? ' is-listening' : ''}`}
                  onClick={voice.toggle}
                >
                  {voice.listening ? <MicOff size={15} /> : <Mic size={15} />}
                  <span>{voice.listening ? '停止口述' : '语音讲解'}</span>
                </button>
              )}
              <button
                type="button"
                className="feynman-submit-btn"
                disabled={submitting}
                onClick={handleSubmitTeach}
              >
                <Send size={14} />
                <span>{submitting ? 'AI 学生正在听讲评分…' : turns.length > 0 ? '继续回应 AI 追问' : '讲完了，请 AI 验收'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Right Feynman Student Feedback Panel */}
      <aside className="studio-aside" aria-label="AI 学生验收点评">
        <div className="feynman-aside-head">
          <Sparkles size={15} />
          <span>AI 学生验收台</span>
        </div>

        <div className="aside-body">
          {!turns.length ? (
            <div className="aside-empty">
              <p className="aside-empty-title">以教促学：真正的掌握试金石</p>
              <p className="aside-empty-desc">
                1. 选定一个知识点，在左侧白板画出你的理解草图；
                <br />
                2. 用自己的大白话口述或写下推导过程；
                <br />
                3. AI 学生会同时看懂你的板书和口述，专挑逻辑漏洞追问；得分达到 <strong>80 分</strong> 即自动在你的 OKF 知识画像中点亮「已掌握」黄金认证！
              </p>
            </div>
          ) : (
            <div className="feynman-turns">
              {latest && (
                <div className={`feynman-score-card${latest.passed ? ' is-passed' : ''}`}>
                  <div className="feynman-score-num">
                    <strong>{latest.score}</strong>
                    <span>/ 100</span>
                  </div>
                  <div className="feynman-score-meta">
                    <div className="feynman-score-badge">
                      {latest.passed ? (
                        <>
                          <Award size={14} /> 通过费曼认证 · 已写入 OKF 掌握库
                        </>
                      ) : (
                        <>
                          <HelpCircle size={14} /> 还差临门一脚，回答下方追问即可通关
                        </>
                      )}
                    </div>
                  </div>
                  {latest.passed && (
                    <motion.span
                      className="vermilion-stamp"
                      initial={{ scale: 2.3, rotate: -22, opacity: 0 }}
                      animate={{ scale: 1, rotate: -8, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 360, damping: 20 }}
                      aria-label="已讲通印章"
                    >
                      已讲通
                    </motion.span>
                  )}
                </div>
              )}

              {turns
                .slice()
                .reverse()
                .map((t) => (
                  <div key={t.round} className="feynman-turn-card">
                    <div className="feynman-turn-head">
                      <span>第 {t.round} 轮验收</span>
                      <strong>{t.eval.score} 分</strong>
                    </div>
                    <p className="feynman-praise">
                      <CheckCircle2 size={13} /> {t.eval.praise}
                    </p>
                    <div className="feynman-challenge">
                      <strong>AI 学生追问：</strong>
                      {t.eval.challengeQuestion}
                    </div>
                    {t.eval.missingPoints.length > 0 && (
                      <ul className="feynman-missing">
                        {t.eval.missingPoints.map((pt, i) => (
                          <li key={i}>待补齐：{pt}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
