import { useState } from 'react';
import { Snow } from './Snow';

/**
 * Cinematic full-bleed backdrop for a slide. Shows the AI-generated artwork when
 * available and gracefully falls back to a crafted layered Christmas scene so the
 * stage always looks premium even before images are generated.
 */
export function SlideBackdrop({
  image,
  accent,
  showSnow = true,
  children,
}: {
  image?: string;
  accent: string;
  showSnow?: boolean;
  children?: React.ReactNode;
}) {
  // Track which src has finished loading so swapping slides re-fades cleanly
  // without any setState-in-effect.
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const loaded = !!image && loadedSrc === image;

  return (
    <div className="relative h-full w-full overflow-hidden wonder-bg">
      {/* Accent glows (always present) */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 75% 22%, ${accent}44, transparent 46%), radial-gradient(circle at 15% 85%, ${accent}22, transparent 40%)`,
        }}
      />

      {/* AI artwork, cross-faded in when ready */}
      {image && (
        <img
          key={image}
          src={image}
          alt=""
          aria-hidden
          onLoad={() => setLoadedSrc(image)}
          className="absolute inset-0 h-full w-full object-cover transition-opacity duration-700"
          style={{ opacity: loaded ? 1 : 0 }}
        />
      )}

      {/* Legibility gradient so overlaid text stays readable on any artwork */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(7,26,34,0.92) 0%, rgba(7,26,34,0.72) 42%, rgba(7,26,34,0.30) 100%), linear-gradient(0deg, rgba(7,26,34,0.85) 0%, transparent 45%)',
        }}
      />

      {showSnow && <Snow />}

      <div className="relative z-10 h-full w-full">{children}</div>
    </div>
  );
}
