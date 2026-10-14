import { useState } from 'react';
import { SUSPECT_THEMES } from '../lib/game';

/**
 * Suspect portrait. Prefers the pre-generated AI artwork in /art and falls back
 * to a hand-built SVG if the image is missing. Rendered as a soft rounded
 * square so the full illustration (antlers, hats, lanterns) stays visible.
 */
export function Portrait({ id, size = 96 }: { id: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const radius = Math.round(size * 0.22);

  if (failed) {
    return <FallbackPortrait id={id} size={size} />;
  }

  return (
    <div
      style={{ width: size, height: size, borderRadius: radius }}
      className="overflow-hidden border border-white/15 bg-[#0e2a2f] shadow-[0_4px_14px_rgba(0,0,0,0.35)]"
    >
      <img
        src={`/art/suspect-${id}.jpg`}
        alt={`Portrait of ${id}`}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
}

function FallbackPortrait({ id, size }: { id: string; size: number }) {
  const theme = SUSPECT_THEMES[id];
  const bg = theme?.bg ?? '#15323a';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={`Portrait of ${id}`}
      style={{ display: 'block' }}
    >
      <defs>
        <clipPath id={`clip-${id}`}>
          <circle cx="60" cy="60" r="58" />
        </clipPath>
        <radialGradient id={`bg-${id}`} cx="50%" cy="35%" r="75%">
          <stop offset="0%" stopColor={lighten(bg)} />
          <stop offset="100%" stopColor={bg} />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="59" fill={`url(#bg-${id})`} stroke="rgba(255,255,255,0.18)" strokeWidth="2" />
      <g clipPath={`url(#clip-${id})`}>{FACES[id] ?? FACES.jingles}</g>
    </svg>
  );
}

function lighten(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) + 40);
  const g = Math.min(255, ((n >> 8) & 255) + 40);
  const b = Math.min(255, (n & 255) + 40);
  return `rgb(${r},${g},${b})`;
}

const FACES: Record<string, React.ReactNode> = {
  // Jingles — the head elf
  jingles: (
    <g>
      <ellipse cx="60" cy="112" rx="34" ry="20" fill="#2fae7a" />
      {/* ears */}
      <path d="M28 64 Q18 58 24 76 Q30 74 34 70 Z" fill="#f6cda2" />
      <path d="M92 64 Q102 58 96 76 Q90 74 86 70 Z" fill="#f6cda2" />
      {/* face */}
      <circle cx="60" cy="66" r="27" fill="#fbd9b4" />
      {/* cheeks */}
      <circle cx="46" cy="72" r="6" fill="#ff9a86" opacity="0.6" />
      <circle cx="74" cy="72" r="6" fill="#ff9a86" opacity="0.6" />
      {/* eyes */}
      <circle cx="51" cy="62" r="4" fill="#20323a" />
      <circle cx="69" cy="62" r="4" fill="#20323a" />
      <circle cx="52.3" cy="60.8" r="1.3" fill="#fff" />
      <circle cx="70.3" cy="60.8" r="1.3" fill="#fff" />
      {/* grin */}
      <path d="M50 74 Q60 84 70 74" stroke="#9a4a2f" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      {/* hat */}
      <path d="M33 48 Q60 10 95 40 Q78 44 60 44 Q46 44 33 48 Z" fill="#176b53" />
      <path d="M95 40 Q104 36 101 29 Q96 33 92 36 Z" fill="#176b53" />
      <circle cx="101" cy="28" r="5" fill="#fff" />
      <rect x="31" y="44" width="58" height="9" rx="4.5" fill="#fff" />
    </g>
  ),
  // Mrs. Claus — the master baker
  mrs_claus: (
    <g>
      <ellipse cx="60" cy="114" rx="36" ry="22" fill="#b3261e" />
      <rect x="36" y="96" width="48" height="22" fill="#fff" opacity="0.9" />
      {/* hair bun */}
      <circle cx="60" cy="38" r="22" fill="#e7e4df" />
      <circle cx="60" cy="30" r="10" fill="#e7e4df" />
      {/* face */}
      <circle cx="60" cy="64" r="26" fill="#fbd9b4" />
      <path d="M34 60 Q34 40 60 40 Q86 40 86 60 L86 50 Q60 44 34 50 Z" fill="#e7e4df" />
      {/* cheeks */}
      <circle cx="47" cy="70" r="6.5" fill="#ff8e86" opacity="0.6" />
      <circle cx="73" cy="70" r="6.5" fill="#ff8e86" opacity="0.6" />
      {/* glasses */}
      <circle cx="51" cy="62" r="8" fill="none" stroke="#8a6a3a" strokeWidth="2" />
      <circle cx="69" cy="62" r="8" fill="none" stroke="#8a6a3a" strokeWidth="2" />
      <line x1="59" y1="62" x2="61" y2="62" stroke="#8a6a3a" strokeWidth="2" />
      {/* eyes */}
      <circle cx="51" cy="62" r="3" fill="#20323a" />
      <circle cx="69" cy="62" r="3" fill="#20323a" />
      {/* smile */}
      <path d="M51 76 Q60 83 69 76" stroke="#9a4a2f" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    </g>
  ),
  // Comet — the vain reindeer
  comet: (
    <g>
      {/* antlers */}
      <path
        d="M44 30 Q40 10 32 14 M44 30 Q34 22 26 26 M44 30 Q42 18 48 12"
        stroke="#8a5a2a"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M76 30 Q80 10 88 14 M76 30 Q86 22 94 26 M76 30 Q78 18 72 12"
        stroke="#8a5a2a"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      />
      {/* ears */}
      <ellipse cx="38" cy="46" rx="9" ry="14" fill="#9c6b3f" transform="rotate(-20 38 46)" />
      <ellipse cx="82" cy="46" rx="9" ry="14" fill="#9c6b3f" transform="rotate(20 82 46)" />
      {/* head */}
      <ellipse cx="60" cy="64" rx="28" ry="30" fill="#a9774a" />
      {/* muzzle */}
      <ellipse cx="60" cy="82" rx="18" ry="15" fill="#d8b48a" />
      {/* eyes */}
      <circle cx="50" cy="58" r="5" fill="#fff" />
      <circle cx="70" cy="58" r="5" fill="#fff" />
      <circle cx="51" cy="59" r="2.6" fill="#20323a" />
      <circle cx="71" cy="59" r="2.6" fill="#20323a" />
      {/* long lashes (vain) */}
      <path d="M45 54 l-3 -2 M50 52 l0 -3 M55 54 l3 -2" stroke="#20323a" strokeWidth="1.5" strokeLinecap="round" />
      {/* red nose */}
      <circle cx="60" cy="80" r="8" fill="#ff3621" />
      <circle cx="57" cy="77" r="2.5" fill="#ff8f82" />
      <path d="M52 90 Q60 95 68 90" stroke="#6a4a2f" strokeWidth="2" fill="none" strokeLinecap="round" />
    </g>
  ),
  // Sir Frost — the grumpy snowman watchman
  frost: (
    <g>
      {/* scarf */}
      <path d="M30 96 Q60 108 90 96 L90 112 Q60 120 30 112 Z" fill="#176b53" />
      <rect x="78" y="96" width="12" height="26" rx="4" fill="#10513f" />
      {/* head */}
      <circle cx="60" cy="66" r="30" fill="#eef6fb" />
      {/* coal eyes (grumpy, angled) */}
      <circle cx="50" cy="60" r="3.5" fill="#20323a" />
      <circle cx="70" cy="60" r="3.5" fill="#20323a" />
      <path d="M44 54 l10 3 M76 54 l-10 3" stroke="#20323a" strokeWidth="2.5" strokeLinecap="round" />
      {/* carrot nose */}
      <path d="M60 66 L84 70 L60 74 Z" fill="#ff8a3d" />
      {/* grumpy mouth */}
      <path d="M50 82 Q60 76 70 82" stroke="#20323a" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      {/* top hat */}
      <rect x="34" y="36" width="52" height="8" rx="2" fill="#20323a" />
      <rect x="42" y="14" width="36" height="24" rx="2" fill="#20323a" />
      <rect x="42" y="30" width="36" height="6" fill="#b3261e" />
    </g>
  ),
  // Tinsel — the crafty gnome bookkeeper
  tinsel: (
    <g>
      {/* beard */}
      <path d="M38 70 Q60 124 82 70 Q60 92 38 70 Z" fill="#eef0f2" />
      <ellipse cx="60" cy="86" rx="24" ry="22" fill="#f4f6f8" />
      {/* nose */}
      <ellipse cx="60" cy="74" rx="9" ry="11" fill="#f3c49a" />
      {/* big hat covering eyes */}
      <path d="M24 70 Q60 2 96 70 Q60 54 24 70 Z" fill="#a63c50" />
      <path d="M26 68 Q60 56 94 68 L94 74 Q60 62 26 74 Z" fill="#8a2e40" />
      {/* rosy cheeks peeking */}
      <circle cx="44" cy="80" r="5" fill="#ff9a86" opacity="0.5" />
      <circle cx="76" cy="80" r="5" fill="#ff9a86" opacity="0.5" />
    </g>
  ),
};
