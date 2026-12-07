import { useState } from 'react';
import { Button } from '@databricks/appkit-ui/react';
import { BookHeart, Compass } from 'lucide-react';
import { Link } from 'react-router';
import { PageIntro, Photo } from '../components/bits';
import { LookDialog } from '../components/LookDialog';
import { hairImage, itemImage, lookImage } from '../lib/api';
import { useStore } from '../lib/store-context';

export function LookbookPage() {
  const { looks, items, hairstyles, loading } = useStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const favorites = looks.filter((l) => l.favorite);

  return (
    <div className="animate-fade-up">
      <PageIntro title="Lookbook" subtitle="Your saved outfits — clothes, hair and all — ready for the next party." />
      {!loading && favorites.length === 0 ? (
        <div className="flex flex-col items-center gap-3 border-2 border-dashed border-input bg-card px-6 py-16 text-center">
          <BookHeart className="size-10 text-muted-foreground" aria-hidden="true" />
          <p className="text-lg font-semibold">Your lookbook is empty</p>
          <p className="max-w-sm text-sm text-muted-foreground">Save a look from the fitting room or Discover to keep it here.</p>
          <Button asChild variant="outline" className="mt-2 h-11">
            <Link to="/discover">
              <Compass className="size-4" /> Browse your looks
            </Link>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {favorites.map((look) => {
            const used = items.filter((i) => look.item_ids.includes(i.id));
            const hair = hairstyles.find((h) => h.id === look.hairstyle_id);
            return (
              <article key={look.id} className="group">
                <button type="button" className="block w-full text-left" onClick={() => setOpenId(look.id)} aria-label={`Open ${look.title}`}>
                  <Photo src={lookImage(look.id)} alt={look.title} className="aspect-[4/5]" imgClassName="object-top transition-transform duration-500 group-hover:scale-105" />
                </button>
                <div className="pt-3">
                  <h3 className="truncate text-xl font-bold tracking-[-0.01em]">{look.title || 'Untitled look'}</h3>
                  <p className="text-sm text-muted-foreground">{look.occasion || 'Everyday'}</p>
                  <div className="mt-3 flex gap-1.5">
                    {used.slice(0, 5).map((i) => (
                      <Photo key={i.id} src={itemImage(i)} alt={i.name} className="h-14 w-11" />
                    ))}
                    {hair?.photos[0] && <Photo src={hairImage(hair.photos[0].id)} alt={hair.name} className="h-14 w-11" />}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <LookDialog lookId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
