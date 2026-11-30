import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Award, Sparkles } from 'lucide-react';
import { subscribeCelebration } from '../engine/feedbackFx';

interface ActiveBurst {
  id: number;
  title: string;
  subtitle?: string;
  intensity: 'soft' | 'grand';
}

const MINERAL_COLORS = ['#1f5e5b', '#c97a28', '#c0483e', '#2f7a53', '#d9a441', '#498c87'];

function ParticleBurst({ burstId, count }: { burstId: number; count: number }) {
  const particles = useMemo(() => {
    // Deterministic spread per burstId
    return Array.from({ length: count }, (_, i) => {
      const seed = (burstId * 97 + i * 31) % 360;
      const angle = (-155 + (i / Math.max(1, count - 1)) * 130 + ((seed % 19) - 9)) * (Math.PI / 180);
      const dist = 110 + (seed % 150);
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 30;
      const rot = ((seed % 120) - 60) * 3;
      const shape = i % 3 === 0 ? 'dot' : i % 3 === 1 ? 'diamond' : 'bar';
      return {
        id: i,
        dx,
        dy,
        fallY: dy + 170 + (seed % 80),
        rot,
        color: MINERAL_COLORS[i % MINERAL_COLORS.length],
        shape,
        delay: (i % 6) * 0.02,
      };
    });
  }, [burstId, count]);

  return (
    <div className="fx-burst-origin" aria-hidden="true">
      {particles.map((p) => (
        <motion.span
          key={p.id}
          className={`fx-particle is-${p.shape}`}
          style={{ background: p.color }}
          initial={{ x: 0, y: 0, scale: 0.3, opacity: 1, rotate: 0 }}
          animate={{
            x: [0, p.dx * 0.72, p.dx],
            y: [0, p.dy, p.fallY],
            scale: [0.3, 1.15, 0.7],
            opacity: [1, 1, 0],
            rotate: [0, p.rot * 0.6, p.rot],
          }}
          transition={{ duration: 1.35, delay: p.delay, ease: [0.16, 1, 0.3, 1] }}
        />
      ))}
    </div>
  );
}

/**
 * Global tasteful celebration overlay:
 * renders mineral-ink particle bursts and a warm floating achievement card.
 */
export function CelebrationLayer() {
  const [active, setActive] = useState<ActiveBurst | null>(null);

  useEffect(() => {
    let timer = 0;
    const unsub = subscribeCelebration((ev) => {
      window.clearTimeout(timer);
      setActive({
        id: ev.id,
        title: ev.title,
        subtitle: ev.subtitle,
        intensity: ev.intensity ?? 'soft',
      });
      timer = window.setTimeout(() => setActive(null), ev.intensity === 'grand' ? 3600 : 2800);
    });
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, []);

  return (
    <div className="fx-layer" aria-live="polite">
      <AnimatePresence>
        {active && (
          <div key={active.id} className="fx-stage">
            <ParticleBurst burstId={active.id} count={active.intensity === 'grand' ? 32 : 18} />
            <motion.div
              className={`fx-toast${active.intensity === 'grand' ? ' is-grand' : ''}`}
              initial={{ opacity: 0, y: -18, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            >
              <span className="fx-toast-icon">
                {active.intensity === 'grand' ? <Award size={18} /> : <Sparkles size={16} />}
              </span>
              <div className="fx-toast-body">
                <strong>{active.title}</strong>
                {active.subtitle && <span>{active.subtitle}</span>}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
