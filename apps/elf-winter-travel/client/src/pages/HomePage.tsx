import { Button, Skeleton } from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { Link, useNavigate } from 'react-router';
import { Composer, EXAMPLES } from '@/components/Composer';
import { Photo } from '@/components/Photo';
import { money, rating } from '@/lib/format';
import { HERO, destinationPhoto, photo } from '@/lib/photos';
import { useSearch } from '@/lib/search';

const COLLECTIONS = [
  {
    key: 'snow',
    title: 'Snowbound hideaways',
    blurb: 'Lodges and chalets in proper winter, from Zermatt to Whistler.',
    photo: photo('hot-tub-snow', 'Illustrative hot tub steaming in fresh snow'),
    query: 'A cosy snowy mountain lodge with a fireplace or hot tub for a well-earned rest.',
  },
  {
    key: 'festive',
    title: 'Festive cities',
    blurb: 'Christmas markets, historic quarters and the last of the lights.',
    photo: photo('alpine-christmas-market', 'Illustrative Christmas market at dusk'),
    query: 'A festive city break with Christmas markets and historic places to explore.',
  },
  {
    key: 'warm',
    title: 'Winter sun',
    blurb: 'Beaches, spas and long lunches, far from the North Pole.',
    photo: photo('beach-sunset', 'Illustrative tropical beach at sunset'),
    query: "We're tired of snow. Somewhere warm with a beach and a spa to relax after Christmas.",
  },
] as const;

const COLLECTION_TITLE: Record<string, string> = { snow: 'Snowbound', festive: 'Festive', warm: 'Winter sun' };

function CuratedStays() {
  const { data, loading, error } = useAnalyticsQuery('curated_stays', { per_collection: sql.int(4) });
  if (error) return null;
  return (
    <section aria-labelledby="curated" className="mx-auto max-w-[1200px] px-4 py-16 sm:px-8">
      <div className="mb-8 max-w-2xl">
        <h2 id="curated" className="display text-3xl sm:text-4xl">Our agents’ current favourites</h2>
        <p className="mt-3 text-muted-foreground">
          The best-reviewed stay in each destination, with a line from the destination guide that explains why it belongs on the list.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {loading || !data
          ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-80 rounded-2xl" />)
          : data.slice(0, 8).map((s) => (
              <Link
                key={`${s.collection}-${s.property_id}`}
                to={`/stay/${s.property_id}`}
                className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Photo photo={destinationPhoto(s.destination, s.property_type)} className="aspect-[4/3]" />
                <div className="flex flex-1 flex-col gap-2 p-5">
                  <p className="text-xs font-medium text-gold-ink">{COLLECTION_TITLE[s.collection] ?? s.collection} · {s.destination}</p>
                  <h3 className="font-medium leading-snug group-hover:underline">{s.title}</h3>
                  <p className="line-clamp-3 text-sm italic text-muted-foreground">“{s.quote}”</p>
                  <p className="mt-auto pt-2 text-sm">
                    <span className="font-medium">{money(Number(s.price), true)}</span>
                    <span className="text-muted-foreground"> a night · {rating(Number(s.avg_rating), Number(s.review_count))}</span>
                  </p>
                </div>
              </Link>
            ))}
      </div>
    </section>
  );
}

export function HomePage() {
  const search = useSearch();
  const navigate = useNavigate();
  const busy = search.status === 'interpreting' || search.status === 'searching';

  const go = (text: string) => {
    void search.start(text);
    void navigate('/search');
  };

  return (
    <>
      <section className="relative isolate min-h-[640px] overflow-hidden lg:min-h-[82vh]">
        <Photo photo={HERO} className="absolute inset-0 -z-10" eager zoom label={false} />
        <div className="photo-scrim-full absolute inset-0 -z-10" aria-hidden="true" />
        <div className="mx-auto flex h-full min-h-[640px] max-w-[1200px] flex-col justify-end px-4 pb-10 pt-24 sm:px-8 lg:min-h-[82vh] lg:pb-14">
          <div className="rise-in max-w-3xl text-on-photo">
            <h1 className="display text-5xl text-balance sm:text-6xl lg:text-7xl">Elf Winter Travel Agency</h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-pretty opacity-90 sm:text-xl">
              The presents are delivered. Tell us the escape you’ve earned and we’ll find the stay, then write you a holiday brochure.
            </p>
          </div>
          <div className="rise-in mt-8 rounded-2xl border border-border bg-card/95 p-5 text-card-foreground shadow-xl backdrop-blur sm:p-7" style={{ animationDelay: '150ms' }}>
            <Composer
              onSubmit={go}
              busy={busy}
              label="Describe your escape"
              placeholder="Four of us, a snowy lodge with a fireplace, under $300 a night…"
              submitLabel="Find my escape"
            />
            <div className="mt-4 flex flex-wrap gap-2" aria-label="Example requests">
              {EXAMPLES.map((e) => (
                <Button key={e.label} type="button" variant="outline" size="sm" className="rounded-full" onClick={() => go(e.text)} disabled={busy}>
                  {e.label}
                </Button>
              ))}
            </div>
          </div>
          <p className="mt-3 text-xs text-on-photo opacity-75">Illustrative photography</p>
        </div>
      </section>

      <section aria-labelledby="collections" className="mx-auto max-w-[1200px] px-4 pt-16 sm:px-8">
        <h2 id="collections" className="display text-3xl sm:text-4xl">Three ways to spend the new year</h2>
        <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
          {COLLECTIONS.map((c, i) => (
            <button
              key={c.key}
              type="button"
              onClick={() => go(c.query)}
              disabled={busy}
              className={`group relative overflow-hidden rounded-2xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${i === 0 ? 'md:row-span-1' : ''}`}
            >
              <Photo photo={c.photo} className="aspect-[4/5] md:aspect-[3/4]" />
              <div className="photo-scrim absolute inset-0" aria-hidden="true" />
              <div className="absolute inset-x-0 bottom-0 p-6 text-on-photo">
                <h3 className="display text-3xl">{c.title}</h3>
                <p className="mt-2 text-sm leading-relaxed opacity-90">{c.blurb}</p>
                <span className="mt-4 inline-block border-b border-on-photo/60 pb-0.5 text-sm">Show me these stays</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <CuratedStays />
    </>
  );
}
