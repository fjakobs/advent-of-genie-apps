import { Button, Input, Label, Skeleton } from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { AlertCircle, ArrowLeft, BookOpen, Loader2, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { EMPTY_SPEC, accommodationEstimate, type PropertySnapshot } from '../../../shared/travel';
import { Photo } from '@/components/Photo';
import { Reasons, SaveButton } from '@/components/PropertyCard';
import { api } from '@/lib/api';
import { money, plural, rating } from '@/lib/format';
import { propertyGallery } from '@/lib/photos';
import { useSearch } from '@/lib/search';

const Amenity = z.object({ name: z.string(), category: z.string().optional() });
/** JSON columns may arrive already parsed or as text. */
const parseList = <T,>(raw: unknown, schema: z.ZodType<T>): T[] => {
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch { return []; }
  }
  const parsed = z.array(z.unknown()).safeParse(value);
  return parsed.success ? parsed.data.flatMap((x) => { const r = schema.safeParse(x); return r.success ? [r.data] : []; }) : [];
};

/** Warehouse numbers can arrive as strings; normalise before arithmetic. */
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

const FACT_TYPE_LABEL: Record<string, string> = {
  attraction: 'Places to see',
  activity: 'Things to do',
  seasonal: 'The season',
  festive: 'Festive traditions',
};

function DestinationGuide({ destination }: { destination: string }) {
  const { data, loading, error } = useAnalyticsQuery('destination_facts', { destination: sql.string(destination) });
  const m = new Map<string, NonNullable<typeof data>>();
  for (const f of data ?? []) m.set(f.fact_type, [...(m.get(f.fact_type) ?? []), f]);
  const groups = [...m.entries()];
  if (error) return <p className="text-sm text-muted-foreground">The destination guide could not be loaded.</p>;
  if (loading || !data) return <Skeleton className="h-64 rounded-2xl" />;
  if (data.length === 0) return <p className="text-sm text-muted-foreground">Our guide for {destination} has no verified highlights yet.</p>;
  return (
    <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
      {groups.map(([type, facts]) => (
        <div key={type}>
          <h3 className="mb-3 font-medium">{FACT_TYPE_LABEL[type] ?? type}</h3>
          <ul className="space-y-4">
            {facts.slice(0, 4).map((f) => (
              <li key={`${f.name}-${f.evidence_quote.slice(0, 20)}`}>
                <p className="text-[15px] font-medium">{f.name}</p>
                <p className="mt-1 border-l-2 border-gold pl-3 text-sm italic leading-relaxed text-muted-foreground">“{f.evidence_quote}”</p>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const intIn = (v: string, min: number, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};

export function StayPage() {
  const { id } = useParams();
  const propertyId = Number(id);
  const valid = Number.isInteger(propertyId) && propertyId > 0;
  const search = useSearch();
  const navigate = useNavigate();
  const { data, loading, error } = useAnalyticsQuery('property_detail', { property_id: sql.int(valid ? propertyId : 0) });
  const raw = data?.[0];
  const p = raw
    ? {
        ...raw,
        property_id: num(raw.property_id), price: num(raw.price), max_guests: num(raw.max_guests), bedrooms: num(raw.bedrooms),
        bathrooms: num(raw.bathrooms), review_count: num(raw.review_count), avg_rating: num(raw.avg_rating), reviews_4plus: num(raw.reviews_4plus),
      }
    : undefined;
  const match = search.results.find((r) => r.propertyId === propertyId);

  const [travellers, setTravellers] = useState(String(search.spec.travellers ?? 2));
  const [nights, setNights] = useState(String(search.spec.nights ?? 7));
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [narrative, setNarrative] = useState<string | null>(null);

  const query = search.messages.join(' / ');
  const spec = search.spec;
  useEffect(() => {
    if (!valid || !query) return;
    let live = true;
    api.matchNarrative({ query, spec, propertyId }).then((r) => { if (live) setNarrative(r.text); }).catch(() => undefined);
    return () => { live = false; };
  }, [propertyId, query, valid, spec]);

  if (!valid) return <Missing />;
  if (error) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-16 sm:px-8" role="alert">
        <p className="flex items-center gap-2"><AlertCircle className="size-5 text-destructive" aria-hidden="true" />This stay could not be loaded. Please try again.</p>
      </div>
    );
  }
  if (loading || !data) {
    return (
      <div className="mx-auto max-w-[1200px] space-y-6 px-4 py-10 sm:px-8" aria-busy="true">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-[420px] rounded-2xl" />
      </div>
    );
  }
  if (!p) return <Missing />;

  const amenities = parseList(p.amenities_json, Amenity);
  const describedOnly = parseList(p.described_only_json, z.string());
  const gallery = propertyGallery({ destination: p.destination, propertyType: p.property_type, features: [...amenities.map((a) => a.name), ...describedOnly] });
  const t = intIn(travellers, 1, 30);
  const n = intIn(nights, 1, 60);
  const est = accommodationEstimate(p.price, n, t);
  const tooMany = t > p.max_guests;
  const snapshot: PropertySnapshot = {
    propertyId: p.property_id, title: p.title, destination: p.destination, country: p.country,
    propertyType: p.property_type, price: p.price, maxGuests: p.max_guests, bedrooms: p.bedrooms,
  };

  const createBrochure = async () => {
    setCreating(true);
    setCreateError(null);
    const body = {
      title: `${p.destination} escape`,
      query: query || `A winter holiday at ${p.title}`,
      spec: search.messages.length ? search.spec : EMPTY_SPEC,
      property: snapshot,
      trip: { travellers: t, nights: n, season: search.spec.season ?? 'after Christmas' },
    };
    await api.createPlan(body).then(
      ({ plan }) => void navigate(`/holiday/${plan.id}`),
      (err: unknown) => {
        setCreateError(err instanceof Error ? err.message : 'Could not create the holiday');
        setCreating(false);
      },
    );
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-8">
      {search.status === 'ready' && (
        <Button variant="link" className="mb-4 h-auto px-0 text-muted-foreground" asChild>
          <Link to="/search"><ArrowLeft className="size-4" aria-hidden="true" />Back to your shortlist</Link>
        </Button>
      )}

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-gold-ink">{p.destination}, {p.state_or_province ? `${p.state_or_province}, ` : ''}{p.country}</p>
          <h1 className="display mt-1 text-4xl text-balance sm:text-5xl">{p.title}</h1>
          <p className="mt-2 text-muted-foreground">
            {p.property_type} · Sleeps {p.max_guests} · {plural(p.bedrooms, 'bedroom')} · {plural(p.bathrooms, 'bathroom')} · {rating(p.avg_rating, p.review_count)}
          </p>
        </div>
        <SaveButton snapshot={snapshot} />
      </header>

      <section aria-label="Photographs" className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-4 md:grid-rows-2">
        {gallery.map((g, i) => (
          <Photo key={g.src} photo={g} eager={i === 0} className={`rounded-2xl ${i === 0 ? 'aspect-[4/3] md:col-span-2 md:row-span-2 md:aspect-auto md:min-h-[440px]' : 'aspect-[4/3] md:aspect-auto md:min-h-[214px]'} ${i >= 3 ? 'md:col-span-2' : ''}`} />
        ))}
      </section>

      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-12">
        <div className="space-y-10 lg:col-span-7">
          {(match || narrative) && (
            <section aria-labelledby="why">
              <h2 id="why" className="display text-2xl sm:text-3xl">Why it suits your escape</h2>
              {narrative && (
                <p className="mt-3 flex gap-2 text-pretty leading-relaxed">
                  <Sparkles className="mt-1 size-4 flex-none text-gold-ink" aria-label="Written by AI from the listing" />
                  {narrative}
                </p>
              )}
              {match && <div className="mt-4"><Reasons reasons={match.reasons} /></div>}
            </section>
          )}

          <section aria-labelledby="about">
            <h2 id="about" className="display text-2xl sm:text-3xl">About this stay</h2>
            {p.marketing_description && (
              <p className="mt-3 text-pretty text-lg leading-relaxed">
                {p.marketing_description}
                {p.marketing_source === 'ai' && <span className="ml-2 text-xs text-muted-foreground">Rewritten by AI from the listing</span>}
              </p>
            )}
            {p.description && (
              <details className="mt-3 text-sm text-muted-foreground">
                <summary className="cursor-pointer">Original listing description</summary>
                <p className="mt-2 leading-relaxed">{p.description}</p>
              </details>
            )}
          </section>

          <section aria-labelledby="amenities">
            <h2 id="amenities" className="display text-2xl sm:text-3xl">Amenities</h2>
            <ul className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
              {amenities.map((a) => (
                <li key={a.name} className="flex justify-between gap-3 border-b border-border py-2 text-[15px]">
                  {a.name}<span className="text-xs text-muted-foreground">Listed</span>
                </li>
              ))}
              {describedOnly.map((d) => (
                <li key={d} className="flex justify-between gap-3 border-b border-border py-2 text-[15px]">
                  {d}<span className="text-xs text-gold-ink">Found in description</span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="reviews">
            <h2 id="reviews" className="display text-2xl sm:text-3xl">Reviews</h2>
            {p.review_count > 0 ? (
              <p className="mt-3 text-[15px] leading-relaxed">
                Rated <strong className="font-medium">{p.avg_rating.toFixed(2)}</strong> out of 5 across {plural(p.review_count, 'review')}
                {p.reviews_4plus > 0 ? `, ${p.reviews_4plus} of them 4 stars or higher` : ''}.
                <span className="block text-sm text-muted-foreground">Review comments in the catalogue are generic, so we show ratings only.</span>
              </p>
            ) : (
              <p className="mt-3 text-muted-foreground">No reviews yet.</p>
            )}
          </section>
        </div>

        <aside className="lg:col-span-5">
          <div className="space-y-5 rounded-2xl border border-border bg-card p-6 lg:sticky lg:top-24">
            <div>
              <p><span className="text-3xl font-medium">{money(p.price, true)}</span><span className="text-muted-foreground"> a night</span></p>
              <p className="text-sm text-muted-foreground">Listed base price</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="travellers" className="mb-1.5 block text-sm">Travellers</Label>
                <Input id="travellers" type="number" inputMode="numeric" min={1} max={30} value={travellers} onChange={(e) => setTravellers(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="nights" className="mb-1.5 block text-sm">Nights</Label>
                <Input id="nights" type="number" inputMode="numeric" min={1} max={60} value={nights} onChange={(e) => setNights(e.target.value)} />
              </div>
            </div>
            {tooMany && <p className="text-sm text-destructive">This stay sleeps {p.max_guests}, fewer than {t} travellers.</p>}
            <dl className="space-y-2 border-t border-border pt-4 text-[15px]" aria-live="polite">
              <div className="flex justify-between"><dt className="text-muted-foreground">{money(p.price, true)} × {plural(n, 'night')}</dt><dd>{money(est.total, true)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">Per traveller ({t})</dt><dd>{money(est.perTraveller, true)}</dd></div>
              <div className="flex justify-between border-t border-border pt-2 font-medium"><dt>Accommodation total</dt><dd>{money(est.total, true)}</dd></div>
            </dl>
            <p className="text-xs text-muted-foreground">Accommodation only, from the listed base price. Taxes, fees, travel and activities are not included.</p>
            <Button size="lg" className="w-full" onClick={() => void createBrochure()} disabled={creating || tooMany}>
              {creating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <BookOpen className="size-4" aria-hidden="true" />}
              Create my holiday brochure
            </Button>
            {createError && <p className="text-sm text-destructive" role="alert">{createError}</p>}
          </div>
        </aside>
      </div>

      <section aria-labelledby="guide" className="mt-16 border-t border-border pt-10">
        <h2 id="guide" className="display text-3xl sm:text-4xl">From our {p.destination} guide</h2>
        <p className="mb-8 mt-2 text-muted-foreground">Every highlight below is quoted directly from the destination guide.</p>
        <DestinationGuide destination={p.destination} />
      </section>
    </div>
  );
}

function Missing() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-24 sm:px-8">
      <h1 className="display text-4xl">We couldn’t find that stay</h1>
      <p className="mt-4"><Link className="underline underline-offset-4" to="/">Plan a new escape</Link></p>
    </div>
  );
}
