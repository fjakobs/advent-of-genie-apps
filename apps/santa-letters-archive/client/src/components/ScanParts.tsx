import { Newspaper } from 'lucide-react';
import type { LetterScan } from '../../../shared/scans';
import { cn } from '../lib/utils';

/** Discreet marker that a letter has its original newspaper scan. */
export function ScanBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border border-primary/40 px-2 py-0.5 font-sans text-[11px] font-semibold text-primary',
        className,
      )}
      title="The original newspaper scan is available for this letter"
    >
      <Newspaper aria-hidden="true" className="h-3 w-3" />
      Original scan
    </span>
  );
}

/**
 * The clipping (or, when the archive has no clipping, the full page) as printed.
 * Shown at its own aspect ratio, unaltered, on a plain mat.
 */
export function ScanPreview({ scan, size = 'md', className }: { scan: LetterScan; size?: 'sm' | 'md'; className?: string }) {
  const img = scan.crop ?? scan.page;
  const isCrop = !!scan.crop;
  return (
    <div className={cn('flex items-center justify-center bg-card p-3', className)}>
      <img
        src={img.src}
        width={img.width}
        height={img.height}
        alt={isCrop ? `Newspaper clipping of this letter, ${scan.newspaperDate}` : `Newspaper page ${scan.newspaperPage} from ${scan.newspaperDate}`}
        loading="lazy"
        data-scan-key={scan.letterKey}
        className={cn(
          'h-auto max-w-full border border-border shadow-[0_6px_18px_-12px_rgba(43,33,24,0.6)]',
          isCrop ? (size === 'sm' ? 'w-[min(100%,280px)]' : 'w-[min(100%,374px)]') : size === 'sm' ? 'max-h-40 w-auto' : 'max-h-64 w-auto',
        )}
      />
    </div>
  );
}
