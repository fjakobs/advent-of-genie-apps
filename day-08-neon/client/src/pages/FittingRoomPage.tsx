import { useState } from 'react';
import { Button, Input, Label, Spinner } from '@databricks/appkit-ui/react';
import { ChevronLeft, ChevronRight, Heart, Lock, LockOpen, Plus, Shuffle, Sparkles, UserRound, X } from 'lucide-react';
import { Link } from 'react-router';
import { Photo, StatusLine, Star, StudioState } from '../components/bits';
import { api, attempt, hairImage, itemImage, lookImage, photoImage, type Category, type Item, type Look } from '../lib/api';
import { useLookActions } from '../lib/look-hooks';
import { activePhoto, useStore, withItem, withoutItem } from '../lib/store-context';
import { cn } from '../lib/utils';

const OCCASIONS = ['Christmas party', 'Holiday dinner', 'New Year’s Eve', 'Office party', 'Winter brunch', 'Date night'];
const DRAG_TYPE = 'application/x-wardrobe-item';
const GROUPS: { label: string; cats: Category[] }[] = [
  { label: 'Tops', cats: ['top'] },
  { label: 'Bottoms', cats: ['pants', 'skirt'] },
  { label: 'Dresses', cats: ['dress'] },
  { label: 'Jackets', cats: ['jacket'] },
  { label: 'Shoes', cats: ['shoes'] },
  { label: 'Accessories', cats: ['accessory'] },
];

interface Tip {
  vibe: string;
  why: string;
  itemIds: string[];
}

export function FittingRoomPage() {
  const { profile, setProfile, items, setItems, hairstyles, looks, setLooks, selection, setSelection, loading } = useStore();
  const me = activePhoto(profile);
  const processingItems = items.filter((i) => i.status === 'processing');
  const processingPhotos = profile.photos.filter((p) => p.status === 'processing');
  const failedCount = items.filter((i) => i.status === 'failed').length + profile.photos.filter((p) => p.status === 'failed').length;
  const [restyleError, setRestyleError] = useState<string | null>(null);

  async function retryItem(item: Item) {
    setRestyleError(null);
    const r = await attempt(api.restyleItem(item.id));
    if (r.ok) setItems((prev) => prev.map((i) => (i.id === r.value.id ? r.value : i)));
    else setRestyleError(r.error);
  }

  async function retryPhoto(id: string) {
    setRestyleError(null);
    const r = await attempt(api.restylePhoto(id));
    if (r.ok) setProfile(r.value);
    else setRestyleError(r.error);
  }
  const { patch } = useLookActions();
  const [phase, setPhase] = useState<'idle' | 'surprise' | 'generate'>('idle');
  const [status, setStatus] = useState<{ msg: string; tone: 'muted' | 'error' | 'success' } | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [showBefore, setShowBefore] = useState(false);
  const [celebrate, setCelebrate] = useState(0);
  const [tip, setTip] = useState<Tip | null>(null);
  const [tipBusy, setTipBusy] = useState(false);
  const [tipError, setTipError] = useState<string | null>(null);

  const byId = new Map(items.map((i) => [i.id, i]));
  const outfit = selection.itemIds.flatMap((id) => {
    const i = byId.get(id);
    return i ? [i] : [];
  });
  const look = looks.find((l) => l.id === selection.lookId);
  const lookIndex = look ? looks.indexOf(look) : -1;
  const busy = phase !== 'idle';

  const add = (item: Item) => setSelection((s) => withItem(s, item, items));

  function showLook(l: Look) {
    setShowBefore(false);
    setSelection((s) => ({ ...s, itemIds: l.item_ids.filter((id) => byId.has(id)), hairstyleId: l.hairstyle_id, lookId: l.id, lockedItemIds: [] }));
  }

  async function generate(itemIds: string[], hairstyleId: string | null, source: 'fitting' | 'surprise', title?: string) {
    setPhase('generate');
    setShowBefore(false);
    setStatus({ msg: 'Tailoring your look… this usually takes 20–60 seconds.', tone: 'muted' });
    const r = await attempt(api.generate({ itemIds, hairstyleId, photoId: me?.id ?? null, occasion: selection.occasion, title, source }));
    setPhase('idle');
    if (!r.ok) {
      setStatus({ msg: r.error, tone: 'error' });
      return;
    }
    const created = r.value.look;
    setLooks((prev) => [created, ...prev]);
    setSelection((s) => ({ ...s, lookId: created.id }));
    setStatus({ msg: 'Your look is ready.', tone: 'success' });
    setCelebrate((n) => n + 1);
  }

  async function surprise() {
    setPhase('surprise');
    setStatus({ msg: 'Your stylist is picking pieces…', tone: 'muted' });
    const lockedHairstyleId = selection.hairLocked ? selection.hairstyleId : null;
    const r = await attempt(api.surprise({ lockedItemIds: selection.lockedItemIds, lockedHairstyleId, occasion: selection.occasion }));
    if (!r.ok) {
      setStatus({ msg: r.error, tone: 'error' });
      setPhase('idle');
      return;
    }
    const pick = r.value;
    const why = pick.why || pick.title;
    setSelection((s) => ({ ...s, itemIds: pick.itemIds, hairstyleId: pick.hairstyleId, lookId: null }));
    setStatus({ msg: why, tone: 'muted' });
    await generate(pick.itemIds, pick.hairstyleId, 'surprise', pick.title);
  }

  async function askStylist() {
    setTipBusy(true);
    setTipError(null);
    const wearing = outfit.map((i) => `${i.name} (${i.category}, id=${i.id})`).join('; ') || 'nothing chosen yet';
    const content = `For ${selection.occasion || 'my occasion'} I'm currently wearing: ${wearing}. In "reply", describe the vibe of this look in ONE short sentence (max 8 words). Then return exactly one outfit containing ONLY 1-2 additional wardrobe items (not already worn) that would complete the look, with "why" as one short sentence.`;
    const r = await attempt(api.stylist({ messages: [{ role: 'user', content }], preferences: { occasion: selection.occasion } }));
    setTipBusy(false);
    if (!r.ok) {
      setTipError(r.error);
      return;
    }
    const first = r.value.outfits[0];
    setTip({
      vibe: r.value.reply,
      why: first?.why ?? '',
      itemIds: (first?.itemIds ?? []).filter((id) => !selection.itemIds.includes(id)).slice(0, 2),
    });
  }

  const stageSrc = look && !showBefore ? lookImage(look.id) : me ? photoImage(me) : null;
  const tipItems = (tip?.itemIds ?? []).flatMap((id) => {
    const i = byId.get(id);
    return i ? [i] : [];
  });

  return (
    <div className="animate-fade-up grid grid-cols-1 gap-8 lg:grid-cols-[260px_minmax(0,1fr)_280px]">
      {(processingItems.length > 0 || processingPhotos.length > 0 || failedCount > 0 || restyleError) && (
        <ProcessingBanner items={processingItems.length} photos={processingPhotos.length} failed={failedCount} error={restyleError} />
      )}
      {/* ---------- Stage ---------- */}
      <section aria-label="Fitting room stage" className="lg:col-start-2 lg:row-start-1">
        <div className="mb-3 flex h-8 items-center justify-between">
          <h2 className="text-sm font-medium tracking-[0.08em] whitespace-nowrap text-muted-foreground uppercase">Your fitting room</h2>
          {look && (
            <button
              type="button"
              aria-pressed={look.favorite}
              aria-label={look.favorite ? 'Remove from favorites' : 'Save to favorites'}
              onClick={() => void patch(look, { favorite: !look.favorite })}
              className="grid size-10 place-items-center rounded-full hover:bg-muted"
            >
              <Heart className={cn('size-5', look.favorite && 'fill-foreground')} />
            </button>
          )}
        </div>

        {profile.photos.length > 1 && (
          <div role="radiogroup" aria-label="Photo of you" className="no-scrollbar mb-3 flex gap-2 overflow-x-auto">
            {profile.photos.map((p) => {
              const active = me?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label="Use this photo of you"
                  disabled={busy}
                  onClick={() => {
                    setShowBefore(true);
                    setSelection((s) => ({ ...s, lookId: null }));
                    void attempt(api.updateSettings({ activePhotoId: p.id })).then((r) => {
                      if (r.ok) setProfile(r.value);
                    });
                  }}
                  className={cn('relative w-12 shrink-0 border-2', active ? 'border-foreground' : 'border-transparent opacity-70 hover:opacity-100')}
                >
                  <Photo src={photoImage(p)} alt="" className="aspect-[3/4] bg-stage" />
                  {p.status === 'processing' && <span className="shimmer absolute inset-0" aria-label="Still being restyled" />}
                </button>
              );
            })}
          </div>
        )}

        <div
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setDropActive(true);
          }}
          onDragLeave={() => setDropActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDropActive(false);
            const item = byId.get(e.dataTransfer.getData(DRAG_TYPE));
            if (item) add(item);
          }}
          className={cn(
            'relative mx-auto aspect-[2/3] w-full overflow-hidden border-2 bg-stage transition-all duration-200 lg:aspect-auto lg:h-[calc(100vh-400px)] lg:min-h-[440px]',
            dropActive ? 'border-foreground' : 'border-transparent',
          )}
        >
          {stageSrc ? (
            <img key={stageSrc} src={stageSrc} alt={look && !showBefore ? look.title : 'You'} className="animate-reveal h-full w-full object-contain" draggable={false} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
              <UserRound className="size-12 text-muted-foreground" aria-hidden="true" />
              <p className="text-xl font-bold">{loading ? 'Loading…' : 'Start with a full-body photo'}</p>
              {!loading && (
                <Button asChild className="h-11">
                  <Link to="/profile">Add your photo</Link>
                </Button>
              )}
            </div>
          )}

          {me && stageSrc && (!look || showBefore) && !busy && (
            <StudioState status={me.status} error={me.error} onRetry={() => void retryPhoto(me.id)} />
          )}

          {dropActive && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center bg-background/40">
              <p className="bg-card px-4 py-2 text-sm font-semibold shadow-hover">Drop to add to your look</p>
            </div>
          )}

          {busy && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/60 backdrop-blur-[2px]">
              <div className="shimmer absolute inset-0" aria-hidden="true" />
              <Spinner className="size-8" />
              <p className="relative bg-card px-4 py-2 text-sm font-semibold shadow-hover">
                {phase === 'surprise' ? 'Picking a surprise outfit…' : 'Tailoring your look…'}
              </p>
            </div>
          )}

          {celebrate > 0 && !busy && (
            <div key={celebrate} className="pointer-events-none absolute inset-x-0 bottom-20 flex justify-center gap-6" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((n) => (
                <span key={n} className="sparkle" style={{ animationDelay: `${n * 90}ms` }}>
                  <Star className="size-5" />
                </span>
              ))}
            </div>
          )}

          {look && (
            <div role="group" aria-label="Compare" className="absolute bottom-3 left-3 flex border border-border bg-card/95 p-1 backdrop-blur">
              {(['After', 'Before'] as const).map((l) => {
                const active = (l === 'Before') === showBefore;
                return (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setShowBefore(l === 'Before')}
                    className={cn('h-8 px-3.5 text-sm font-medium transition-colors', active ? 'bg-primary text-primary-foreground' : 'text-foreground')}
                  >
                    {l}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <Button
            className="h-14 text-base"
            disabled={busy || !me || outfit.length === 0}
            onClick={() => void generate(selection.itemIds, selection.hairstyleId, 'fitting')}
          >
            {phase === 'generate' ? <Spinner /> : <Sparkles className="size-5" />}
            Try it on
          </Button>
          <Button
            variant="outline"
            className="h-14 text-base"
            disabled={busy || !me || items.length === 0}
            onClick={() => void surprise()}
          >
            {phase === 'surprise' ? <Spinner /> : <Shuffle className="size-5" />}
            Surprise me
          </Button>
        </div>

        {looks.length > 0 && (
          <div className="mt-3 flex items-center justify-center gap-2 text-muted-foreground">
            <button
              type="button"
              aria-label="Previous look"
              disabled={busy || lookIndex >= looks.length - 1}
              onClick={() => {
                const next = looks[lookIndex + 1];
                if (next) showLook(next);
              }}
              className="grid size-10 place-items-center rounded-full hover:bg-muted disabled:opacity-40"
            >
              <ChevronLeft className="size-5" />
            </button>
            <span className="min-w-28 text-center text-sm font-medium">
              {lookIndex >= 0 ? `Look ${looks.length - lookIndex} of ${looks.length}` : `${looks.length} saved look${looks.length === 1 ? '' : 's'}`}
            </span>
            <button
              type="button"
              aria-label="Next look"
              disabled={busy || lookIndex === 0}
              onClick={() => {
                const next = lookIndex < 0 ? looks[looks.length - 1] : looks[lookIndex - 1];
                if (next) showLook(next);
              }}
              className="grid size-10 place-items-center rounded-full hover:bg-muted disabled:opacity-40"
            >
              <ChevronRight className="size-5" />
            </button>
          </div>
        )}
        <div className="mt-1 text-center">
          <StatusLine message={status?.msg ?? null} tone={status?.tone} />
        </div>

        {/* Current pieces */}
        <div className="mt-4">
          <h3 className="text-sm text-muted-foreground">Wearing</h3>
          {outfit.length === 0 ? (
            <p className="mt-1 text-[15px]">Drag pieces onto your photo, or tap them in the wardrobe.</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-3">
              {outfit.map((i) => {
                const locked = selection.lockedItemIds.includes(i.id);
                return (
                  <li key={i.id} className="w-24">
                    <div className="relative">
                      <Photo src={itemImage(i)} alt={i.name} className={cn('aspect-square border-2', locked ? 'border-gold' : 'border-transparent')} />
                      <button
                        type="button"
                        aria-label={`Remove ${i.name}`}
                        onClick={() => setSelection((s) => withoutItem(s, i.id))}
                        className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-card/95 shadow-card"
                      >
                        <X className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-pressed={locked}
                        aria-label={locked ? `Unlock ${i.name}` : `Lock ${i.name}`}
                        onClick={() =>
                          setSelection((s) => ({
                            ...s,
                            lockedItemIds: locked ? s.lockedItemIds.filter((x) => x !== i.id) : [...s.lockedItemIds, i.id],
                          }))
                        }
                        className={cn('absolute bottom-1 left-1 grid size-7 place-items-center rounded-full shadow-card', locked ? 'bg-gold-soft text-gold-ink' : 'bg-card/95 text-muted-foreground')}
                      >
                        {locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                      </button>
                    </div>
                    <p className="mt-1 truncate text-xs">{i.name}</p>
                  </li>
                );
              })}
            </ul>
          )}
          {outfit.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Lock what you love — Surprise Me restyles the rest.</p>}
        </div>
      </section>

      {/* ---------- AI stylist ---------- */}
      <aside aria-label="AI stylist" className="flex flex-col lg:col-start-3 lg:row-start-1">
        <h2 className="flex h-8 items-center text-xl font-bold tracking-[-0.01em]">AI Stylist</h2>
        <Star className="mt-3 size-6" />
        <p className="mt-2 text-lg leading-7" aria-live="polite">
          {tip?.vibe || (outfit.length ? 'Want a second opinion on this look?' : 'Pick a few pieces and I’ll finish the look.')}
        </p>
        <Button variant="outline" className="mt-4 h-11" disabled={tipBusy || items.length === 0} onClick={() => void askStylist()}>
          {tipBusy ? <Spinner /> : <Sparkles className="size-4" />}
          {tip ? 'Ask again' : 'Style this look'}
        </Button>
        <StatusLine message={tipError} tone="error" />

        {tipItems.length > 0 && (
          <div className="mt-4 border-t border-border pt-5">
            <h3 className="text-sm text-muted-foreground">Try adding</h3>
            <ul className="mt-3 flex flex-col gap-4">
              {tipItems.map((i) => (
                <li key={i.id}>
                  <button type="button" className="group block w-full text-left" onClick={() => add(i)} aria-label={`Add ${i.name}`}>
                    <div className="relative">
                      <Photo src={itemImage(i)} alt={i.name} className="aspect-square" imgClassName="transition-transform duration-500 group-hover:scale-105" />
                      <span className="absolute right-2 bottom-2 grid size-9 place-items-center rounded-full bg-card shadow-hover">
                        {selection.itemIds.includes(i.id) ? <Sparkles className="size-4" /> : <Plus className="size-4" />}
                      </span>
                    </div>
                    <p className="mt-2 text-[15px] font-medium">{i.name}</p>
                  </button>
                </li>
              ))}
            </ul>
            {tip?.why && <p className="mt-2 text-[15px] text-muted-foreground">{tip.why}</p>}
          </div>
        )}

        <div className="mt-6 border-t border-border pt-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm text-muted-foreground">Hairstyle</h3>
            {selection.hairstyleId && (
              <button
                type="button"
                aria-pressed={selection.hairLocked}
                aria-label={selection.hairLocked ? 'Unlock hairstyle' : 'Lock hairstyle'}
                onClick={() => setSelection((s) => ({ ...s, hairLocked: !s.hairLocked }))}
                className={cn('grid size-8 place-items-center rounded-full', selection.hairLocked ? 'bg-gold-soft text-gold-ink' : 'text-muted-foreground hover:bg-muted')}
              >
                {selection.hairLocked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
              </button>
            )}
          </div>
          <div className="no-scrollbar mt-3 flex gap-3 overflow-x-auto pb-1">
            <HairOption label="As is" active={!selection.hairstyleId} onClick={() => setSelection((s) => ({ ...s, hairstyleId: null, hairLocked: false, lookId: null }))} />
            {hairstyles.map((h) => (
              <HairOption
                key={h.id}
                label={h.name}
                photoId={h.photos[0]?.id}
                active={selection.hairstyleId === h.id}
                onClick={() => setSelection((s) => ({ ...s, hairstyleId: h.id, lookId: null }))}
              />
            ))}
          </div>
          {hairstyles.length === 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              <Link to="/hair" className="font-semibold text-foreground underline underline-offset-4">
                Add a hairstyle
              </Link>{' '}
              to try it with your outfit.
            </p>
          )}
        </div>

        <div className="mt-6 border-t border-border pt-5">
          <Label htmlFor="occasion" className="text-sm font-normal text-muted-foreground">
            Occasion
          </Label>
          <Input
            id="occasion"
            className="mt-2 h-11"
            value={selection.occasion}
            maxLength={120}
            onChange={(e) => setSelection((s) => ({ ...s, occasion: e.target.value }))}
          />
          <div className="mt-3 flex flex-wrap gap-1.5">
            {OCCASIONS.map((o) => (
              <button
                key={o}
                type="button"
                aria-pressed={selection.occasion === o}
                onClick={() => setSelection((s) => ({ ...s, occasion: o }))}
                className={cn(
                  'h-8 border px-3 text-xs font-medium whitespace-nowrap transition-colors',
                  selection.occasion === o ? 'border-foreground bg-foreground text-background' : 'border-border hover:border-input',
                )}
              >
                {o}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* ---------- Wardrobe ---------- */}
      <section aria-label="Wardrobe" className="lg:col-start-1 lg:row-start-1">
        <div className="flex h-8 items-center justify-between">
          <h2 className="text-xl font-bold tracking-[-0.01em]">Wardrobe</h2>
          <Link to="/wardrobe" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            Manage
          </Link>
        </div>
        {!loading && items.length === 0 ? (
          <div className="mt-4 bg-muted p-6 text-center">
            <p className="font-semibold">No clothes yet</p>
            <Button asChild variant="outline" className="mt-3 h-10">
              <Link to="/wardrobe">Add items</Link>
            </Button>
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-5 lg:max-h-[calc(100vh-300px)] lg:overflow-y-auto lg:pr-1">
            {GROUPS.map((g) => {
              const groupItems = items.filter((i) => g.cats.includes(i.category));
              if (groupItems.length === 0) return null;
              return (
                <div key={g.label}>
                  <h3 className="mb-2 text-[15px] text-muted-foreground">{g.label}</h3>
                  <ul className="no-scrollbar flex gap-3 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
                    {groupItems.map((i) => {
                      const active = selection.itemIds.includes(i.id);
                      return (
                        <li key={i.id} className="relative w-36 shrink-0 lg:w-full">
                          <button
                            type="button"
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData(DRAG_TYPE, i.id);
                              e.dataTransfer.effectAllowed = 'copy';
                            }}
                            onClick={() => (active ? setSelection((s) => withoutItem(s, i.id)) : add(i))}
                            aria-pressed={active}
                            aria-label={`${active ? 'Remove' : 'Add'} ${i.name}`}
                            className="group relative block w-full cursor-grab text-left active:cursor-grabbing"
                          >
                            <Photo
                              src={itemImage(i)}
                              alt=""
                              className={cn('aspect-[3/4] border-2 transition-colors', active ? 'border-foreground' : 'border-transparent')}
                              imgClassName="transition-transform duration-500 group-hover:scale-105"
                            />
                            {active && (
                              <span className="absolute top-2 left-2 bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">Wearing</span>
                            )}
                            <span className="mt-1.5 block truncate text-xs text-muted-foreground lg:sr-only">{i.name}</span>
                          </button>
                          {i.status !== 'ready' && (
                            <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[3/4]">
                              <StudioState status={i.status} error={i.error} onRetry={() => void retryItem(i)} compact />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function HairOption({ label, photoId, active, onClick }: { label: string; photoId?: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn('flex w-16 shrink-0 flex-col items-center gap-1 text-xs', active ? 'font-semibold text-foreground' : 'text-muted-foreground')}
    >
      {photoId ? (
        <Photo src={hairImage(photoId)} alt="" className={cn('size-16 rounded-full border-2', active ? 'border-foreground' : 'border-transparent')} />
      ) : (
        <span className={cn('grid size-16 place-items-center rounded-full border-2 bg-muted', active ? 'border-foreground' : 'border-transparent')}>
          <UserRound className="size-6" aria-hidden="true" />
        </span>
      )}
      <span className="w-full truncate text-center">{label}</span>
    </button>
  );
}

function ProcessingBanner({ items, photos, failed, error }: { items: number; photos: number; failed: number; error: string | null }) {
  const total = items + photos;
  const parts = [
    items ? `${items} wardrobe piece${items === 1 ? '' : 's'}` : '',
    photos ? `${photos} photo${photos === 1 ? '' : 's'} of you` : '',
  ].filter(Boolean);
  return (
    <div role="status" className="border border-border bg-card lg:col-span-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {total > 0 ? (
            <>
              <Spinner className="size-4" />
              <span>
                <span className="font-semibold">Creating studio photos</span> · {parts.join(' and ')} in progress
              </span>
            </>
          ) : (
            <span className="font-semibold">Studio photos</span>
          )}
          {failed > 0 && <span className="text-destructive">· {failed} couldn’t be restyled — tap Retry on the photo</span>}
        </p>
        {total > 0 && <p className="text-xs text-muted-foreground">Usually under a minute each. Keep styling — originals are used until they’re ready.</p>}
      </div>
      {total > 0 && (
        <div className="h-0.5 overflow-hidden bg-muted" aria-hidden="true">
          <div className="progress-indeterminate h-full w-1/3 bg-foreground" />
        </div>
      )}
      {error && <p className="px-4 pb-3 text-sm text-destructive">{error}</p>}
    </div>
  );
}
