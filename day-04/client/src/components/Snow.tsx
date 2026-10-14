// Lightweight decorative snow. Pointer-events none; disabled by reduced motion.
// Flake positions are precomputed once at module load so render stays pure.
interface Flake {
  left: number;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
}

const FLAKES: Flake[] = Array.from({ length: 60 }, () => ({
  left: Math.random() * 100,
  size: 2 + Math.random() * 4,
  duration: 8 + Math.random() * 12,
  delay: -Math.random() * 20,
  opacity: 0.3 + Math.random() * 0.5,
}));

export function Snow({ count = 36 }: { count?: number }) {
  return (
    <div className="snow-layer pointer-events-none fixed inset-0 z-[1] overflow-hidden" aria-hidden>
      {FLAKES.slice(0, count).map((f, i) => (
        <span
          key={i}
          style={{
            position: 'absolute',
            top: '-5%',
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            borderRadius: '50%',
            background: '#ffffff',
            opacity: f.opacity,
            animation: `snowfall ${f.duration}s linear ${f.delay}s infinite`,
          }}
        />
      ))}
    </div>
  );
}
