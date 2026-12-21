import { cn } from '@/lib/utils';

const BULBS = ['fill-gold-bright', 'fill-lava', 'fill-evergreen', 'fill-berry', 'fill-ice'];

/** A string of lights across the top of the stage; twinkles while the band plays. */
export function Garland({ playing, reduced }: { playing: boolean; reduced: boolean }) {
  const n = 22;
  return (
    <svg viewBox="0 0 1000 46" preserveAspectRatio="xMidYMin slice" className="block h-8 w-full sm:h-11" aria-hidden>
      <path d="M0 6 Q250 40 500 14 T1000 8" className="fill-none stroke-evergreen-dark" strokeWidth={2} />
      {Array.from({ length: n }, (_, i) => {
        const x = 20 + (i * 960) / (n - 1);
        // Points on the two quadratic curves of the wire (x is linear in t for these controls).
        const t = x < 500 ? x / 500 : (x - 500) / 500;
        const [p0, c, p1] = x < 500 ? [6, 40, 14] : [14, -12, 8];
        const y = (1 - t) ** 2 * p0 + 2 * (1 - t) * t * c + t ** 2 * p1;
        return (
          <g key={i}>
            <rect x={x - 2.5} y={y} width={5} height={5} rx={1} className="fill-navy/60" />
            <ellipse
              cx={x}
              cy={y + 12}
              rx={5}
              ry={8}
              className={cn(BULBS[i % BULBS.length], playing && !reduced && 'bulb')}
              style={{ animationDelay: `${(i % 5) * 0.35}s` }}
            />
          </g>
        );
      })}
    </svg>
  );
}
