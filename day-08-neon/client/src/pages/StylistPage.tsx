import { useState } from 'react';
import { Button, Input, Label, Spinner, Textarea } from '@databricks/appkit-ui/react';
import { Send, Shirt, WandSparkles } from 'lucide-react';
import { PageIntro, Photo, StatusLine } from '../components/bits';
import { useOpenInFittingRoom } from '../lib/look-hooks';
import { api, errorMessage, hairImage, itemImage, type OutfitSuggestion } from '../lib/api';
import { useStore } from '../lib/store-context';
import { cn } from '../lib/utils';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  outfits?: OutfitSuggestion[];
}

const OCCASIONS = ['Christmas party', 'Family dinner', 'New Year’s Eve', 'Work', 'Weekend', 'Wedding guest'];
const SEASONS = ['Winter', 'Spring', 'Summer', 'Autumn'];
const STARTERS = [
  'What should I wear to a cocktail Christmas party?',
  'Which colors suit my wardrobe for the holidays?',
  'Build me a cozy but chic winter brunch look.',
  'What one piece would upgrade my wardrobe most?',
];

export function StylistPage() {
  const { items, hairstyles } = useStore();
  const openInFittingRoom = useOpenInFittingRoom();
  const [occasion, setOccasion] = useState('Christmas party');
  const [season, setSeason] = useState('Winter');
  const [colors, setColors] = useState('');
  const [style, setStyle] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    const next: Message[] = [...messages, { id: crypto.randomUUID(), role: 'user', content }];
    setMessages(next);
    setDraft('');
    setBusy(true);
    setError(null);
    try {
      const r = await api.stylist({
        messages: next.slice(-20).map((m) => ({ role: m.role, content: m.content })),
        preferences: { occasion, season, colors, style },
      });
      setMessages((m) => [...m, { id: crypto.randomUUID(), role: 'assistant', content: r.reply, outfits: r.outfits }]);
      setBusy(false);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const byId = new Map(items.map((i) => [i.id, i]));

  return (
    <div className="animate-fade-up">
      <PageIntro title="AI stylist" subtitle="Personal advice built from your own wardrobe — for any occasion, season or mood." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-8">
        <aside className="flex flex-col gap-5 bg-card p-5 shadow-card lg:self-start" aria-label="Preferences">
          <ChipGroup label="Occasion" options={OCCASIONS} value={occasion} onChange={setOccasion} />
          <ChipGroup label="Season" options={SEASONS} value={season} onChange={setSeason} />
          <div>
            <Label htmlFor="pref-colors" className="mb-1.5 block">
              Favorite colors
            </Label>
            <Input id="pref-colors" className="h-11" placeholder="e.g. emerald, gold, ivory" value={colors} onChange={(e) => setColors(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="pref-style" className="mb-1.5 block">
              Your style
            </Label>
            <Input id="pref-style" className="h-11" placeholder="e.g. minimal, no heels, love velvet" value={style} onChange={(e) => setStyle(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">
            The stylist sees {items.length} wardrobe item{items.length === 1 ? '' : 's'} and {hairstyles.length} hairstyle{hairstyles.length === 1 ? '' : 's'}.
          </p>
        </aside>

        <section aria-label="Conversation" className="flex min-h-[60vh] flex-col bg-card shadow-card">
          <div className="flex flex-1 flex-col gap-4 p-4 sm:p-6" aria-live="polite">
            {messages.length === 0 && (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 py-8 text-center">
                <span className="grid size-14 place-items-center rounded-full bg-gold-soft text-gold-ink">
                  <WandSparkles className="size-6" aria-hidden="true" />
                </span>
                <p className="text-xl font-bold">What are we dressing for?</p>
                <div className="flex max-w-xl flex-wrap justify-center gap-2">
                  {STARTERS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void send(s)}
                      className="border border-border bg-background px-3 py-2 text-sm font-medium transition-colors hover:border-input"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) => (
              <div key={m.id} className={cn('flex flex-col gap-3', m.role === 'user' ? 'items-end' : 'items-start')}>
                <div
                  className={cn(
                    'max-w-[85%] px-4 py-3 text-[15px] leading-6 whitespace-pre-wrap',
                    m.role === 'user' ? 'bg-foreground text-background' : 'bg-muted text-foreground',
                  )}
                >
                  {m.content}
                </div>
                {m.outfits && m.outfits.length > 0 && (
                  <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {m.outfits.map((o) => {
                      const hair = hairstyles.find((h) => h.id === o.hairstyleId);
                      return (
                        <article key={o.title + o.itemIds.join()} className="animate-fade-up bg-background p-3">
                          <div className="flex gap-1.5">
                            {o.itemIds.slice(0, 4).map((id) => (
                              <Photo key={id} src={itemImage(byId.get(id) ?? { id, updated_at: '' })} alt={byId.get(id)?.name ?? ''} className="aspect-[4/5] flex-1" />
                            ))}
                            {hair?.photos[0] && <Photo src={hairImage(hair.photos[0].id)} alt={hair.name} className="aspect-[4/5] flex-1" />}
                          </div>
                          <h3 className="mt-2 font-bold">{o.title}</h3>
                          {o.why && <p className="text-sm text-muted-foreground">{o.why}</p>}
                          <Button
                            className="mt-3 h-10 w-full"
                            onClick={() => openInFittingRoom({ item_ids: o.itemIds, hairstyle_id: o.hairstyleId, occasion })}
                          >
                            <Shirt className="size-4" /> Try it on
                          </Button>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner className="size-4" /> Your stylist is thinking…
              </div>
            )}
            <StatusLine message={error} tone="error" />
          </div>
          <form
            className="flex items-end gap-2 border-t border-border p-3 sm:p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <Label htmlFor="stylist-input" className="sr-only">
              Ask your stylist
            </Label>
            <Textarea
              id="stylist-input"
              className="max-h-40 min-h-11 flex-1 resize-none"
              rows={1}
              placeholder="Ask about outfits, colors, layering…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send(draft);
                }
              }}
            />
            <Button type="submit" className="h-11" disabled={busy || !draft.trim()}>
              <Send className="size-4" /> Ask
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}

function ChipGroup({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-2 text-sm font-semibold">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(value === o ? '' : o)}
            className={cn(
              'h-8 border px-3 text-xs font-semibold whitespace-nowrap transition-colors',
              value === o ? 'border-foreground bg-accent text-accent-foreground' : 'border-border hover:border-input',
            )}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}
