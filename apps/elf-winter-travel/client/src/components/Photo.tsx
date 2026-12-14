import { useState } from 'react';
import type { Photo as PhotoT } from '@/lib/photos';

/** Illustrative photograph with a graceful fallback; always fills its parent. */
export function Photo({
  photo,
  className = '',
  eager = false,
  zoom = false,
  label = true,
}: {
  photo: PhotoT;
  className?: string;
  eager?: boolean;
  zoom?: boolean;
  label?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={`${/\babsolute\b/.test(className) ? '' : 'relative'} overflow-hidden bg-muted ${className}`}>
      {!failed && (
        <img
          src={photo.src}
          alt={photo.alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover ${zoom ? 'slow-zoom' : 'transition-transform duration-700 group-hover:scale-[1.03]'}`}
        />
      )}
      {label && (
        <span className="absolute right-2 top-2 rounded-full bg-scrim/55 px-2 py-0.5 text-[11px] text-on-photo backdrop-blur-sm">
          Illustrative
        </span>
      )}
    </div>
  );
}
