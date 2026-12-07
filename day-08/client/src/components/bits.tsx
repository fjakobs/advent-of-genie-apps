import { useRef, useState, type ReactNode } from 'react';
import { Button, Spinner } from '@databricks/appkit-ui/react';
import { ImagePlus } from 'lucide-react';
import { cn } from '../lib/utils';
import { CameraButton } from './CameraCapture';

/** Small gold star used as a quiet holiday accent. */
export function Star({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn('size-4 fill-none stroke-gold stroke-[1.6]', className)}>
      <path d="M12 2l2.6 6.6L21.5 9l-5.3 4.5L18 20.5 12 16.8 6 20.5l1.8-7L2.5 9l6.9-.4z" />
    </svg>
  );
}

export function PageIntro({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 md:mb-8">
      <div className="min-w-0">
        <h2 className="text-[28px] leading-9 font-bold tracking-[-0.025em] text-foreground md:text-[34px] md:leading-[42px]">{title}</h2>
        <p className="mt-1 max-w-xl text-[15px] text-muted-foreground">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

/** Upload button plus an optional "Take photo" camera button. */
export function PhotoPicker({
  onFiles,
  multiple,
  label,
  busy,
  variant = 'default',
  className,
  camera = true,
  cameraFacing = 'environment',
}: {
  onFiles: (files: File[]) => void;
  multiple?: boolean;
  label: string;
  busy?: boolean;
  variant?: 'default' | 'secondary' | 'outline';
  className?: string;
  /** Also offer a "Take photo" button that opens the camera. */
  camera?: boolean;
  cameraFacing?: 'user' | 'environment';
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple={multiple}
        className="sr-only"
        aria-label={label}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
      <Button type="button" variant={variant} className={cn('h-11', className)} disabled={busy} onClick={() => ref.current?.click()}>
        {busy ? <Spinner /> : <ImagePlus className="size-4" />}
        {label}
      </Button>
      {camera && <CameraButton onFiles={onFiles} multiple={multiple} busy={busy} facing={cameraFacing} className={className} />}
    </>
  );
}

export function DropZone({
  onFiles,
  children,
  className,
}: {
  onFiles: (files: File[]) => void;
  children: ReactNode;
  className?: string;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/')));
      }}
      className={cn(
        'border-2 border-dashed border-input bg-card transition-colors duration-150',
        over && 'border-foreground bg-accent',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Image with a soft skeleton while it loads. */
export function Photo({ src, alt, className, imgClassName }: { src: string; alt: string; className?: string; imgClassName?: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={cn('relative overflow-hidden bg-muted', className)}>
      {!loaded && <div className="shimmer absolute inset-0" aria-hidden="true" />}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        draggable={false}
        onLoad={() => setLoaded(true)}
        className={cn('h-full w-full object-cover transition-opacity duration-300', loaded ? 'opacity-100' : 'opacity-0', imgClassName)}
      />
    </div>
  );
}

export function StatusLine({ message, tone = 'muted' }: { message: string | null; tone?: 'muted' | 'error' | 'success' }) {
  return (
    <p
      aria-live="polite"
      className={cn(
        'min-h-5 text-sm',
        tone === 'error' && 'text-destructive',
        tone === 'success' && 'text-success',
        tone === 'muted' && 'text-muted-foreground',
      )}
    >
      {message}
    </p>
  );
}

/** Overlay for a photo that is being restyled in the background, or failed to. */
export function StudioState({ status, error, onRetry, compact }: { status: 'processing' | 'ready' | 'failed'; error?: string; onRetry?: () => void; compact?: boolean }) {
  if (status === 'ready') return null;
  if (status === 'processing') {
    return (
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-end">
        <div className="shimmer absolute inset-0" aria-hidden="true" />
        <span className={cn('relative mb-2 flex items-center gap-1.5 bg-card/95 font-semibold', compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs')}>
          <Spinner className="size-3" /> {compact ? 'Styling' : 'Creating studio photo…'}
        </span>
      </div>
    );
  }
  return (
    <div className="pointer-events-auto absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-card/95 px-2 py-1.5">
      <span className="min-w-0 truncate text-xs text-destructive" title={error}>
        {compact ? 'Not restyled' : error || 'Couldn’t restyle this photo.'}
      </span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="shrink-0 text-xs font-semibold underline underline-offset-2">
          Retry
        </button>
      )}
    </div>
  );
}
