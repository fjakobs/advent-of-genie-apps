/** Illustrated, animated instruments. Each reacts only to the notes it is actually playing. */
import { cn } from '@/lib/utils';

interface Art {
  midis: number[];
  hit: boolean;
}

const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
const fold = (m: number, lo: number, hi: number) => {
  let x = m;
  while (x < lo) x += 12;
  while (x > hi) x -= 12;
  return x;
};

export function PianoArt({ midis }: Art) {
  const lo = 48;
  const hi = 71;
  const on = new Set(midis.map((m) => fold(m, lo, hi)));
  const whites: number[] = [];
  const blacks: { m: number; x: number }[] = [];
  for (let m = lo; m <= hi; m++) {
    const pc = m % 12;
    if (WHITE_PCS.includes(pc)) whites.push(m);
    else blacks.push({ m, x: whites.length * 10 - 3 });
  }
  return (
    <svg viewBox="0 0 160 100" className="h-full w-full" aria-hidden>
      <ellipse cx="80" cy="94" rx="70" ry="5" className="fill-navy/10" />
      <path d="M6 30 Q80 2 154 30 L154 44 L6 44 Z" className="fill-berry" />
      <rect x="6" y="40" width="148" height="8" rx="2" className="fill-navy" />
      <rect x="10" y="84" width="6" height="10" className="fill-navy" />
      <rect x="144" y="84" width="6" height="10" className="fill-navy" />
      <g transform="translate(10 48)">
        {whites.map((m, i) => (
          <rect
            key={m}
            x={i * 10}
            y={0}
            width={9.4}
            height={36}
            rx={1.5}
            className={cn(
              'stroke-navy/30 transition-[fill,transform] duration-[60ms]',
              on.has(m) ? 'translate-y-[2px] fill-gold' : 'fill-snow'
            )}
            strokeWidth={0.6}
          />
        ))}
        {blacks.map((b) => (
          <rect
            key={b.m}
            x={b.x}
            y={0}
            width={6}
            height={22}
            rx={1}
            className={cn(
              'transition-[fill,transform] duration-[60ms]',
              on.has(b.m) ? 'translate-y-[2px] fill-lava' : 'fill-navy'
            )}
          />
        ))}
      </g>
    </svg>
  );
}

export function BassArt({ midis }: Art) {
  const strings = new Set<number>(midis.map((m) => (m >= 43 ? 3 : m >= 38 ? 2 : m >= 33 ? 1 : 0)));
  return (
    <svg viewBox="0 0 160 100" className="h-full w-full" aria-hidden>
      <ellipse cx="80" cy="94" rx="40" ry="5" className="fill-navy/10" />
      <rect x="74" y="2" width="12" height="42" rx="3" className="fill-navy" />
      <path
        d="M80 30 C52 30 46 50 56 60 C42 68 44 92 80 92 C116 92 118 68 104 60 C114 50 108 30 80 30 Z"
        className="fill-gold-dark"
      />
      <path
        d="M80 36 C60 36 56 52 64 60 C52 68 54 86 80 86 C106 86 108 68 96 60 C104 52 100 36 80 36 Z"
        className="fill-gold"
        opacity={0.55}
      />
      <path
        d="M69 52 q3 6 0 12 M91 52 q-3 6 0 12"
        className="fill-none stroke-navy"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <rect x="70" y="80" width="20" height="3" rx="1" className="fill-navy" />
      {[0, 1, 2, 3].map((s) => (
        <line
          key={s}
          x1={75 + s * 3.3}
          y1={4}
          x2={73 + s * 4.6}
          y2={81}
          strokeWidth={s < 2 ? 1.3 : 1}
          className={cn(strings.has(s) ? 'string-on stroke-lava' : 'stroke-snow/90')}
        />
      ))}
    </svg>
  );
}

export function BellsArt({ midis }: Art) {
  const bars = new Set(midis.map((m) => [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][m % 12] ?? 0));
  const lit = midis.length > 0;
  return (
    <svg viewBox="0 0 160 100" className="h-full w-full" aria-hidden>
      <ellipse cx="80" cy="94" rx="64" ry="5" className="fill-navy/10" />
      <path d="M16 70 L144 56 L144 64 L16 82 Z" className="fill-evergreen-dark" />
      {[0, 1, 2, 3, 4, 5, 6].map((b) => {
        const x = 22 + b * 17;
        const h = 46 - b * 4;
        return (
          <rect
            key={b}
            x={x}
            y={68 - b * 2 - h}
            width={13}
            height={h}
            rx={2.5}
            className={cn(
              'transition-[fill] duration-[80ms]',
              bars.has(b) ? 'fill-gold-bright' : b % 2 ? 'fill-ice' : 'fill-snow'
            )}
            stroke="currentColor"
            strokeOpacity={0.25}
          />
        );
      })}
      <g
        className={cn(
          'origin-[130px_20px] transition-transform duration-[90ms] motion-safe-transform',
          lit ? 'rotate-[18deg]' : 'rotate-0'
        )}
      >
        <line x1="130" y1="20" x2="104" y2="8" className="stroke-navy" strokeWidth={2.5} strokeLinecap="round" />
        <circle cx="102" cy="7" r="4.5" className="fill-lava" />
      </g>
    </svg>
  );
}

export function DrumArt({ hit }: Art) {
  return (
    <svg viewBox="0 0 160 100" className="h-full w-full" aria-hidden>
      <ellipse cx="80" cy="94" rx="50" ry="5" className="fill-navy/10" />
      <path d="M36 44 L36 76 Q80 96 124 76 L124 44 Z" className="fill-berry" />
      <path d="M36 52 L58 82 L80 52 L102 86 L124 52" className="fill-none stroke-gold" strokeWidth={2} />
      <g
        className={cn(
          'origin-[80px_44px] transition-transform duration-[70ms] motion-safe-transform',
          hit ? 'scale-y-[0.82]' : 'scale-100'
        )}
      >
        <ellipse
          cx="80"
          cy="44"
          rx="44"
          ry="13"
          className={cn('transition-[fill] duration-[70ms]', hit ? 'fill-gold-soft' : 'fill-ivory')}
        />
        <ellipse cx="80" cy="44" rx="44" ry="13" className="fill-none stroke-navy" strokeWidth={2.5} />
      </g>
      <g
        className={cn(
          'origin-[126px_6px] transition-transform duration-[70ms] motion-safe-transform',
          hit ? 'rotate-[14deg]' : 'rotate-[-6deg]'
        )}
      >
        <line x1="126" y1="6" x2="96" y2="36" className="stroke-navy" strokeWidth={3} strokeLinecap="round" />
        <circle cx="95" cy="37" r="4" className="fill-navy" />
      </g>
    </svg>
  );
}

export function GuideArt({ midis }: Art) {
  const on = midis.length > 0;
  return (
    <svg viewBox="0 0 160 100" className="h-full w-full" aria-hidden>
      <ellipse cx="80" cy="94" rx="58" ry="5" className="fill-navy/10" />
      <g transform="rotate(-14 80 60)">
        <rect x="18" y="54" width="124" height="12" rx="6" className="fill-gold" />
        <rect x="18" y="54" width="124" height="4" rx="2" className="fill-gold-bright" />
        <rect x="36" y="52" width="8" height="16" rx="2" className="fill-gold-dark" />
        {[0, 1, 2, 3, 4, 5].map((h) => (
          <circle
            key={h}
            cx={62 + h * 12}
            cy={60}
            r={2.6}
            className={on && h <= (midis[0] ?? 0) % 6 ? 'fill-lava' : 'fill-navy'}
          />
        ))}
      </g>
      <g
        className={cn(
          'transition-[opacity,transform] duration-[180ms] motion-safe-transform',
          on ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
        )}
      >
        <path d="M118 30 v-18 l12 -3 v18" className="fill-none stroke-cta" strokeWidth={2.4} strokeLinejoin="round" />
        <ellipse cx="115" cy="31" rx="4.5" ry="3.4" className="fill-cta" />
        <ellipse cx="127" cy="28" rx="4.5" ry="3.4" className="fill-cta" />
      </g>
    </svg>
  );
}
