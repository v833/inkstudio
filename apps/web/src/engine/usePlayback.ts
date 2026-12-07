import { useCallback, useEffect, useRef, useState } from 'react';
import { useMotionValue, type MotionValue } from 'framer-motion';
import { getSpeakerProfile, type BoardStep } from '@whiteboard/shared';
import { groupStepClauses, scheduleStep, type StepSchedule } from './scheduler';
import type { SpeechPool, VoiceSegment } from './speech';

export interface PlaybackOptions {
  step: BoardStep | undefined;
  playKey: string;
  active: boolean;
  paused: boolean;
  muted: boolean;
  speed?: number;
  speech: SpeechPool | null;
  onFinished: () => void;
}

export interface PlaybackState {
  clock: MotionValue<number>;
  schedule: StepSchedule | null;
  soundBlocked: boolean;
  seek: (ms: number) => void;
}

function uniqueAudios(segs: Array<VoiceSegment | null>): HTMLAudioElement[] {
  return [...new Set(segs.flatMap((s) => (s ? [s.audio] : [])))];
}

/**
 * rAF + Audio PLL playback hook:
 * - Drives a Framer Motion MotionValue<number> (ms) for 60fps zero-re-render animation
 * - Supports variable playback speed (0.75x ~ 1.5x) & interactive timeline seeking
 * - Hard-syncs when audio drifts > 350ms, smoothly nudges 0.06x when <= 350ms
 */
export function usePlayback(options: PlaybackOptions): PlaybackState {
  const { step, playKey, active, paused, muted, speed = 1, speech, onFinished } = options;
  const clock = useMotionValue(0);
  const [schedState, setSchedState] = useState<{ key: string; schedule: StepSchedule } | null>(null);
  const [soundBlocked, setSoundBlocked] = useState(false);

  const segmentsRef = useRef<Array<VoiceSegment | null>>([]);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  const speedRef = useRef(speed);
  speedRef.current = speed;

  const sessionKey = `${playKey}:${active}:${muted}`;
  const schedule = schedState && schedState.key === sessionKey ? schedState.schedule : null;

  // Prepare voices & step schedule whenever step / mute / playKey changes
  useEffect(() => {
    segmentsRef.current = [];
    if (!step || !active) return;

    let cancelled = false;
    (async () => {
      const clauseTexts = groupStepClauses(step).map((c) => c.say);
      const timeoutFallback = new Promise<Array<VoiceSegment | null>>((resolve) =>
        window.setTimeout(() => resolve(clauseTexts.map(() => null)), 7000),
      );
      const speakerProfile = getSpeakerProfile(step.speaker);
      const voiceOpts = speakerProfile
        ? { voiceId: speakerProfile.voiceId, pan: speakerProfile.pan }
        : undefined;
      const segs =
        muted || !speech
          ? clauseTexts.map(() => null)
          : await Promise.race([speech.stepVoices(clauseTexts, voiceOpts), timeoutFallback]);

      if (cancelled) return;

      for (const audio of uniqueAudios(segs)) {
        audio.pause();
        audio.currentTime = 0;
        audio.playbackRate = speedRef.current;
      }

      segmentsRef.current = segs;
      clock.set(0);
      const durations = segs.map((s) => (s ? s.to - s.from : null));
      const words = segs.map((s) => s?.words ?? null);
      setSchedState({
        key: sessionKey,
        schedule: scheduleStep(step, durations, words),
      });
    })();

    return () => {
      cancelled = true;
      for (const audio of uniqueAudios(segmentsRef.current)) {
        audio.pause();
      }
    };
  }, [sessionKey, step, active, muted, speech, clock]);

  // Apply playbackRate live whenever speed changes
  useEffect(() => {
    for (const a of uniqueAudios(segmentsRef.current)) {
      a.playbackRate = speed;
    }
  }, [speed]);

  // Interactive scrub/seek
  const seek = useCallback(
    (ms: number) => {
      if (!schedule) return;
      const clamped = Math.min(schedule.end, Math.max(0, ms));
      clock.set(clamped);

      const segs = segmentsRef.current;
      const clauseIdx = schedule.clauses.findIndex(
        (c) => clamped >= c.start && clamped < c.start + c.voiceMs,
      );
      const activeSeg = clauseIdx >= 0 ? segs[clauseIdx] : null;
      for (const a of uniqueAudios(segs)) {
        if (a !== activeSeg?.audio && !a.paused) a.pause();
      }
      if (activeSeg) {
        const expectedSec = Math.max(0, (activeSeg.from + (clamped - schedule.clauses[clauseIdx].start)) / 1000);
        if (Number.isFinite(expectedSec)) {
          activeSeg.audio.currentTime = expectedSec;
        }
      }
    },
    [schedule, clock],
  );

  // Main rAF + PLL sync loop
  useEffect(() => {
    const segs = segmentsRef.current;
    const audios = uniqueAudios(segs);

    if (!schedule || paused || soundBlocked) {
      for (const a of audios) a.pause();
      return;
    }

    const failed = new Set<HTMLAudioElement>();
    const lastAudioTime = new Map<HTMLAudioElement, number>();
    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(64, now - lastNow) * speedRef.current;
      lastNow = now;
      let nextMs = clock.get() + dt;

      const clauseIdx = schedule.clauses.findIndex(
        (c) => nextMs >= c.start && nextMs < c.start + c.voiceMs,
      );
      const activeSeg =
        clauseIdx >= 0 && segs[clauseIdx] && !failed.has(segs[clauseIdx]!.audio) ? segs[clauseIdx] : null;

      for (const a of audios) {
        if (a !== activeSeg?.audio && !a.paused) a.pause();
      }

      if (activeSeg) {
        const { audio } = activeSeg;
        if (audio.playbackRate !== speedRef.current) {
          audio.playbackRate = speedRef.current;
        }
        const expectedAudioMs = activeSeg.from + (nextMs - schedule.clauses[clauseIdx].start);
        if (audio.paused) {
          if (Math.abs(audio.currentTime * 1000 - expectedAudioMs) > 350) {
            audio.currentTime = Math.max(0, expectedAudioMs / 1000);
          }
          lastAudioTime.set(audio, audio.currentTime);
          const readyPromise = speech?.ensureAudioReady();
          audio
            .play()
            .then(async () => {
              if (!speech || !speech.isAudioSuspended()) return;
              const running = await Promise.race([
                readyPromise ?? Promise.resolve(false),
                new Promise<boolean>((resolve) => window.setTimeout(() => resolve(!speech.isAudioSuspended()), 120)),
              ]);
              if (!running && speech.isAudioSuspended()) {
                audio.pause();
                setSoundBlocked(true);
              }
            })
            .catch((err: unknown) => {
              const name = (err as { name?: string })?.name;
              if (name === 'NotAllowedError') {
                setSoundBlocked(true);
              } else if (name !== 'AbortError') {
                failed.add(audio);
              }
            });
        } else if (audio.currentTime !== lastAudioTime.get(audio)) {
          lastAudioTime.set(audio, audio.currentTime);
          const diff = audio.currentTime * 1000 - expectedAudioMs;
          nextMs += Math.abs(diff) > 350 ? diff : 0.06 * diff;
        }
      }

      if (nextMs >= schedule.end) {
        clock.set(schedule.end);
        for (const a of audios) a.pause();
        onFinishedRef.current();
        return;
      }

      clock.set(Math.max(0, nextMs));
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      for (const a of audios) a.pause();
    };
  }, [schedule, paused, soundBlocked, clock]);

  // Recover automatically once user interacts if autoplay or AudioContext was blocked
  useEffect(() => {
    if (!soundBlocked) return;
    const unlock = () => {
      speech?.ensureAudioReady();
      setSoundBlocked(false);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [soundBlocked, speech]);

  return { clock, schedule, soundBlocked, seek };
}
