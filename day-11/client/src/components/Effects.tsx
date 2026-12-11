import { useMemo } from 'react';

interface Flake {
  id: number;
  left: number;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
  drift: string;
}

interface ConfettiBit {
  id: number;
  left: number;
  color: string;
  duration: number;
  delay: number;
  rotate: number;
  scale: number;
  round: boolean;
}

const CONFETTI_COLORS = ['#FF3621', '#E8B85A', '#176B53', '#FFF8EB', '#A63C50', '#FFCC73'];

// Randomness lives in module-scope factories (not in render) so the component
// bodies stay pure — just memoized by count.
function makeFlakes(count: number): Flake[] {
  return Array.from({ length: count }, (_, i) => {
    const size = 2 + Math.random() * 4;
    return {
      id: i,
      left: Math.random() * 100,
      size,
      duration: 9 + Math.random() * 12,
      delay: -Math.random() * 20,
      opacity: 0.25 + Math.random() * 0.5,
      drift: `${(Math.random() - 0.5) * 80}px`,
    };
  });
}

function makeConfetti(count: number): ConfettiBit[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    left: Math.random() * 100,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    duration: 2.4 + Math.random() * 2.2,
    delay: Math.random() * 1.2,
    rotate: Math.random() * 360,
    scale: 0.7 + Math.random() * 0.8,
    round: i % 3 === 0,
  }));
}

/** Gentle ambient snowfall for the stage background (decorative, aria-hidden). */
export function Snowfall({ count = 36 }: { count?: number }) {
  const flakes = useMemo(() => makeFlakes(count), [count]);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: 0 }}>
      {flakes.map((f) => (
        <span
          key={f.id}
          className="snowflake"
          style={{
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
            ['--snow-opacity' as string]: f.opacity,
            ['--snow-drift' as string]: f.drift,
          }}
        />
      ))}
    </div>
  );
}

/** One-shot celebratory confetti burst. */
export function Confetti({ count = 120 }: { count?: number }) {
  const bits = useMemo(() => makeConfetti(count), [count]);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden" style={{ zIndex: 60 }}>
      {bits.map((b) => (
        <span
          key={b.id}
          className="confetti"
          style={{
            left: `${b.left}%`,
            background: b.color,
            animationDuration: `${b.duration}s`,
            animationDelay: `${b.delay}s`,
            transform: `rotate(${b.rotate}deg) scale(${b.scale})`,
            borderRadius: b.round ? '50%' : '2px',
          }}
        />
      ))}
    </div>
  );
}
