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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from '@/components/ui';
import { ChevronDown, RotateCcw, Shirt, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { Link } from 'react-router';
import { BackgroundPicker } from '../components/BackgroundPicker';
import { DropZone, PageIntro, Photo, PhotoPicker, StatusLine, StudioState } from '../components/bits';
import { CategoryChips } from '../components/CategoryChips';
import { api, attempt, backgroundLabel, CATEGORIES, CATEGORY_LABEL, errorMessage, fileToDataUrl, itemImage, itemOriginalImage, type Category, type Item } from '../lib/api';
import { cn } from '../lib/utils';
import { useStore, withItem, withoutItem } from '../lib/store-context';

interface Pending {
  key: string;
  preview: string;
  error?: string;
}

export function WardrobePage() {
  const { items, setItems, loading, selection, setSelection, profile } = useStore();
  const [showBg, setShowBg] = useState(false);
  const [restyleError, setRestyleError] = useState<string | null>(null);

  async function restyle(item: Item) {
    setRestyleError(null);
    const r = await attempt(api.restyleItem(item.id));
    if (!r.ok) setRestyleError(r.error);
    else setItems((prev) => prev.map((i) => (i.id === r.value.id ? r.value : i)));
  }
  const [filter, setFilter] = useState<Category | 'all'>('all');
  const [pending, setPending] = useState<Pending[]>([]);
  const [hint, setHint] = useState('');
  const [editing, setEditing] = useState<Item | null>(null);

  async function addFiles(files: File[]) {
    const prepared: (Pending & { dataUrl: string })[] = [];
    for (const f of files.slice(0, 12)) {
      const dataUrl = await fileToDataUrl(f, 1024);
      prepared.push({ key: `${Date.now()}-${Math.random()}`, preview: dataUrl, dataUrl });
    }
    setPending((p) => [...prepared.map(({ key, preview }) => ({ key, preview })), ...p]);
    const h = hint.trim() || undefined;
    for (const p of prepared) {
      try {
        const { item } = await api.addItem(p.dataUrl, h);
        setItems((prev) => [item, ...prev]);
        setPending((prev) => prev.filter((x) => x.key !== p.key));
      } catch (err) {
        setPending((prev) => prev.map((x) => (x.key === p.key ? { ...x, error: errorMessage(err) } : x)));
      }
    }
    setHint('');
  }

  const shown = filter === 'all' ? items : items.filter((i) => i.category === filter);

  return (
    <div className="animate-fade-up">
      <PageIntro
        title="Wardrobe"
        subtitle="Photograph yourself wearing a piece — AI names it, files it and turns it into a clean product shot."
        action={
          <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
            <div className="min-w-0 flex-1 sm:w-60 sm:flex-none">
              <Label htmlFor="item-hint" className="mb-1.5 block text-sm">
                Which piece? (optional)
              </Label>
              <Input id="item-hint" className="h-11" placeholder="e.g. the velvet blazer" value={hint} onChange={(e) => setHint(e.target.value)} />
            </div>
            <PhotoPicker label="Add items" multiple onFiles={(f) => void addFiles(f)} />
          </div>
        }
      />

      <div className="mb-4">
        <button
          type="button"
          aria-expanded={showBg}
          onClick={() => setShowBg((v) => !v)}
          className="flex h-9 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <span
            className={cn('size-4 border border-border', profile.background.startsWith('#') ? '' : `swatch-${profile.background}`)}
            style={profile.background.startsWith('#') ? { background: profile.background } : undefined}
          />
          Product photo background: <span className="font-semibold text-foreground">{backgroundLabel(profile.background)}</span>
          <ChevronDown className={cn('size-4 transition-transform', showBg && 'rotate-180')} />
        </button>
        {showBg && (
          <div className="mt-2 max-w-md border border-border bg-card p-4">
            <BackgroundPicker target="items" compact />
          </div>
        )}
        <StatusLine message={restyleError} tone="error" />
      </div>

      <CategoryChips value={filter} onChange={setFilter} items={items} />

      <DropZone onFiles={(f) => void addFiles(f)} className="mt-6 border-transparent bg-transparent">
        {!loading && items.length === 0 && pending.length === 0 ? (
          <div className="flex flex-col items-center gap-3 border-2 border-dashed border-input bg-card px-6 py-16 text-center">
            <Shirt className="size-10 text-muted-foreground" aria-hidden="true" />
            <p className="text-lg font-semibold">Your wardrobe is empty</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Drop photos here, use “Add items”, or take a photo. One piece per photo works best — tell us which one if the photo shows a whole outfit.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 lg:gap-x-6">
            {pending.map((p) => (
              <figure key={p.key}>
                <div className="relative aspect-[3/4] overflow-hidden bg-muted">
                  <img src={p.preview} alt="New item being analyzed" className="h-full w-full object-cover opacity-70" />
                  {!p.error && <div className="shimmer absolute inset-0" aria-hidden="true" />}
                </div>
                <figcaption className="mt-3 flex items-center gap-2 text-sm">
                  {p.error ? (
                    <span className="text-destructive">{p.error}</span>
                  ) : (
                    <>
                      <Spinner className="size-4" /> Recognizing item…
                    </>
                  )}
                </figcaption>
              </figure>
            ))}
            {shown.map((item) => {
              const inOutfit = selection.itemIds.includes(item.id);
              return (
                <figure key={item.id} className="group">
                  <div className="relative">
                    <button type="button" className="block w-full text-left" onClick={() => setEditing(item)} aria-label={`Edit ${item.name}`}>
                      <Photo
                        src={itemImage(item)}
                        alt={item.name}
                        className="aspect-[3/4]"
                        imgClassName="transition-transform duration-500 group-hover:scale-105"
                      />
                    </button>
                    <StudioState status={item.status} error={item.error} onRetry={() => void restyle(item)} />
                    {inOutfit && (
                      <span className="absolute top-2 left-2 bg-secondary px-2 py-0.5 text-xs font-bold text-secondary-foreground">In your look</span>
                    )}
                    <Button
                      variant={inOutfit ? 'secondary' : 'default'}
                      className="absolute inset-x-2 bottom-2 h-10 translate-y-0 opacity-100 transition-all duration-200 [@media(hover:hover)]:translate-y-2 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:translate-y-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-hover:opacity-100"
                      aria-pressed={inOutfit}
                      onClick={() => setSelection((s) => (inOutfit ? withoutItem(s, item.id) : withItem(s, item, items)))}
                    >
                      {inOutfit ? 'Remove from look' : 'Add to look'}
                    </Button>
                  </div>
                  <figcaption className="mt-3">
                    <p className="text-xs text-muted-foreground">{CATEGORY_LABEL[item.category]}</p>
                    <p className="truncate text-sm font-semibold">{item.name}</p>
                    <p className="truncate text-sm text-muted-foreground capitalize">{item.color}</p>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}
      </DropZone>

      {selection.itemIds.length > 0 && (
        <div className="sticky bottom-4 z-30 mt-6 flex justify-center">
          <Button asChild className="h-12 px-6 shadow-hover">
            <Link to="/">
              <Sparkles className="size-4" /> View your look ({selection.itemIds.length})
            </Link>
          </Button>
        </div>
      )}

      <EditItemDialog item={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function EditItemDialog({ item, onClose }: { item: Item | null; onClose: () => void }) {
  return (
    <Dialog open={item !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[560px]">{item && <EditItemForm key={item.id} item={item} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

function EditItemForm({ item: initial, onClose }: { item: Item; onClose: () => void }) {
  const { items, setItems, setSelection, profile } = useStore();
  const item = items.find((i) => i.id === initial.id) ?? initial;
  const [showOriginal, setShowOriginal] = useState(false);
  const [name, setName] = useState(item.name);
  const [color, setColor] = useState(item.color);
  const [category, setCategory] = useState<Category>(item.category);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    const newName = name.trim() || item.name;
    try {
      const updated = await api.updateItem(item.id, { name: newName, color, category });
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      onClose();
      setBusy(false);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  async function restyle(background?: string) {
    setBusy(true);
    setError(null);
    const r = await attempt(api.restyleItem(item.id, background));
    setBusy(false);
    if (!r.ok) setError(r.error);
    else {
      setItems((prev) => prev.map((i) => (i.id === r.value.id ? r.value : i)));
      setShowOriginal(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.deleteItem(item.id);
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      setSelection((s) => withoutItem(s, item.id));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit item</DialogTitle>
        <DialogDescription>{item.description || 'Adjust how this piece is filed.'}</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-[160px_1fr] gap-4">
        <div>
          <div className="relative">
            <Photo key={showOriginal ? 'o' : item.updated_at} src={showOriginal ? itemOriginalImage(item.id) : itemImage(item)} alt={item.name} className="aspect-[3/4]" />
            {!showOriginal && <StudioState status={item.status} error={item.error} compact />}
          </div>
          {item.has_original && item.background !== 'original' && (
            <div role="group" aria-label="Compare" className="mt-2 grid grid-cols-2 border border-border text-xs font-medium">
              {(['Product', 'Original'] as const).map((l) => {
                const active = (l === 'Original') === showOriginal;
                return (
                  <button key={l} type="button" aria-pressed={active} onClick={() => setShowOriginal(l === 'Original')} className={cn('h-8', active && 'bg-primary text-primary-foreground')}>
                    {l}
                  </button>
                );
              })}
            </div>
          )}
          {item.has_original && (
            <div className="mt-2 flex flex-col gap-1.5">
              <Button variant="outline" className="h-9 text-xs" disabled={busy || item.status === 'processing' || profile.background === 'original'} onClick={() => void restyle()}>
                <Wand2 className="size-3.5" /> Redo product photo
              </Button>
              {item.background !== 'original' && (
                <Button variant="ghost" className="h-9 text-xs" disabled={busy || item.status === 'processing'} onClick={() => void restyle('original')}>
                  <RotateCcw className="size-3.5" /> Use original
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <div>
            <Label htmlFor="item-name" className="mb-1.5 block">
              Name
            </Label>
            <Input id="item-name" className="h-11" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="item-category" className="mb-1.5 block">
              Category
            </Label>
            <Select value={category} onValueChange={(v) => setCategory(CATEGORIES.find((c) => c === v) ?? category)}>
              <SelectTrigger id="item-category" className="h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="item-color" className="mb-1.5 block">
              Color
            </Label>
            <Input id="item-color" className="h-11" value={color} onChange={(e) => setColor(e.target.value)} />
          </div>
        </div>
      </div>
      <StatusLine message={error} tone="error" />
      <DialogFooter className="gap-2 sm:justify-between">
        <Button variant="outline" className="h-11 text-destructive" disabled={busy} onClick={() => void remove()}>
          <Trash2 className="size-4" /> Delete item
        </Button>
        <Button className="h-11" disabled={busy} onClick={() => void save()}>
          {busy && <Spinner />} Save changes
        </Button>
      </DialogFooter>
    </>
  );
}
