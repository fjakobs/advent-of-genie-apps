import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Eye, Download, Share2, EyeOff, Trash2, Camera } from 'lucide-react';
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
import { listMyPhotos, imageUrl, publishPhoto, deletePhoto, downloadPhoto, type PhotoMeta } from '@/lib/api';
import { sweaterFilename } from '@/lib/image';
import { PhotoLightbox } from '@/components/PhotoLightbox';

const fmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function MyPhotosPage() {
  const [photos, setPhotos] = useState<PhotoMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<PhotoMeta | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PhotoMeta | null>(null);

  function reload() {
    listMyPhotos()
      .then(setPhotos)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your photos.'));
  }

  useEffect(reload, []);

  async function togglePublish(p: PhotoMeta) {
    setPending(p.id);
    try {
      await publishPhoto(p.id, !p.published);
      toast.success(p.published ? 'Unpublished from the gallery.' : 'Published to the Wall of Christmas Shame!');
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action failed.');
    } finally {
      setPending(null);
    }
  }

  async function remove(p: PhotoMeta) {
    setPending(p.id);
    try {
      await deletePhoto(p.id);
      toast.success('Photo deleted.');
      setConfirmDelete(null);
      if (viewing?.id === p.id) setViewing(null);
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

  if (photos === null) {
    return <PhotoGridSkeleton />;
  }

  if (photos.length === 0) {
    return (
      <Empty className="glass-panel rounded-[var(--radius)] py-14">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Camera className="h-6 w-6" />
          </EmptyMedia>
          <EmptyTitle className="text-[var(--color-ivory)]">No sweaters yet</EmptyTitle>
          <EmptyDescription className="text-[var(--color-ivory)]/60">
            Your generated masterpieces are saved here automatically and stay across sessions.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link to="/">Head to the Photo Booth</Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <h2 className="text-xl font-bold text-[var(--color-ivory)]">
          My Photos <span className="text-sm font-normal text-[var(--color-ivory)]/55">({photos.length})</span>
        </h2>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {photos.map((p) => (
          <div
            key={p.id}
            className="group glass-panel overflow-hidden rounded-[var(--radius)] transition-transform hover:-translate-y-0.5"
          >
            <button
              type="button"
              onClick={() => setViewing(p)}
              className="relative block w-full"
              aria-label={`View ${p.sceneLabel} photo`}
            >
              <img
                src={imageUrl(p.id)}
                alt={`Ugly sweater — ${p.sceneLabel}`}
                loading="lazy"
                className="aspect-[4/5] w-full object-cover"
              />
              {p.published ? (
                <span className="absolute left-2 top-2 rounded-full bg-[var(--color-gold)] px-2 py-0.5 text-[10px] font-bold text-[var(--color-navy)]">
                  PUBLISHED
                </span>
              ) : null}
              <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
                <Eye className="h-6 w-6 text-white" />
              </span>
            </button>

            <div className="space-y-2 p-3">
              <div>
                <p className="truncate text-sm font-semibold text-[var(--color-ivory)]">{p.sceneLabel}</p>
                <p className="text-[11px] text-[var(--color-ivory)]/50">{fmt.format(new Date(p.createdAt))}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <IconBtn label="Download" onClick={() => void downloadPhoto(p.id, sweaterFilename(p.sceneLabel))}>
                  <Download className="h-3.5 w-3.5" />
                </IconBtn>
                <IconBtn
                  label={p.published ? 'Unpublish' : 'Publish'}
                  onClick={() => void togglePublish(p)}
                  disabled={pending === p.id}
                  active={p.published}
                >
                  {p.published ? <EyeOff className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                </IconBtn>
                <IconBtn label="Delete" onClick={() => setConfirmDelete(p)} disabled={pending === p.id} danger>
                  <Trash2 className="h-3.5 w-3.5" />
                </IconBtn>
              </div>
            </div>
          </div>
        ))}
      </div>

      {viewing ? (
        <PhotoLightbox
          open={!!viewing}
          onOpenChange={(v) => !v && setViewing(null)}
          src={imageUrl(viewing.id)}
          title={viewing.sceneLabel}
          subtitle={`Created ${fmt.format(new Date(viewing.createdAt))}${viewing.published ? ' · Published' : ''}`}
          actions={
            <>
              <Button onClick={() => void downloadPhoto(viewing.id, sweaterFilename(viewing.sceneLabel))}>
                <Download className="mr-2 h-4 w-4" /> Download
              </Button>
              <Button variant="secondary" onClick={() => void togglePublish(viewing)} disabled={pending === viewing.id}>
                {viewing.published ? <EyeOff className="mr-2 h-4 w-4" /> : <Share2 className="mr-2 h-4 w-4" />}
                {viewing.published ? 'Unpublish' : 'Publish to Gallery'}
              </Button>
              <Button variant="ghost" className="text-[var(--destructive)]" onClick={() => setConfirmDelete(viewing)}>
                <Trash2 className="mr-2 h-4 w-4" /> Delete
              </Button>
            </>
          }
        />
      ) : null}

      <AlertDialog open={!!confirmDelete} onOpenChange={(v) => !v && setConfirmDelete(null)}>
        <AlertDialogContent className="border-[var(--panel-border)] bg-[var(--panel)]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[var(--color-ivory)]">Delete this photo?</AlertDialogTitle>
            <AlertDialogDescription className="text-[var(--color-ivory)]/60">
              This permanently removes it from your history and the gallery. This cannot be undone.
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
  active,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  active?: boolean;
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
          : active
            ? 'border-[var(--color-gold)]/50 text-[var(--color-gold)] hover:bg-[var(--color-gold)]/10'
            : 'border-[var(--panel-border)] text-[var(--color-ivory)]/80 hover:bg-white/10',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

function PhotoGridSkeleton() {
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
