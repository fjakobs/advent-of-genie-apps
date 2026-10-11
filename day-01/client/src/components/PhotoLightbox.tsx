import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@databricks/appkit-ui/react';

export function PhotoLightbox({
  open,
  onOpenChange,
  src,
  title,
  subtitle,
  actions,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  src: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-3xl border-[var(--panel-border)] bg-[var(--panel)] p-0 overflow-hidden"
        showCloseButton
      >
        <DialogHeader className="px-6 pt-6">
          <DialogTitle className="text-[var(--color-ivory)]">{title}</DialogTitle>
          {subtitle ? (
            <DialogDescription className="text-[var(--muted-foreground)]">{subtitle}</DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="px-6">
          <img
            src={src}
            alt={title}
            className="w-full rounded-[var(--radius)] border border-[var(--panel-border)] bg-black/30 object-contain max-h-[62vh]"
          />
        </div>
        {actions ? <div className="flex flex-wrap gap-3 px-6 pb-6 pt-5">{actions}</div> : <div className="pb-6" />}
      </DialogContent>
    </Dialog>
  );
}
