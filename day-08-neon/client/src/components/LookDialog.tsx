import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@databricks/appkit-ui/react';
import { BookHeart, Heart, Shirt, Trash2 } from 'lucide-react';
import { hairImage, itemImage, lookImage, type Look } from '../lib/api';
import { useLookActions, useOpenInFittingRoom } from '../lib/look-hooks';
import { useStore } from '../lib/store-context';
import { cn } from '../lib/utils';
import { Photo, StatusLine } from './bits';

export function HeartButton({ look, className }: { look: Look; className?: string }) {
  const { patch } = useLookActions();
  return (
    <button
      type="button"
      aria-pressed={look.liked}
      aria-label={look.liked ? 'Unlike look' : 'Like look'}
      onClick={(e) => {
        e.stopPropagation();
        void patch(look, { liked: !look.liked });
      }}
      className={cn(
        'grid size-10 place-items-center rounded-full bg-card/90 shadow-card backdrop-blur transition-transform duration-150 active:scale-90',
        className,
      )}
    >
      <Heart className={cn('size-5', look.liked ? 'fill-primary text-primary' : 'text-foreground')} />
    </button>
  );
}

export function LookDialog({ lookId, onClose }: { lookId: string | null; onClose: () => void }) {
  const { looks, items, hairstyles } = useStore();
  const look = looks.find((l) => l.id === lookId) ?? null;
  const { patch, remove, error } = useLookActions();
  const open = useOpenInFittingRoom();
  const used = look ? items.filter((i) => look.item_ids.includes(i.id)) : [];
  const hair = look ? hairstyles.find((h) => h.id === look.hairstyle_id) : undefined;
  const missing = look ? look.item_ids.length - used.length : 0;

  return (
    <Dialog open={look !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[900px] overflow-y-auto p-0 sm:max-w-[900px]">
        {look && (
          <div className="grid grid-cols-1 md:grid-cols-[1.1fr_1fr]">
            <div className="relative bg-muted">
              <img src={lookImage(look.id)} alt={look.title} className="animate-reveal h-full max-h-[70vh] w-full object-contain md:max-h-[85vh]" />
            </div>
            <div className="flex flex-col gap-5 p-6">
              <DialogHeader>
                <DialogTitle className="text-2xl tracking-[-0.02em]">{look.title || 'Untitled look'}</DialogTitle>
                <DialogDescription>
                  {look.occasion || 'Everyday'} · {new Date(look.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </DialogDescription>
              </DialogHeader>
              <div>
                <p className="mb-2 text-sm font-semibold">In this look</p>
                <div className="flex flex-wrap gap-2">
                  {used.map((i) => (
                    <figure key={i.id} className="w-20">
                      <Photo src={itemImage(i)} alt={i.name} className="aspect-[4/5]" />
                      <figcaption className="mt-1 truncate text-xs">{i.name}</figcaption>
                    </figure>
                  ))}
                  {hair?.photos[0] && (
                    <figure className="w-20">
                      <Photo src={hairImage(hair.photos[0].id)} alt={hair.name} className="aspect-[4/5]" />
                      <figcaption className="mt-1 truncate text-xs">{hair.name}</figcaption>
                    </figure>
                  )}
                </div>
                {missing > 0 && <p className="mt-2 text-xs text-muted-foreground">{missing} item(s) were removed from your wardrobe.</p>}
              </div>
              <div className="mt-auto flex flex-col gap-2">
                <Button className="h-11" variant={look.favorite ? 'secondary' : 'default'} onClick={() => void patch(look, { favorite: !look.favorite })}>
                  <BookHeart className="size-4" /> {look.favorite ? 'Saved to lookbook' : 'Save to lookbook'}
                </Button>
                <div className="flex gap-2">
                  <Button className="h-11 flex-1" variant="outline" onClick={() => void patch(look, { liked: !look.liked })} aria-pressed={look.liked}>
                    <Heart className={cn('size-4', look.liked && 'fill-primary text-primary')} /> {look.liked ? 'Liked' : 'Like'}
                  </Button>
                  <Button className="h-11 flex-1" variant="outline" disabled={used.length === 0} onClick={() => open(look)}>
                    <Shirt className="size-4" /> Try again
                  </Button>
                </div>
                <Button
                  variant="ghost"
                  className="h-11 text-destructive"
                  onClick={() => {
                    void remove(look);
                    onClose();
                  }}
                >
                  <Trash2 className="size-4" /> Delete look
                </Button>
                <StatusLine message={error} tone="error" />
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
