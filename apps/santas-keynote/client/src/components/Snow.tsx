import { useMemo } from 'react';

// Deterministic pseudo-random so the flake layout is pure/stable across renders.
function rand(seed: number): number {
  const x = Math.sin(seed * 99991.137) * 10000;
  return x - Math.floor(x);
}

/** Lightweight, GPU-friendly snowfall layer. Respects prefers-reduced-motion via CSS. */
export function Snow({ count = 36 }: { count?: number }) {
  const flakes = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const size = 2 + rand(i + 1) * 5;
        return {
          key: i,
          left: rand(i + 2) * 100,
          size,
          duration: 7 + rand(i + 3) * 10,
          delay: -rand(i + 4) * 15,
          opacity: 0.3 + rand(i + 5) * 0.6,
        };
      }),
    [count]
  );
  return (
    <div className="snow" aria-hidden>
      {flakes.map((f) => (
        <span
          key={f.key}
          style={{
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            opacity: f.opacity,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
          }}
        />
      ))}
    </div>
  );
}
