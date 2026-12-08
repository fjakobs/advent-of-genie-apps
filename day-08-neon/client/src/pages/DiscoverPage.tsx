import { useState } from 'react';
import { Button } from '@databricks/appkit-ui/react';
import { Compass, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { PageIntro, Photo } from '../components/bits';
import { HeartButton, LookDialog } from '../components/LookDialog';
import { lookImage } from '../lib/api';
import { useStore } from '../lib/store-context';
import { cn } from '../lib/utils';

export function DiscoverPage() {
  const { looks, loading } = useStore();
  const [filter, setFilter] = useState<'all' | 'liked' | 'surprise'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = looks.filter((l) => (filter === 'liked' ? l.liked : filter === 'surprise' ? l.source === 'surprise' : true));

  return (
    <div className="animate-fade-up">
      <PageIntro title="Discover" subtitle="Every look AI has created for you. Like your favorites, revisit them, or try them again." />
      <div role="group" aria-label="Filter looks" className="mb-6 flex flex-wrap gap-2">
        {(
          [
            ['all', `All looks · ${looks.length}`],
            ['liked', `Liked · ${looks.filter((l) => l.liked).length}`],
            ['surprise', 'Surprise picks'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={filter === v}
            onClick={() => setFilter(v)}
            className={cn(
              'h-9 border px-4 text-sm font-semibold transition-colors duration-150',
              filter === v ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:border-input',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {!loading && shown.length === 0 ? (
        <div className="flex flex-col items-center gap-3 border-2 border-dashed border-input bg-card px-6 py-16 text-center">
          <Compass className="size-10 text-muted-foreground" aria-hidden="true" />
          <p className="text-lg font-semibold">{looks.length === 0 ? 'No looks yet' : 'Nothing here yet'}</p>
          <p className="max-w-sm text-sm text-muted-foreground">Generate an outfit in the fitting room, or let Surprise Me style you.</p>
          <Button asChild className="mt-2 h-11">
            <Link to="/">
              <Sparkles className="size-4" /> Open fitting room
            </Link>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6">
          {shown.map((look) => (
            <figure key={look.id} className="group">
              <div className="relative">
                <button type="button" className="block w-full text-left" onClick={() => setOpenId(look.id)} aria-label={`Open ${look.title || 'look'}`}>
                  <Photo
                    src={lookImage(look.id)}
                    alt={look.title}
                    className="aspect-[2/3]"
                    imgClassName="object-top transition-transform duration-500 group-hover:scale-105"
                  />
                </button>
                <HeartButton look={look} className="absolute top-2 right-2" />
                {look.favorite && (
                  <span className="absolute top-2 left-2 bg-gold-soft px-2 py-0.5 text-xs font-bold text-gold-ink">In lookbook</span>
                )}
              </div>
              <figcaption className="mt-3">
                <p className="text-xs text-muted-foreground">{look.occasion || 'Everyday'}</p>
                <p className="truncate text-sm font-semibold">{look.title || 'Untitled look'}</p>
                <p className="text-sm text-muted-foreground">
                  {look.item_ids.length} piece{look.item_ids.length === 1 ? '' : 's'}
                  {look.hairstyle_id ? ' · hairstyle' : ''}
                </p>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      <LookDialog lookId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
