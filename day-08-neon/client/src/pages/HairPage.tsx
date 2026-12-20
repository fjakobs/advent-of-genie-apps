import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Spinner,
  Textarea,
} from '@/components/ui';
import { Plus, Scissors, Trash2, X } from 'lucide-react';
import { PageIntro, Photo, PhotoPicker, StatusLine } from '../components/bits';
import { CameraButton } from '../components/CameraCapture';
import { ANGLES, api, errorMessage, fileToDataUrl, hairImage, type Angle, type Hairstyle } from '../lib/api';
import { useStore } from '../lib/store-context';
import { cn } from '../lib/utils';

const ANGLE_LABEL: Record<Angle, string> = { front: 'Front', side: 'Side', back: 'Back', other: 'Detail' };

export function HairPage() {
  const { hairstyles, loading, selection, setSelection } = useStore();
  const [creating, setCreating] = useState(false);

  return (
    <div className="animate-fade-up">
      <PageIntro
        title="Hairstyles"
        subtitle="Save the looks you love from every angle — front, side and back — so AI can recreate them."
        action={
          <Button className="h-11" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> New hairstyle
          </Button>
        }
      />

      {!loading && hairstyles.length === 0 ? (
        <div className="flex flex-col items-center gap-3 border-2 border-dashed border-input bg-card px-6 py-16 text-center">
          <Scissors className="size-10 text-muted-foreground" aria-hidden="true" />
          <p className="text-lg font-semibold">No hairstyles yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">Add a sleek bun, soft waves or your party updo with a few reference photos.</p>
          <Button className="mt-2 h-11" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> New hairstyle
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {hairstyles.map((h) => (
            <HairCard
              key={h.id}
              hair={h}
              selected={selection.hairstyleId === h.id}
              onSelect={() => setSelection((s) => ({ ...s, hairstyleId: s.hairstyleId === h.id ? null : h.id, lookId: null }))}
            />
          ))}
        </div>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-w-[560px]">{creating && <NewHairForm onDone={() => setCreating(false)} />}</DialogContent>
      </Dialog>
    </div>
  );
}

function HairCard({ hair, selected, onSelect }: { hair: Hairstyle; selected: boolean; onSelect: () => void }) {
  const { refresh, setSelection } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [main, ...rest] = hair.photos;

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh(['hairstyles']);
      setBusy(false);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const nextAngle: Angle = ANGLES.find((a) => !hair.photos.some((p) => p.angle === a)) ?? 'other';

  return (
    <article className={cn('overflow-hidden border bg-card transition-all duration-200', selected ? 'border-2 border-foreground' : 'border-border')}>
      <div className="grid grid-cols-3 gap-1 p-1">
        {main && (
          <div className="relative col-span-2 row-span-2">
            <Photo src={hairImage(main.id)} alt={`${hair.name}, ${main.angle} view`} className="aspect-[3/4] h-full" />
            <AngleTag angle={main.angle} />
          </div>
        )}
        {rest.slice(0, 2).map((p) => (
          <div key={p.id} className="group relative">
            <Photo src={hairImage(p.id)} alt={`${hair.name}, ${p.angle} view`} className="aspect-square" />
            <AngleTag angle={p.angle} />
            <button
              type="button"
              aria-label={`Delete ${p.angle} photo`}
              onClick={() => void run(() => api.deleteHairPhoto(p.id))}
              className="absolute top-1 right-1 grid size-9 place-items-center rounded-full bg-card/90 text-foreground opacity-100 shadow-card [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
      {rest.length > 2 && <p className="px-4 text-xs text-muted-foreground">+{rest.length - 2} more references</p>}
      <div className="p-4">
        <h3 className="text-xl font-bold tracking-[-0.01em]">{hair.name}</h3>
        {hair.notes && <p className="mt-1 text-sm text-muted-foreground">{hair.notes}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant={selected ? 'secondary' : 'default'} className="h-10" aria-pressed={selected} onClick={onSelect}>
            {selected ? 'Selected for fitting' : 'Use in fitting room'}
          </Button>
          <PhotoPicker
            label={`Add ${ANGLE_LABEL[nextAngle].toLowerCase()}`}
            variant="outline"
            className="h-10"
            cameraFacing="user"
            busy={busy}
            onFiles={(f) => {
              const file = f[0];
              if (file) void run(async () => api.addHairPhoto(hair.id, nextAngle, await fileToDataUrl(file, 1024)));
            }}
          />
          <Button
            variant="ghost"
            className="h-10 text-destructive"
            disabled={busy}
            aria-label={`Delete ${hair.name}`}
            onClick={() =>
              void run(async () => {
                await api.deleteHairstyle(hair.id);
                setSelection((s) => (s.hairstyleId === hair.id ? { ...s, hairstyleId: null } : s));
              })
            }
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
        <StatusLine message={error} tone="error" />
      </div>
    </article>
  );
}

function AngleTag({ angle }: { angle: string }) {
  return (
    <span className="absolute bottom-2 left-2 bg-card/90 px-2 py-0.5 text-xs font-semibold text-foreground capitalize shadow-card">
      {angle}
    </span>
  );
}

function NewHairForm({ onDone }: { onDone: () => void }) {
  const { refresh } = useStore();
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<Partial<Record<Angle, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = ANGLES.flatMap((a) => (photos[a] ? [{ angle: a, image: photos[a] }] : []));
  const canSave = name.trim().length > 0 && list.length > 0 && !busy;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.addHairstyle({ name: name.trim(), notes: notes.trim(), photos: list });
      await refresh(['hairstyles']);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>New hairstyle</DialogTitle>
        <DialogDescription>Add at least one photo. Front, side and back views give the most faithful results.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <div>
          <Label htmlFor="hair-name" className="mb-1.5 block">
            Name
          </Label>
          <Input id="hair-name" className="h-11" placeholder="e.g. Velvet ribbon low bun" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="hair-notes" className="mb-1.5 block">
            Notes (optional)
          </Label>
          <Textarea id="hair-notes" placeholder="Length, parting, texture, accessories…" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {ANGLES.map((a) => (
            <AngleSlot
              key={a}
              angle={a}
              image={photos[a]}
              onPick={async (file) => {
                const url = await fileToDataUrl(file, 1024);
                setPhotos((p) => ({ ...p, [a]: url }));
              }}
              onClear={() => setPhotos((p) => ({ ...p, [a]: undefined }))}
            />
          ))}
        </div>
      </div>
      <StatusLine message={error} tone="error" />
      <DialogFooter>
        <Button className="h-11" disabled={!canSave} onClick={() => void save()}>
          {busy && <Spinner />} Save hairstyle
        </Button>
      </DialogFooter>
    </>
  );
}

function AngleSlot({ angle, image, onPick, onClear }: { angle: Angle; image?: string; onPick: (f: File) => Promise<void>; onClear: () => void }) {
  const id = `hair-${angle}`;
  return (
    <div className="relative">
      <label
        htmlFor={id}
        className="flex aspect-[3/4] cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden border-2 border-dashed border-input bg-ice text-sm font-semibold focus-within:ring-2 focus-within:ring-ring"
      >
        {image ? <img src={image} alt={`${angle} view`} className="h-full w-full object-cover" /> : <><Plus className="size-5" aria-hidden="true" />{ANGLE_LABEL[angle]}</>}
        <input
          id={id}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void onPick(f);
          }}
        />
      </label>
      {!image && (
        <CameraButton
          iconOnly
          facing="user"
          label={`Take ${ANGLE_LABEL[angle].toLowerCase()} photo`}
          className="absolute right-1.5 bottom-1.5 size-9 bg-card"
          onFiles={(f) => {
            const file = f[0];
            if (file) void onPick(file);
          }}
        />
      )}
      {image && (
        <button
          type="button"
          aria-label={`Remove ${angle} photo`}
          onClick={onClear}
          className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-card text-foreground shadow-card"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
