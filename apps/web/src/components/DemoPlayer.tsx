import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Download, Grid2x2, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { BoardStep, LessonPayload } from '@whiteboard/shared';
import { exportWhiteboardPng } from '../engine/exportBoard';
import { triggerCelebration } from '../engine/feedbackFx';
import { registerGlyphs } from '../engine/glyphs';
import { extractBeats, findActiveBeat, groupStepClauses } from '../engine/scheduler';
import { SpeechPool } from '../engine/speech';
import { usePlayback } from '../engine/usePlayback';
import { CaptionBar } from './CaptionBar';
import { MarkerTray } from './MarkerTray';
import { ScrubBar } from './ScrubBar';
import {
  Whiteboard,
  type BoardTexture,
  type UserDrawTool,
  type UserStroke,
  type WhiteboardHandle,
} from './Whiteboard';

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];
const TEXTURES: Array<{ id: BoardTexture; label: string }> = [
  { id: 'plain', label: '纯白板' },
  { id: 'dots', label: '点阵纸' },
  { id: 'grid', label: '方格纸' },
];

interface CursorPos {
  answer: 'A' | 'B' | null;
  cursor: number;
  stepDone: boolean;
  play: number;
}

const INITIAL_POS: CursorPos = { answer: null, cursor: 0, stepDone: false, play: 0 };

function assembleSteps(lesson: LessonPayload, answer: 'A' | 'B' | null): BoardStep[] {
  if (!answer) return lesson.intro;
  const reply = answer === lesson.correct ? lesson.replies.right : lesson.replies.wrong;
  return [...lesson.intro, reply, ...lesson.outro];
}

export function DemoPlayer({ onSwitchLive }: { onSwitchLive: () => void }) {
  const boardRef = useRef<WhiteboardHandle | null>(null);
  const [lesson, setLesson] = useState<LessonPayload | null>(null);
  const [glyphRev, setGlyphRev] = useState(0);
  const [pos, setPos] = useState<CursorPos>(INITIAL_POS);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [started, setStarted] = useState(false);
  const [texture, setTexture] = useState<BoardTexture>('plain');
  const [userTool, setUserTool] = useState<UserDrawTool>(null);
  const [userStrokes, setUserStrokes] = useState<UserStroke[]>([]);

  useEffect(() => {
    let active = true;
    fetch('/api/demo/lesson/zh')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<LessonPayload>;
      })
      .then((data) => {
        if (!active) return;
        registerGlyphs(data.glyphs);
        setGlyphRev((v) => v + 1);
        setLesson(data);
        setStarted(true);
      })
      .catch((err) => console.error('Failed loading demo lesson:', err));
    return () => {
      active = false;
    };
  }, []);

  const speech = useMemo(() => {
    if (!lesson) return null;
    return new SpeechPool(async (text, voiceId) => {
      const recorded = lesson.voices?.[text];
      if (recorded?.src) {
        return { url: `/static/demo/${recorded.src}`, words: recorded.words };
      }
      const res = await fetch('/api/whiteboard/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceId: voiceId || undefined, link: true }),
      });
      if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
      return res.json();
    });
  }, [lesson]);

  useEffect(() => () => speech?.dispose(), [speech]);

  const steps = useMemo(() => (lesson ? assembleSteps(lesson, pos.answer) : []), [lesson, pos.answer]);
  const isLastStep = pos.cursor === steps.length - 1;
  const phase: 'loading' | 'poster' | 'playing' | 'between' | 'check' | 'done' =
    !lesson || !speech
      ? 'loading'
      : !started
        ? 'poster'
        : pos.stepDone
          ? isLastStep
            ? pos.answer
              ? 'done'
              : 'check'
            : 'between'
          : 'playing';

  const onStepFinished = useCallback(() => {
    setPos((prev) => ({ ...prev, stepDone: true }));
  }, []);

  const playback = usePlayback({
    step: steps[pos.cursor],
    playKey: `${pos.play}:${glyphRev}`,
    active: phase === 'playing',
    paused,
    muted,
    speed,
    speech,
    onFinished: onStepFinished,
  });

  useEffect(() => {
    if (phase !== 'between' || paused) return;
    const timer = window.setTimeout(() => {
      setPos((prev) => ({ ...prev, cursor: prev.cursor + 1, stepDone: false, play: prev.play + 1 }));
    }, 420);
    return () => window.clearTimeout(timer);
  }, [phase, paused]);

  useEffect(() => {
    if (muted || !speech) return;
    for (const s of steps.slice(pos.cursor, pos.cursor + 3)) {
      speech.stepVoices(groupStepClauses(s).map((c) => c.say));
    }
  }, [muted, speech, steps, pos.cursor]);

  const beats = useMemo(() => (lesson ? extractBeats(assembleSteps(lesson, lesson.correct)) : []), [lesson]);
  const activeBeat = findActiveBeat(beats, pos.cursor);

  const quizOptions = useMemo(() => {
    if (!lesson) return [];
    const lastIntro = lesson.intro[lesson.intro.length - 1];
    return lastIntro.ops.flatMap((op) => {
      if (op.op !== 'text') return [];
      const m = /^([AB])\s+(.+)$/.exec(op.text);
      return m ? [{ choice: m[1] as 'A' | 'B', label: m[2] }] : [];
    });
  }, [lesson]);

  const handleAnswer = useCallback(
    (choice: 'A' | 'B') => {
      setPaused(false);
      if (lesson && choice === lesson.correct) {
        triggerCelebration('直觉满分！', '相对靠近时每秒撞进耳朵的波峰变多，音调照样升高', 'soft', muted);
      }
      setPos((prev) => ({ answer: choice, cursor: prev.cursor + 1, stepDone: false, play: prev.play + 1 }));
    },
    [lesson, muted],
  );

  const handleRestart = useCallback(() => {
    setPaused(false);
    setStarted(true);
    setUserStrokes([]);
    setPos((prev) => ({ ...INITIAL_POS, play: prev.play + 1 }));
  }, []);

  const handleToggleSound = useCallback(() => {
    setStarted(true);
    setPaused(false);
    if (muted) {
      setPos((prev) => (prev.stepDone ? prev : { ...prev, play: prev.play + 1 }));
    }
    setMuted((m) => !m);
  }, [muted]);

  const handleTogglePause = useCallback(() => {
    if (phase === 'poster') {
      setStarted(true);
    } else {
      setPaused((p) => !p);
    }
  }, [phase]);

  const jumpToBeat = useCallback((stepIndex: number) => {
    if (!lesson) return;
    setPaused(false);
    setStarted(true);
    if (stepIndex >= lesson.intro.length) {
      setPos((prev) => ({
        answer: prev.answer ?? lesson.correct,
        cursor: stepIndex,
        stepDone: false,
        play: prev.play + 1,
      }));
    } else {
      setPos((prev) => ({ answer: prev.answer, cursor: stepIndex, stepDone: false, play: prev.play + 1 }));
    }
  }, [lesson]);

  const isPlaying = phase === 'playing';
  const activeClauses = isPlaying ? (playback.schedule?.clauses ?? null) : null;
  const textureLabel = TEXTURES.find((t) => t.id === texture)?.label ?? '纯白板';

  return (
    <div className="demo-shell" role="region" aria-label="互动示范课：为什么救护车开过时声音会变低">
      <div className="stage-ribbon">
        <div className="stage-ribbon-left">
          <span className={`live-dot${isPlaying && !paused ? ' is-playing' : ''}`} />
          <span className="stage-status-text">示范课 · 为什么救护车开过时声音会变低？（支持点击底部笔槽直接批注）</span>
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
          <button
            type="button"
            className="ribbon-btn"
            onClick={() => exportWhiteboardPng(boardRef.current?.getSvgElement() ?? null, 'doppler-effect-lesson.png')}
          >
            <Download size={14} strokeWidth={1.8} />
            <span>存为图片</span>
          </button>
        </div>
      </div>

      <div className="lbd-board">
        <Whiteboard
          ref={boardRef}
          steps={steps}
          cursor={pos.cursor}
          stepDone={pos.stepDone}
          clock={playback.clock}
          schedule={isPlaying ? playback.schedule : null}
          thinking={phase === 'loading' || (isPlaying && !playback.schedule)}
          texture={texture}
          userTool={userTool}
          userStrokes={userStrokes}
          onUserStrokesChange={setUserStrokes}
        >
          <AnimatePresence>
            {phase === 'poster' && (
              <motion.button
                key="poster"
                type="button"
                className="lbd-poster"
                onClick={handleTogglePause}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <span className="lbd-poster-play">
                  <Play size={20} strokeWidth={1.8} />
                </span>
                点击开始示范课
              </motion.button>
            )}

            {playback.soundBlocked && (
              <button key="blocked" type="button" className="wb-sound-blocked" onClick={() => setPaused(false)}>
                <Volume2 size={16} />
                点击任意位置恢复语音播放
              </button>
            )}

            {paused && isPlaying && <div key="paused" className="wb-paused">已暂停 · 点击播放键继续</div>}

            {phase === 'done' && (
              <motion.div
                key="end"
                className="lbd-end"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.7, delay: 0.9, ease: EASE_OUT }}
              >
                <motion.div
                  className="lbd-end-card"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, delay: 1.0, ease: EASE_OUT }}
                >
                  <p className="lbd-end-title">一堂直观的白板课，胜过千字枯燥说明</p>
                  <p className="lbd-end-body">进入 AI 实时课堂，输入你想弄懂的任何知识点，随时打断、边画边问。</p>
                  <div className="lbd-end-actions">
                    <button type="button" className="lbd-end-cta" onClick={onSwitchLive}>
                      进入 AI 实时课堂 <ArrowRight size={16} />
                    </button>
                    <button type="button" className="lbd-end-replay" onClick={handleRestart}>
                      <RotateCcw size={14} strokeWidth={1.8} /> 重播一遍
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </Whiteboard>

        <MarkerTray
          clock={playback.clock}
          ops={isPlaying ? (playback.schedule?.ops ?? null) : null}
          userTool={userTool}
          userStrokeCount={userStrokes.length}
          onSelectTool={setUserTool}
          onClearAnnotations={() => setUserStrokes([])}
        />
      </div>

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
          <div className="lbd-beats" aria-hidden={!activeBeat}>
            <span className="lbd-beat-ticks">
              {beats.map((b) => (
                <button
                  key={b.index}
                  type="button"
                  className={`beat-tick-btn${activeBeat && b.n <= activeBeat.n ? ' is-on' : ''}${activeBeat?.n === b.n ? ' is-current' : ''}`}
                  onClick={() => jumpToBeat(b.index)}
                  title={`跳至：${b.title}`}
                  aria-label={`跳至：${b.title}`}
                />
              ))}
            </span>
            <AnimatePresence mode="wait" initial={false}>
              {phase === 'check' ? (
                <motion.span
                  key="check"
                  className="lbd-beat-title is-prompt"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.3, ease: EASE_OUT }}
                >
                  选一个你的直觉
                </motion.span>
              ) : (
                activeBeat && (
                  <motion.span
                    key={activeBeat.n}
                    className="lbd-beat-title"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -3 }}
                    transition={{ duration: 0.3, ease: EASE_OUT }}
                  >
                    {activeBeat.title}
                  </motion.span>
                )
              )}
            </AnimatePresence>
          </div>

          <div className="lbd-said">
            {activeClauses && <CaptionBar clock={playback.clock} clauses={activeClauses} />}
            <AnimatePresence>
              {phase === 'check' && (
                <motion.div
                  key="check"
                  className="lbd-check"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.4, ease: EASE_OUT }}
                >
                  <span className="lbd-check-options">
                    {quizOptions.map((opt) => (
                      <button
                        key={opt.choice}
                        type="button"
                        className="lbd-option"
                        onClick={() => handleAnswer(opt.choice)}
                      >
                        <span className="lbd-option-key">{opt.choice}</span>
                        {opt.label}
                      </button>
                    ))}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="lbd-controls">
            <button
              type="button"
              className="lbd-icon is-primary"
              onClick={handleTogglePause}
              disabled={phase !== 'playing' && phase !== 'between' && phase !== 'poster'}
              title={paused || phase === 'poster' ? '播放' : '暂停'}
            >
              {paused || phase === 'poster' ? <Play size={15} strokeWidth={2} /> : <Pause size={15} strokeWidth={2} />}
            </button>

            {muted && phase !== 'done' ? (
              <button type="button" className="lbd-sound-pill" onClick={handleToggleSound}>
                <span className="lbd-sound-wave" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                打开声音
              </button>
            ) : (
              <button
                type="button"
                className="lbd-icon"
                onClick={handleToggleSound}
                title={muted ? '打开声音' : '静音'}
              >
                {muted ? <VolumeX size={15} strokeWidth={1.8} /> : <Volume2 size={15} strokeWidth={1.8} />}
              </button>
            )}

            <button
              type="button"
              className="lbd-icon"
              onClick={handleRestart}
              disabled={phase === 'loading'}
              title="重播"
            >
              <RotateCcw size={15} strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
