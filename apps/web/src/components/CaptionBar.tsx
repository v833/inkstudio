import { memo, useLayoutEffect, useRef, useState } from 'react';
import { animate, AnimatePresence, motion, useMotionValue, useMotionValueEvent, type MotionValue } from 'framer-motion';
import { getSpeakerProfile, type SpeakerId } from '@whiteboard/shared';
import { findHeardWordIndex, type CaptionWord } from '../engine/caption';
import { INK_VAR } from '../engine/rough';
import type { ScheduledClause } from '../engine/scheduler';

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];

function resolveActiveCaption(clauses: ScheduledClause[], t: number): { clause: number; word: number } {
  let activeIdx = 0;
  clauses.forEach((c, idx) => {
    if (t >= c.start) activeIdx = idx;
  });
  for (let i = activeIdx; i >= 0; i--) {
    const c = clauses[i];
    if (c.say) {
      return {
        clause: i,
        word: i === activeIdx ? findHeardWordIndex(c.words, t - c.start) : c.words.length - 1,
      };
    }
  }
  return { clause: activeIdx, word: -1 };
}

function CaptionLine({ words, heard }: { words: CaptionWord[]; heard: number }) {
  const containerRef = useRef<HTMLParagraphElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);
  const offsetX = useMotionValue(0);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;

    const overflow = track.scrollWidth - container.clientWidth;
    setOverflowing(overflow > 0);

    const activeEl = track.children[Math.max(0, heard)] as HTMLElement | undefined;
    const targetShift =
      overflow > 0 && activeEl
        ? Math.min(overflow, Math.max(0, activeEl.offsetLeft + activeEl.offsetWidth - 0.7 * container.clientWidth))
        : 0;

    const ctrl = animate(offsetX, -targetShift, { duration: 0.6, ease: EASE_OUT });
    return () => ctrl.stop();
  }, [heard, words, offsetX]);

  return (
    <motion.p
      ref={containerRef}
      className={overflowing ? 'wb-caption-text wb-caption-line is-overflowing' : 'wb-caption-text wb-caption-line'}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -3, transition: { duration: 0.15, ease: EASE_OUT } }}
      transition={{ duration: 0.3, ease: EASE_OUT }}
    >
      <motion.span ref={trackRef} className="wb-caption-track" style={{ x: offsetX }}>
        {words.map((w, idx) => (
          <span key={idx} className={idx <= heard ? 'wb-word is-heard' : 'wb-word'}>
            {w.text}
          </span>
        ))}
      </motion.span>
    </motion.p>
  );
}

export const CaptionBar = memo(function CaptionBar({
  clock,
  clauses,
  speaker,
  degraded = false,
}: {
  clock: MotionValue<number>;
  clauses: ScheduledClause[];
  speaker?: SpeakerId;
  degraded?: boolean;
}) {
  const [pos, setPos] = useState(() => resolveActiveCaption(clauses, clock.get()));

  useMotionValueEvent(clock, 'change', (t) => {
    const next = resolveActiveCaption(clauses, t);
    if (next.clause !== pos.clause || next.word !== pos.word) {
      setPos(next);
    }
  });

  const activeClause = clauses[pos.clause];
  const profile = getSpeakerProfile(speaker);

  return (
    <div className="wb-caption" aria-live="polite">
      {profile && (
        <span
          className={`wb-speaker-badge${degraded ? ' is-degraded' : ''}`}
          style={{ borderColor: INK_VAR[profile.color] }}
          title={
            degraded
              ? `${profile.name}（独立评审模型暂时不可用，本步已自动由主讲模型降级接力）`
              : `${profile.name}（${profile.role} · ${profile.channelTag}声道）`
          }
        >
          <i className="wb-speaker-dot" style={{ background: INK_VAR[profile.color] }} />
          <span>{profile.shortName}</span>
          <em className="wb-speaker-ch">{profile.channelTag}</em>
          {degraded && <em className="wb-speaker-degraded">降级</em>}
        </span>
      )}
      <AnimatePresence mode="wait" initial={false}>
        {activeClause?.say && <CaptionLine key={pos.clause} words={activeClause.words} heard={pos.word} />}
      </AnimatePresence>
    </div>
  );
});
