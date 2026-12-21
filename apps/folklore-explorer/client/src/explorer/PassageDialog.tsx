import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@databricks/appkit-ui/react';
import { ArrowUpRight } from 'lucide-react';
import type { Passage } from '../lib/types';

interface Props {
  passage: Passage | null;
  onClose: () => void;
}

export function PassageDialog({ passage, onClose }: Props) {
  const isGutenberg = passage?.sourceType === 'gutenberg';
  return (
    <Dialog open={passage != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="ivory-panel max-h-[86vh] overflow-y-auto border-0 sm:max-w-2xl">
        {passage && (
          <>
            <DialogHeader>
              <DialogTitle className="editorial-title pr-6 text-[22px] leading-tight text-ink">{passage.title ?? passage.documentId}</DialogTitle>
              <DialogDescription className="text-[13px] text-ink-muted">
                {[passage.author, passage.year, isGutenberg ? 'Project Gutenberg' : 'Wikipedia'].filter(Boolean).join(' · ')}
                {passage.section ? ` — ${passage.section}` : ''}
              </DialogDescription>
            </DialogHeader>
            <blockquote className="passage-quote whitespace-pre-line text-[15px] leading-relaxed text-ink/90">{passage.text}</blockquote>
            {isGutenberg && (
              <p className="text-[12px] text-ink-muted">
                Written in the 19th or early 20th century; some interpretations reflect the scholarship of their time.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-soft pt-3 text-[12px] text-ink-muted">
              <span>
                {passage.license ?? (isGutenberg ? 'Public domain' : 'CC BY-SA 4.0')}
                {passage.attribution ? ` · ${passage.attribution}` : ''}
              </span>
              {passage.url && (
                <a href={passage.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-gold-dark hover:underline">
                  Open original <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
