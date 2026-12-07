import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useMotionValueEvent, useSpring, type MotionValue } from 'framer-motion';
import { getSpeakerProfile, type DrawOp, type SpeakerId, type SpeakerProfile } from '@whiteboard/shared';
import { getOpBox, mergeBoxes, sampleOpPen } from '../engine/geometry';
import { INK_VAR } from '../engine/rough';
import type { ScheduledOp } from '../engine/scheduler';

const FADE_SPRING = { stiffness: 260, damping: 30 };
const POS_SPRING = { stiffness: 900, damping: 60 };
const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];

/**
 * InkStudio Architect Fineliner Stylus:
 * Tapered brushed-metal nib, pine-charcoal knurled grip, warm titanium barrel,
 * side clip, and dynamic ink-color indicator band + cap jewel.
 */
function StudioStylus({ color }: { color: MotionValue<string> | string }) {
  const isStatic = typeof color === 'string';
  return (
    <g>
      {/* Soft contact shadow on board surface */}
      <ellipse cx={6} cy={4} rx={11} ry={4.5} fill="rgba(28, 25, 20, 0.14)" />
      <g transform="rotate(26)">
        {/* Micro nib tip touching (0, 0) */}
        <path d="M 0 0 L 2.8 -9 L -2.8 -9 Z" fill="#1b1c1d" />
        {/* Brushed steel tapered cone */}
        <path d="M -2.8 -9 L -8.5 -30 L 8.5 -30 L 2.8 -9 Z" fill="#cfd3d1" stroke="#9ea4a1" strokeWidth={0.9} />
        {/* Pine-charcoal matte grip section */}
        <rect x={-9} y={-68} width={18} height={39} rx={2.5} fill="#253231" />
        {/* Subtle grip grooves */}
        <line x1={-6} y1={-40} x2={6} y2={-40} stroke="rgba(255,255,255,0.16)" strokeWidth={1.1} />
        <line x1={-6} y1={-46} x2={6} y2={-46} stroke="rgba(255,255,255,0.16)" strokeWidth={1.1} />
        <line x1={-6} y1={-52} x2={6} y2={-52} stroke="rgba(255,255,255,0.16)" strokeWidth={1.1} />
        {/* Dynamic ink color ring */}
        {isStatic ? (
          <rect x={-9.5} y={-76} width={19} height={9} rx={2} fill={color} />
        ) : (
          <motion.rect x={-9.5} y={-76} width={19} height={9} rx={2} style={{ fill: color }} />
        )}
        {/* Brushed warm-champagne barrel */}
        <rect x={-9} y={-158} width={18} height={83} rx={4} fill="#ebe7de" stroke="#cbc4b7" strokeWidth={1.2} />
        {/* Barrel specular highlight */}
        <line x1={-4} y1={-152} x2={-4} y2={-80} stroke="rgba(255,255,255,0.72)" strokeWidth={2.2} strokeLinecap="round" />
        {/* Metal pocket clip */}
        <path d="M 9 -148 L 13.5 -144 L 13.5 -102 L 10.5 -98 L 9 -100 Z" fill="#8f9491" />
        {/* Click top jewel matching active ink */}
        {isStatic ? (
          <path d="M -8 -158 L -7 -170 Q 0 -175 7 -170 L 8 -158 Z" fill={color} />
        ) : (
          <motion.path d="M -8 -158 L -7 -170 Q 0 -175 7 -170 L 8 -158 Z" style={{ fill: color }} />
        )}
      </g>
    </g>
  );
}

/**
 * InkStudio Sculpted Walnut Magnetic Eraser:
 * Curved walnut grip block, pine-teal accent inlay, thick microfiber pad, and soft drop shadow.
 */
function StudioEraser() {
  return (
    <g>
      <ellipse cx={2} cy={18} rx={68} ry={12} fill="rgba(28, 25, 20, 0.14)" />
      <g transform="rotate(-12)">
        {/* Microfiber wiping pad */}
        <rect x={-64} y={2} width={128} height={15} rx={6} fill="#dce3e1" stroke="#b6c2bf" strokeWidth={1.2} />
        {/* Pine-teal magnetic seam */}
        <rect x={-66} y={-4} width={132} height={8} rx={3} fill="#1f5e5b" />
        {/* Sculpted dark walnut handle */}
        <path
          d="M -66 -4 L -62 -28 Q -60 -36 -50 -36 L 50 -36 Q 60 -36 62 -28 L 66 -4 Z"
          fill="#3a3129"
          stroke="#26201a"
          strokeWidth={1.2}
        />
        {/* Subtle wood top sheen */}
        <path d="M -46 -30 Q 0 -33 46 -30" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth={2.2} strokeLinecap="round" />
        {/* Minimal embossed mark */}
        <circle cx={0} cy={-18} r={4.5} fill="#1f5e5b" stroke="rgba(255,255,255,0.28)" strokeWidth={1.2} />
      </g>
    </g>
  );
}

function SpeakerStylusTag({
  profile,
  standby = false,
}: {
  profile: SpeakerProfile;
  standby?: boolean;
}) {
  const accent = INK_VAR[profile.color];
  const label = standby ? `${profile.shortName} · 待命` : `${profile.shortName} · ${profile.channelTag}`;
  const width = Math.max(114, Math.round(label.length * 10.5 + 34));
  return (
    <g transform={standby ? `translate(${-Math.round(width / 2)}, -205)` : 'translate(34, -182)'}>
      <rect
        x={0}
        y={-18}
        width={width}
        height={32}
        rx={16}
        fill={standby ? 'rgba(250, 248, 243, 0.88)' : 'rgba(250, 248, 243, 0.96)'}
        stroke={accent}
        strokeWidth={standby ? 1.4 : 2}
      />
      <circle cx={15} cy={-2} r={5} fill={accent} />
      <text
        x={27}
        y={3}
        fontSize={14}
        fontWeight={700}
        fill="#2a2724"
        style={{ fontFamily: 'system-ui, -apple-system, sans-serif' }}
      >
        {label}
      </text>
    </g>
  );
}

export const PenAndEraser = memo(function PenAndEraser({
  clock,
  ops,
  onBoard,
  stepSpeaker,
  debateSpeakers = [],
}: {
  clock: MotionValue<number>;
  ops: ScheduledOp[];
  onBoard: DrawOp[];
  stepSpeaker?: SpeakerId;
  debateSpeakers?: SpeakerId[];
}) {
  const measurePathRef = useRef<SVGPathElement | null>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, POS_SPRING);
  const y = useSpring(rawY, POS_SPRING);

  const rawPenOpacity = useMotionValue(0);
  const rawEraserOpacity = useMotionValue(0);
  const penOpacity = useSpring(rawPenOpacity, FADE_SPRING);
  const eraserOpacity = useSpring(rawEraserOpacity, FADE_SPRING);
  const activeColor = useMotionValue(INK_VAR.black);
  const [activeSpeakerId, setActiveSpeakerId] = useState<SpeakerId | undefined>(stepSpeaker);
  const activeSpeakerRef = useRef<SpeakerId | undefined>(stepSpeaker);

  useEffect(() => {
    activeSpeakerRef.current = stepSpeaker;
    setActiveSpeakerId(stepSpeaker);
  }, [stepSpeaker]);

  const samplePath = useCallback((d: string, t: number) => {
    const el = measurePathRef.current;
    if (!el) return null;
    if (el.getAttribute('d') !== d) el.setAttribute('d', d);
    const total = el.getTotalLength();
    const pt = el.getPointAtLength(total * Math.min(1, Math.max(0, t)));
    return { x: pt.x, y: pt.y };
  }, []);

  useMotionValueEvent(clock, 'change', (t) => {
    const active = ops.find((item) => t >= item.start && t < item.start + item.duration);

    if (!active) {
      rawEraserOpacity.set(0);
      const prev = ops.reduce<ScheduledOp | null>(
        (best, item) =>
          item.start + item.duration <= t && item.op.op !== 'erase' && (!best || item.start > best.start) ? item : best,
        null,
      );
      const stillHovering = Boolean(prev && t - (prev.start + prev.duration) < 2800);
      if (stillHovering && prev && prev.op.op !== 'erase' && rawPenOpacity.get() === 0) {
        const endPt = sampleOpPen(prev.op, 1, samplePath);
        x.jump(endPt.x);
        y.jump(endPt.y);
      }
      rawPenOpacity.set(stillHovering ? 1 : 0);
      return;
    }

    const nextSpeaker = active.op.speaker ?? stepSpeaker;
    if (nextSpeaker !== activeSpeakerRef.current) {
      activeSpeakerRef.current = nextSpeaker;
      setActiveSpeakerId(nextSpeaker);
    }

    const progress = (t - active.start) / Math.max(1, active.duration);

    if (active.op.op === 'erase') {
      const eraseOp = active.op;
      const targets = eraseOp.all ? onBoard : onBoard.filter((item) => eraseOp.ids.includes(item.id));
      const box = mergeBoxes(targets.map(getOpBox));
      if (!box) return;
      const rows = Math.max(1, Math.round(box.h / 110));
      const row = Math.min(rows - 1, Math.floor(progress * rows));
      const rowProgress = (progress * rows) % 1;
      const ex = box.x + box.w * (row % 2 === 0 ? rowProgress : 1 - rowProgress);
      const ey = box.y + (box.h * (row + 0.5)) / rows;
      rawX.set(ex);
      rawY.set(ey);
      rawEraserOpacity.set(1);
      rawPenOpacity.set(0);
      return;
    }

    const pt = sampleOpPen(active.op, progress, samplePath);
    if (penOpacity.get() < 0.05) {
      x.jump(pt.x);
      y.jump(pt.y);
    }
    rawX.set(pt.x);
    rawY.set(pt.y);
    activeColor.set(INK_VAR[active.op.color]);
    rawPenOpacity.set(1);
    rawEraserOpacity.set(0);
  });

  const currentProfile = getSpeakerProfile(activeSpeakerId ?? stepSpeaker);
  const standbyProfiles = debateSpeakers
    .filter((id) => id !== (activeSpeakerId ?? stepSpeaker))
    .map((id) => getSpeakerProfile(id))
    .filter((p): p is SpeakerProfile => Boolean(p));

  return (
    <g pointerEvents="none" data-capture-skip="">
      <path ref={measurePathRef} d="M0 0" fill="none" stroke="none" />

      {/* Standby co-teacher styluses docked at board edges during multi-agent debate */}
      {standbyProfiles.map((profile) => (
        <motion.g
          key={`standby_${profile.id}`}
          initial={{ opacity: 0, x: profile.dock.x, y: profile.dock.y }}
          animate={{
            opacity: 0.58,
            x: profile.dock.x,
            y: [profile.dock.y, profile.dock.y - 7, profile.dock.y],
          }}
          transition={{
            opacity: { duration: 0.35 },
            y: { duration: 2.8, repeat: Infinity, ease: 'easeInOut' },
          }}
        >
          <StudioStylus color={INK_VAR[profile.color]} />
          <SpeakerStylusTag profile={profile} standby />
        </motion.g>
      ))}

      <motion.g style={{ x, y, opacity: penOpacity }}>
        <StudioStylus color={activeColor} />
        {currentProfile && <SpeakerStylusTag profile={currentProfile} />}
      </motion.g>

      <motion.g style={{ x, y, opacity: eraserOpacity }}>
        <StudioEraser />
      </motion.g>
    </g>
  );
});

/**
 * InkStudio Thinking Indicator:
 * Concentric pine-teal ink ripple with gently hovering Studio Stylus.
 */
export const ThinkingIndicator = memo(function ThinkingIndicator({ x, y }: { x: number; y: number }) {
  return (
    <motion.g
      pointerEvents="none"
      data-capture-skip=""
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.45, ease: EASE_OUT }}
    >
      {/* Concentric ink-drop ripples */}
      {[0, 1].map((idx) => (
        <motion.circle
          key={idx}
          cx={x}
          cy={y}
          r={10}
          fill="none"
          stroke="#1f5e5b"
          strokeWidth={2.2}
          initial={{ scale: 0.4, opacity: 0.7 }}
          animate={{ scale: [0.4, 2.5], opacity: [0.65, 0] }}
          transition={{ duration: 1.8, repeat: Infinity, delay: idx * 0.9, ease: 'easeOut' }}
          style={{ transformOrigin: `${x}px ${y}px` }}
        />
      ))}
      <circle cx={x} cy={y} r={4.5} fill="#1f5e5b" opacity={0.85} />

      {/* Stylus hovering lightly above the ink ripple */}
      <motion.g
        initial={{ x: x + 6, y: y - 8 }}
        animate={{ x: [x + 4, x + 14, x + 4], y: [y - 6, y - 16, y - 6] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
      >
        <StudioStylus color="#1f5e5b" />
      </motion.g>
    </motion.g>
  );
});
