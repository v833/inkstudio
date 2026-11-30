/**
 * Subtle, zero-dependency Web Audio synthesizer for gentle studio positive-feedback chimes.
 * Uses warm sine/triangle harmonics at low volume so it feels tactile, never jarring.
 */
let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  if (!sharedCtx) sharedCtx = new AudioContext();
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => void 0);
  }
  return sharedCtx;
}

function playTone(freq: number, startOffset: number, duration: number, gainPeak = 0.06, type: OscillatorType = 'sine') {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** Gentle tactile pop when picking up a pen or toggling a tag */
export function playTapFeedback(): void {
  try {
    playTone(520, 0, 0.08, 0.032, 'triangle');
  } catch {
    // ignore audio policy issues
  }
}

/** Warm ascending fifth chime for quiz correct / "秒懂" feedback */
export function playSuccessChime(): void {
  try {
    playTone(523.25, 0, 0.26, 0.055, 'sine'); // C5
    playTone(783.99, 0.09, 0.36, 0.055, 'sine'); // G5
  } catch {
    // ignore
  }
}

/** Uplifting triad arpeggio for Feynman Mastery Certification or completing a full lesson */
export function playCelebrationFanfare(): void {
  try {
    playTone(523.25, 0, 0.28, 0.055, 'sine'); // C5
    playTone(659.25, 0.08, 0.3, 0.055, 'sine'); // E5
    playTone(783.99, 0.16, 0.38, 0.06, 'sine'); // G5
    playTone(1046.5, 0.26, 0.52, 0.05, 'triangle'); // C6
  } catch {
    // ignore
  }
}

/** Simple event bus so any stage component can trigger a mineral-ink confetti celebration */
type CelebratePayload = {
  id: number;
  title: string;
  subtitle?: string;
  intensity?: 'soft' | 'grand';
};

type Listener = (ev: CelebratePayload) => void;
const listeners = new Set<Listener>();
let seq = 1;

export function subscribeCelebration(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function triggerCelebration(title: string, subtitle?: string, intensity: 'soft' | 'grand' = 'soft', silent = false) {
  if (!silent) {
    if (intensity === 'grand') playCelebrationFanfare();
    else playSuccessChime();
  }
  const ev: CelebratePayload = { id: seq++, title, subtitle, intensity };
  for (const fn of listeners) fn(ev);
}
