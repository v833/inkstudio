import { memo, useCallback, useRef, useState, type PointerEvent } from 'react';
import { motion, useMotionValueEvent, useTransform, type MotionValue } from 'framer-motion';

const SPEEDS = [0.75, 1, 1.25, 1.5] as const;

function formatSec(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

export const ScrubBar = memo(function ScrubBar({
  clock,
  duration,
  onSeek,
  speed,
  onSpeedChange,
}: {
  clock: MotionValue<number>;
  duration: number;
  onSeek: (ms: number) => void;
  speed: number;
  onSpeedChange: (next: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [secLabel, setSecLabel] = useState('0:00');

  useMotionValueEvent(clock, 'change', (v) => {
    const next = formatSec(v);
    if (next !== secLabel) setSecLabel(next);
  });

  const scaleX = useTransform(clock, (v) => (duration > 0 ? Math.min(1, Math.max(0, v / duration)) : 0));

  const scrubFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el || duration <= 0) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      onSeek(ratio * duration);
    },
    [duration, onSeek],
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    scrubFromClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    scrubFromClientX(e.clientX);
  };

  const handlePointerUp = () => setDragging(false);

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    onSpeedChange(next);
  };

  return (
    <div className="scrub-row">
      <span className="scrub-time">{secLabel}</span>
      <div
        ref={trackRef}
        className={`scrub-track${dragging ? ' is-dragging' : ''}`}
        role="slider"
        aria-label="当前步骤播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration / 1000)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div className="scrub-rail" />
        <motion.div className="scrub-fill" style={{ scaleX }} />
      </div>
      <span className="scrub-time">{formatSec(duration)}</span>
      <button
        type="button"
        className="scrub-speed-btn"
        onClick={cycleSpeed}
        title="点击切换讲解倍速"
      >
        {speed}x
      </button>
    </div>
  );
});
