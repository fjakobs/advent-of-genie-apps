import { useEffect, useState, type ReactNode } from 'react';
import { api, attempt, type Attempt, type Hairstyle, type Item, type Look, type Profile } from './api';
import { EMPTY_SELECTION, StoreContext, type Selection } from './store-context';

type Part = 'profile' | 'items' | 'hairstyles' | 'looks';
const ALL: Part[] = ['profile', 'items', 'hairstyles', 'looks'];

interface Loaded {
  profile?: Profile;
  items?: Item[];
  hairstyles?: Hairstyle[];
  looks?: Look[];
}

async function load(what: Part[]): Promise<Loaded> {
  const [profile, items, hairstyles, looks] = await Promise.all([
    what.includes('profile') ? api.profile() : undefined,
    what.includes('items') ? api.items() : undefined,
    what.includes('hairstyles') ? api.hairstyles() : undefined,
    what.includes('looks') ? api.looks() : undefined,
  ]);
  return { profile, items, hairstyles, looks };
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile>({ background: 'white', activePhotoId: null, photos: [] });
  const [items, setItemsState] = useState<Item[]>([]);
  const [hairstyles, setHairstyles] = useState<Hairstyle[]>([]);
  const [looks, setLooksState] = useState<Look[]>([]);
  const [selection, setSelectionState] = useState<Selection>(EMPTY_SELECTION);

  function apply(r: Attempt<Loaded>) {
    setLoading(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setError(null);
    if (r.value.profile) setProfile(r.value.profile);
    if (r.value.items) setItemsState(r.value.items);
    if (r.value.hairstyles) setHairstyles(r.value.hairstyles);
    if (r.value.looks) setLooksState(r.value.looks);
  }

  async function refresh(what: Part[] = ALL) {
    apply(await attempt(load(what)));
  }

  useEffect(() => {
    void attempt(load(ALL)).then(apply);
  }, []);

  // While photos are being restyled in the background, poll until they finish.
  const processing = items.some((i) => i.status === 'processing') || profile.photos.some((p) => p.status === 'processing');
  useEffect(() => {
    if (!processing) return;
    const t = window.setInterval(() => {
      void attempt(load(['items', 'profile'])).then((r) => {
        if (r.ok) apply(r);
      });
    }, 4000);
    return () => window.clearInterval(t);
  }, [processing]);

  return (
    <StoreContext.Provider
      value={{
        loading,
        error,
        profile,
        items,
        hairstyles,
        looks,
        refresh,
        setLooks: (fn) => setLooksState(fn),
        setItems: (fn) => setItemsState(fn),
        setProfile,
        selection,
        setSelection: (fn) => setSelectionState(fn),
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}
