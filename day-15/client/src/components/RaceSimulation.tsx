import { useEffect, useRef, useState } from 'react';
import { COLORS } from '../deck';

/**
 * A dramatic neck-and-neck delivery race. The outcome follows the audience's
 * live prediction majority (reindeer vs drones) so the simulation reflects the
 * room, then declares a photo-finish winner.
 */
export function RaceSimulation({
  predictedWinner,
  running,
  onFinish,
}: {
  predictedWinner: 'reindeer' | 'drones';
  running: boolean;
  onFinish?: (winner: 'reindeer' | 'drones') => void;
}) {
  const [reindeer, setReindeer] = useState(0);
  const [drone, setDrone] = useState(0);
  const [winner, setWinner] = useState<'reindeer' | 'drones' | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!running) {
      setReindeer(0);
      setDrone(0);
      setWinner(null);
      return;
    }
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = prefersReduced ? 300 : 5200;
    const start = performance.now();
    // The predicted winner ends slightly ahead; the other stays close for drama.
    const reindeerTarget = predictedWinner === 'reindeer' ? 100 : 93;
    const droneTarget = predictedWinner === 'drones' ? 100 : 93;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // Wobble so the lead changes hands mid-race.
      const wobble = Math.sin(t * Math.PI * 3) * (1 - t) * 10;
      setReindeer(Math.min(reindeerTarget, reindeerTarget * easeInOut(t) + wobble));
      setDrone(Math.min(droneTarget, droneTarget * easeInOut(t) - wobble));
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setReindeer(reindeerTarget);
        setDrone(droneTarget);
        setWinner(predictedWinner);
        onFinish?.(predictedWinner);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, predictedWinner]);

  return (
    <div className="space-y-5">
      <Lane
        emoji="🦌"
        label="Reindeer"
        progress={reindeer}
        color={COLORS.evergreen}
        isWinner={winner === 'reindeer'}
      />
      <Lane
        emoji="🚁"
        label="Drones"
        progress={drone}
        color={COLORS.blue}
        isWinner={winner === 'drones'}
      />
      {winner && (
        <div
          className="animate-pop-in rounded-xl px-4 py-3 text-center text-lg font-bold"
          style={{ background: 'rgba(255,255,255,0.08)', color: '#FFF8EB' }}
        >
          🏁 Photo finish — {winner === 'reindeer' ? 'the Reindeer' : 'the Drones'} take it!
        </div>
      )}
    </div>
  );
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function Lane({
  emoji,
  label,
  progress,
  color,
  isWinner,
}: {
  emoji: string;
  label: string;
  progress: number;
  color: string;
  isWinner: boolean;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm font-semibold text-white/80">
        <span>{label}</span>
        {isWinner && <span style={{ color }}>Winner 🏆</span>}
      </div>
      <div
        className="relative h-12 overflow-hidden rounded-full border"
        style={{ borderColor: 'rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.06)' }}
      >
        {/* finish line */}
        <div className="absolute right-2 top-0 h-full w-0.5 bg-white/30" />
        <div
          className="absolute top-1/2 -translate-y-1/2 text-2xl transition-none"
          style={{ left: `calc(${Math.min(progress, 100)}% - 20px)`, filter: `drop-shadow(0 0 8px ${color})` }}
        >
          {emoji}
        </div>
      </div>
    </div>
  );
}
