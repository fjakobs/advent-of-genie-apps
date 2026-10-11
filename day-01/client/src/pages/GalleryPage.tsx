import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Eye, Download, EyeOff, Trash2, PartyPopper } from 'lucide-react';
import {
  Button,
  Skeleton,
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@databricks/appkit-ui/react';
import { listGallery, imageUrl, publishPhoto, deletePhoto, downloadPhoto, type GalleryItem } from '@/lib/api';
import { sweaterFilename } from '@/lib/image';
import { PhotoLightbox } from '@/components/PhotoLightbox';

const fmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export function GalleryPage() {
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<GalleryItem | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<GalleryItem | null>(null);

  function reload() {
    listGallery()
      .then(setItems)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the gallery.'));
  }

  useEffect(reload, []);

  async function unpublish(it: GalleryItem) {
    setPending(it.id);
    try {
      await publishPhoto(it.id, false);
      toast.success('Removed from the wall.');
      if (viewing?.id === it.id) setViewing(null);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not unpublish.');
    } finally {
      setPending(null);
    }
  }

  async function remove(it: GalleryItem) {
    setPending(it.id);
    try {
      await deletePhoto(it.id);
      toast.success('Photo deleted.');
      setConfirmDelete(null);
      if (viewing?.id === it.id) setViewing(null);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete.');
    } finally {
      setPending(null);
    }
  }

  if (error) {
    return (
      <p className="rounded-[var(--radius)] border border-[var(--destructive)]/50 bg-[var(--destructive)]/10 p-4 text-sm text-[var(--color-ivory)]">
        {error}
      </p>
    );
  }

  if (items === null) return <GallerySkeleton />;

  return (
    <div>
      <div className="mb-5">
        <h2 className="text-xl font-bold text-[var(--color-ivory)]">Wall of Christmas Shame</h2>
        <p className="text-sm text-[var(--color-ivory)]/60">
          Masterpieces proudly published by the whole workspace. Publishing is always opt-in.
        </p>
      </div>

      {items.length === 0 ? (
        <Empty className="glass-panel rounded-[var(--radius)] py-14">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PartyPopper className="h-6 w-6" />
            </EmptyMedia>
            <EmptyTitle className="text-[var(--color-ivory)]">The wall is bare</EmptyTitle>
            <EmptyDescription className="text-[var(--color-ivory)]/60">
              Nobody has published yet. Be the first to share your questionable knitwear.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link to="/">Make one in the booth</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((it) => (
            <div
              key={it.id}
              className="group glass-panel overflow-hidden rounded-[var(--radius)] transition-transform hover:-translate-y-0.5"
            >
              <button
                type="button"
                onClick={() => setViewing(it)}
                className="relative block w-full"
                aria-label="View photo"
              >
                <img
                  src={imageUrl(it.id)}
                  alt={`Published ugly sweater — ${it.sceneLabel}`}
                  loading="lazy"
                  className="aspect-[4/5] w-full object-cover"
                />
                {it.mine ? (
                  <span className="absolute left-2 top-2 rounded-full bg-[var(--color-lava)] px-2 py-0.5 text-[10px] font-bold text-[var(--color-navy)]">
                    YOURS
                  </span>
                ) : null}
                <span className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
                  <Eye className="h-6 w-6 text-white" />
                </span>
              </button>
              <div className="space-y-2 p-3">
                <div>
                  <p className="truncate text-sm font-semibold text-[var(--color-ivory)]">{it.sceneLabel}</p>
                  <p className="truncate text-[11px] text-[var(--color-ivory)]/50">
                    by {it.owner}
                    {it.publishedAt ? ` · ${fmt.format(new Date(it.publishedAt))}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <IconBtn label="Download" onClick={() => void downloadPhoto(it.id, sweaterFilename(it.sceneLabel))}>
                    <Download className="h-3.5 w-3.5" />
                  </IconBtn>
                  {it.mine ? (
                    <>
                      <IconBtn label="Unpublish" onClick={() => void unpublish(it)} disabled={pending === it.id}>
                        <EyeOff className="h-3.5 w-3.5" />
                      </IconBtn>
                      <IconBtn label="Delete" danger onClick={() => setConfirmDelete(it)} disabled={pending === it.id}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconBtn>
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {viewing ? (
        <PhotoLightbox
          open={!!viewing}
          onOpenChange={(v) => !v && setViewing(null)}
          src={imageUrl(viewing.id)}
          title={viewing.sceneLabel}
          subtitle={`by ${viewing.owner}`}
          actions={
            <>
              <Button onClick={() => void downloadPhoto(viewing.id, sweaterFilename(viewing.sceneLabel))}>
                <Download className="mr-2 h-4 w-4" /> Download
              </Button>
              {viewing.mine ? (
                <>
                  <Button variant="secondary" onClick={() => void unpublish(viewing)} disabled={pending === viewing.id}>
                    <EyeOff className="mr-2 h-4 w-4" /> Unpublish
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-[var(--destructive)]"
                    onClick={() => setConfirmDelete(viewing)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Delete
                  </Button>
                </>
              ) : null}
            </>
          }
        />
      ) : null}

      <AlertDialog open={!!confirmDelete} onOpenChange={(v) => !v && setConfirmDelete(null)}>
        <AlertDialogContent className="border-[var(--panel-border)] bg-[var(--panel)]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[var(--color-ivory)]">Delete this photo?</AlertDialogTitle>
            <AlertDialogDescription className="text-[var(--color-ivory)]/60">
              This permanently removes it from the gallery and your history. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete) void remove(confirmDelete);
              }}
              className="bg-[var(--destructive)] text-white hover:bg-[var(--destructive)]/90"
            >
              Delete forever
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function IconBtn({
  children,
  label,
  onClick,
  disabled,
  danger,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={[
        'inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors disabled:opacity-40',
        danger
          ? 'border-[var(--destructive)]/40 text-[var(--destructive)] hover:bg-[var(--destructive)]/15'
          : 'border-[var(--panel-border)] text-[var(--color-ivory)]/80 hover:bg-white/10',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

function GallerySkeleton() {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="glass-panel overflow-hidden rounded-[var(--radius)]">
          <Skeleton className="aspect-[4/5] w-full" />
          <div className="space-y-2 p-3">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}
