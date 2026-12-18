import { Button } from '@databricks/appkit-ui/react';
import { Check, Heart, Quote, Sparkle } from 'lucide-react';
import { Link } from 'react-router';
import type { MatchReason, PropertyResult, PropertySnapshot } from '../../../shared/travel';
import { money, plural, rating } from '@/lib/format';
import { destinationPhoto } from '@/lib/photos';
import { useSaved } from '@/lib/saved';
import { Photo } from './Photo';

export const SOURCE_LABEL: Record<MatchReason['source'], string> = {
  listing: 'Listing',
  amenities: 'Amenities',
  description: 'Description',
  ai_description: 'AI-read description',
  guide: 'Destination guide',
  reviews: 'Reviews',
};

export const snapshotOf = (p: PropertyResult): PropertySnapshot => ({
  propertyId: p.propertyId,
  title: p.title,
  destination: p.destination,
  country: p.country,
  propertyType: p.propertyType,
  price: p.price,
  maxGuests: p.maxGuests,
  bedrooms: p.bedrooms,
});

export function SaveButton({ snapshot, compact = false }: { snapshot: PropertySnapshot; compact?: boolean }) {
  const { isSaved, toggle, pending, available } = useSaved();
  if (!available) return null;
  const saved = isSaved(snapshot.propertyId);
  return (
    <Button
      type="button"
      variant="ghost"
      size={compact ? 'icon' : 'sm'}
      aria-pressed={saved}
      aria-label={saved ? `Remove ${snapshot.title} from saved stays` : `Save ${snapshot.title}`}
      disabled={pending.has(snapshot.propertyId)}
      onClick={() => void toggle(snapshot)}
    >
      <Heart className={`size-4 ${saved ? 'fill-primary text-primary' : ''}`} aria-hidden="true" />
      {!compact && (saved ? 'Saved' : 'Save')}
    </Button>
  );
}

export function Reasons({ reasons, limit }: { reasons: MatchReason[]; limit?: number }) {
  const shown = limit ? reasons.slice(0, limit) : reasons;
  if (shown.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {shown.map((r) => (
        <li key={`${r.kind}-${r.text}`} className="flex gap-2 text-sm leading-snug">
          {r.kind === 'requirement' ? (
            <Check className="mt-0.5 size-4 flex-none text-primary" aria-label="Meets your requirement" />
          ) : (
            <Sparkle className="mt-0.5 size-4 flex-none text-gold-ink" aria-label="Matches a preference" />
          )}
          <span>
            {r.text}
            <span className="ml-1.5 text-xs text-muted-foreground">{SOURCE_LABEL[r.source]}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Facts({ p }: { p: PropertyResult }) {
  return (
    <p className="text-sm text-muted-foreground">
      {p.propertyType} · Sleeps {p.maxGuests} · {plural(p.bedrooms, 'bedroom')} · {rating(p.avgRating, p.reviewCount)}
    </p>
  );
}

/** The lead result: a wide editorial spread. */
export function FeaturedCard({ p }: { p: PropertyResult }) {
  const quote = p.evidence[0];
  return (
    <article className="group grid grid-cols-1 overflow-hidden rounded-2xl border border-border bg-card lg:grid-cols-12">
      <Link to={`/stay/${p.propertyId}`} className="relative block lg:col-span-7" aria-label={`View ${p.title}`}>
        <Photo photo={destinationPhoto(p.destination, p.propertyType)} className="aspect-[4/3] h-full w-full lg:aspect-auto lg:min-h-[460px]" eager />
        <span className="absolute bottom-4 left-4 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">
          Best match
        </span>
      </Link>
      <div className="flex flex-col gap-5 p-6 sm:p-8 lg:col-span-5">
        <div>
          <p className="text-sm text-gold-ink">{p.destination}, {p.country}</p>
          <h2 className="display mt-1 text-3xl text-balance sm:text-4xl">
            <Link to={`/stay/${p.propertyId}`} className="hover:underline focus-visible:outline-2 focus-visible:outline-ring">{p.title}</Link>
          </h2>
          <div className="mt-2"><Facts p={p} /></div>
        </div>
        {p.marketingDescription && <p className="text-pretty text-[15px] leading-relaxed">{p.marketingDescription}</p>}
        <div>
          <h3 className="mb-2 text-sm font-semibold">Why it matches</h3>
          <Reasons reasons={p.reasons} limit={6} />
        </div>
        {quote && (
          <blockquote className="border-l-2 border-gold pl-4 text-sm italic leading-relaxed text-muted-foreground">
            <Quote className="mb-1 size-3.5 text-gold" aria-hidden="true" />“{quote.quote}”
            <footer className="mt-1 not-italic text-xs">{quote.label}</footer>
          </blockquote>
        )}
        <div className="mt-auto flex flex-wrap items-end justify-between gap-3 border-t border-border pt-5">
          <p>
            <span className="text-2xl font-medium">{money(p.price, true)}</span>
            <span className="text-sm text-muted-foreground"> a night</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <SaveButton snapshot={snapshotOf(p)} />
            <Button asChild>
              <Link to={`/stay/${p.propertyId}`}>View this stay</Link>
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}

/** Standard result card. */
export function PropertyCard({ p, tall = false }: { p: PropertyResult; tall?: boolean }) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
      <Link to={`/stay/${p.propertyId}`} className="relative block" aria-label={`View ${p.title}`}>
        <Photo photo={destinationPhoto(p.destination, p.propertyType)} className={tall ? 'aspect-[4/5]' : 'aspect-[3/2]'} />
        <div className="photo-scrim absolute inset-0" aria-hidden="true" />
        <p className="absolute bottom-3 left-4 right-4 text-sm font-medium text-on-photo">{p.destination}, {p.country}</p>
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div>
          <h3 className="text-lg font-medium leading-snug">
            <Link to={`/stay/${p.propertyId}`} className="hover:underline focus-visible:outline-2 focus-visible:outline-ring">{p.title}</Link>
          </h3>
          <Facts p={p} />
        </div>
        <Reasons reasons={p.reasons} limit={4} />
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3">
          <p>
            <span className="font-medium">{money(p.price, true)}</span>
            <span className="text-sm text-muted-foreground"> a night</span>
          </p>
          <SaveButton snapshot={snapshotOf(p)} compact />
        </div>
      </div>
    </article>
  );
}
