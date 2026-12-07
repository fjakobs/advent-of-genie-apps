import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
} from '@databricks/appkit-ui/react';
import { Check, Lock, RotateCcw, Trash2, UserRound, Wand2 } from 'lucide-react';
import { BackgroundPicker } from '../components/BackgroundPicker';
import { DropZone, PageIntro, Photo, PhotoPicker, StatusLine, StudioState } from '../components/bits';
import { api, attempt, backgroundLabel, fileToDataUrl, photoImage, photoOriginalImage, type BodyPhoto } from '../lib/api';
import { activePhoto, EMPTY_SELECTION, useStore } from '../lib/store-context';
import { cn } from '../lib/utils';

type Status = { msg: string; tone: 'muted' | 'error' | 'success' } | null;

export function ProfilePage() {
  const { profile, setProfile, refresh, setSelection } = useStore();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);

  const preview = profile.photos.find((p) => p.id === previewId) ?? activePhoto(profile);
  const inUse = activePhoto(profile);

  async function upload(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    setStatus({ msg: `Uploading ${files.length} photo${files.length === 1 ? '' : 's'}…`, tone: 'muted' });
    let failed = 0;
    for (const file of files) {
      const r = await attempt(fileToDataUrl(file, 1536).then((url) => api.addPhoto(url)));
      if (!r.ok) failed++;
      else setPreviewId(r.value.id);
    }
    await refresh(['profile']);
    setBusy(false);
    setShowOriginal(false);
    if (failed) setStatus({ msg: `${failed} photo${failed === 1 ? '' : 's'} couldn’t be uploaded. Try again.`, tone: 'error' });
    else
      setStatus({
        msg: profile.background === 'original' ? 'Saved.' : 'Saved. We’re creating a clean studio version — it updates here in a minute.',
        tone: 'success',
      });
  }

  async function run(fn: () => Promise<unknown>, done?: string) {
    setBusy(true);
    const r = await attempt(fn());
    setBusy(false);
    if (!r.ok) setStatus({ msg: r.error, tone: 'error' });
    else if (done) setStatus({ msg: done, tone: 'success' });
  }

  const restyle = (p: BodyPhoto, background?: string) => run(async () => setProfile(await api.restylePhoto(p.id, background)));

  async function removeAll() {
    await run(async () => {
      await api.deleteEverything();
      setSelection(() => EMPTY_SELECTION);
      await refresh();
    }, 'All your photos, items, hairstyles and looks were deleted.');
  }

  return (
    <div className="animate-fade-up">
      <PageIntro
        title="Your photos"
        subtitle="Add one or more full-body photos. Each is turned into a clean studio shot of you, ready for the fitting room."
        action={
          <div className="flex flex-wrap gap-3">
            <PhotoPicker label="Upload photos" multiple cameraFacing="user" busy={busy} onFiles={(f) => void upload(f)} />
          </div>
        }
      />
      <StatusLine message={status?.msg ?? null} tone={status?.tone} />

      <div className="mt-4 grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,420px)_1fr]">
        {/* Preview */}
        <div>
          <DropZone onFiles={(f) => void upload(f)} className="border-transparent">
            {preview ? (
              <div className="relative">
                <Photo
                  key={`${preview.id}-${showOriginal ? 'o' : preview.updated_at}`}
                  src={showOriginal ? photoOriginalImage(preview.id) : photoImage(preview)}
                  alt={showOriginal ? 'Original photo' : 'Studio photo'}
                  className="aspect-[3/4] bg-stage"
                  imgClassName="object-contain"
                />
                {!showOriginal && <StudioState status={preview.status} error={preview.error} onRetry={() => void restyle(preview)} />}
                {preview.background && preview.background !== 'original' && (
                  <div role="group" aria-label="Compare" className="absolute top-3 left-3 flex border border-border bg-card/95 p-1">
                    {(['Studio', 'Original'] as const).map((l) => {
                      const active = (l === 'Original') === showOriginal;
                      return (
                        <button
                          key={l}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setShowOriginal(l === 'Original')}
                          className={cn('h-8 px-3 text-sm font-medium', active ? 'bg-primary text-primary-foreground' : 'text-foreground')}
                        >
                          {l}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex aspect-[3/4] flex-col items-center justify-center gap-3 border-2 border-dashed border-input bg-ice p-6 text-center">
                <UserRound className="size-12 text-muted-foreground" aria-hidden="true" />
                <p className="font-semibold">Drop full-body photos here</p>
                <p className="text-sm text-muted-foreground">Or upload them, or take one with your camera.</p>
              </div>
            )}
          </DropZone>

          {preview && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                className="h-10"
                variant={inUse?.id === preview.id ? 'secondary' : 'default'}
                disabled={busy || inUse?.id === preview.id}
                onClick={() => void run(async () => setProfile(await api.updateSettings({ activePhotoId: preview.id })), 'This photo is now used in the fitting room.')}
              >
                {inUse?.id === preview.id ? <Check className="size-4" /> : null}
                {inUse?.id === preview.id ? 'Used in fitting room' : 'Use in fitting room'}
              </Button>
              <Button variant="outline" className="h-10" disabled={busy || preview.status === 'processing' || profile.background === 'original'} onClick={() => void restyle(preview)}>
                <Wand2 className="size-4" /> Redo on {backgroundLabel(profile.background).toLowerCase()}
              </Button>
              {preview.background !== 'original' && (
                <Button variant="outline" className="h-10" disabled={busy || preview.status === 'processing'} onClick={() => void restyle(preview, 'original')}>
                  <RotateCcw className="size-4" /> Use original
                </Button>
              )}
              <Button
                variant="ghost"
                className="h-10 text-destructive"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setProfile(await api.deletePhoto(preview.id));
                    setPreviewId(null);
                  }, 'Photo deleted.')
                }
              >
                <Trash2 className="size-4" /> Delete
              </Button>
            </div>
          )}

          {profile.photos.length > 0 && (
            <ul className="mt-6 grid grid-cols-4 gap-2 sm:grid-cols-5">
              {profile.photos.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-pressed={preview?.id === p.id}
                    aria-label="Show photo"
                    onClick={() => {
                      setPreviewId(p.id);
                      setShowOriginal(false);
                    }}
                    className={cn('relative block w-full border-2', preview?.id === p.id ? 'border-foreground' : 'border-transparent')}
                  >
                    <Photo src={photoImage(p)} alt="" className="aspect-[3/4] bg-stage" />
                    <StudioState status={p.status} compact />
                    {inUse?.id === p.id && <span className="absolute top-1 left-1 bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">In use</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Settings + privacy */}
        <div className="flex flex-col gap-6">
          <section className="border border-border bg-card p-6">
            <h3 className="text-xl font-bold tracking-[-0.01em]">Studio background</h3>
            <p className="mt-1 text-[15px] text-muted-foreground">Used for your full-body photos, wardrobe product shots and generated looks.</p>
            <div className="mt-4">
              <BackgroundPicker target="all" />
            </div>
          </section>

          <section className="border border-border bg-card p-6">
            <h3 className="text-xl font-bold tracking-[-0.01em]">Tips for a great photo</h3>
            <ul className="mt-3 space-y-2 text-[15px] text-muted-foreground">
              <li>Stand straight, head to toe in frame, arms slightly away from your body.</li>
              <li>Wear simple, fitted clothes so your silhouette is clear.</li>
              <li>Use the camera timer to step back for a full-body shot.</li>
            </ul>
          </section>

          <section className="border border-border bg-accent p-6">
            <h3 className="flex items-center gap-2 text-xl font-bold tracking-[-0.01em] text-accent-foreground">
              <Lock className="size-5" aria-hidden="true" /> Private by design
            </h3>
            <p className="mt-2 text-[15px] text-accent-foreground">
              Your photos, wardrobe, hairstyles and generated looks are only visible to you. Nothing is shared or published. You can delete any
              photo, or everything at once.
            </p>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" className="mt-4 h-11" disabled={busy}>
                  <Trash2 className="size-4" />
                  Delete all my data
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete all your data?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This permanently removes all your photos, every wardrobe item, hairstyle reference and generated look. It can’t be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep my data</AlertDialogCancel>
                  <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => void removeAll()}>
                    Delete everything
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </section>
        </div>
      </div>
    </div>
  );
}
