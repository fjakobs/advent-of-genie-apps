interface Flake {
  key: number;
  left: string;
  width: string;
  height: string;
  duration: string;
  delay: string;
  drift: string;
  opacity: number;
}

// Precomputed once at module load — decorative, so the randomness never needs to
// run during render (keeps render pure) or in an effect.
const ALL_FLAKES: Flake[] = Array.from({ length: 60 }, (_, i) => {
  const size = 2 + Math.random() * 4;
  return {
    key: i,
    left: `${Math.random() * 100}%`,
    width: `${size}px`,
    height: `${size}px`,
    duration: `${8 + Math.random() * 12}s`,
    delay: `${Math.random() * -20}s`,
    drift: `${(Math.random() - 0.5) * 120}px`,
    opacity: 0.3 + Math.random() * 0.6,
  };
});

/** Lightweight decorative snowfall. Hidden under prefers-reduced-motion (see index.css). */
export function Snowfall({ count = 40 }: { count?: number }) {
  const flakes = ALL_FLAKES.slice(0, count);

  return (
    <div className="snow-layer" aria-hidden="true">
      {flakes.map((f) => (
        <span
          key={f.key}
          className="snow-dot"
          style={{
            left: f.left,
            width: f.width,
            height: f.height,
            opacity: f.opacity,
            animationDuration: f.duration,
            animationDelay: f.delay,
            // custom property consumed by the keyframes
            ['--drift' as string]: f.drift,
          }}
        />
      ))}
    </div>
  );
}

const CONFETTI_COLORS = ['#FF3621', '#176B53', '#E8B85A', '#FF725F', '#9FD4E8', '#FFF8EB'];

/** Fire a short, non-blocking confetti burst for genuinely delightful moments. */
export function burstConfetti(): void {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const pieces = 90;
  for (let i = 0; i < pieces; i++) {
    const el = document.createElement('div');
    el.className = 'confetti-piece';
    el.style.left = `${Math.random() * 100}vw`;
    el.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    el.style.animationDelay = `${Math.random() * 0.25}s`;
    el.style.animationDuration = `${0.7 + Math.random() * 0.4}s`;
    el.style.transform = `rotate(${Math.random() * 360}deg)`;
    el.style.borderRadius = Math.random() > 0.5 ? '2px' : '999px';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }
}
