import { createContext, useContext } from 'react';
import type { BodyPhoto, Hairstyle, Item, Look, Profile } from './api';

export interface Selection {
  itemIds: string[];
  hairstyleId: string | null;
  lockedItemIds: string[];
  hairLocked: boolean;
  occasion: string;
  lookId: string | null;
}

export interface Store {
  loading: boolean;
  error: string | null;
  profile: Profile;
  items: Item[];
  hairstyles: Hairstyle[];
  looks: Look[];
  refresh: (what?: ('profile' | 'items' | 'hairstyles' | 'looks')[]) => Promise<void>;
  setLooks: (fn: (prev: Look[]) => Look[]) => void;
  setItems: (fn: (prev: Item[]) => Item[]) => void;
  setProfile: (p: Profile) => void;
  selection: Selection;
  setSelection: (fn: (prev: Selection) => Selection) => void;
}

export const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used inside DataProvider');
  return s;
}

export const EMPTY_SELECTION: Selection = {
  itemIds: [],
  hairstyleId: null,
  lockedItemIds: [],
  hairLocked: false,
  occasion: 'Christmas party',
  lookId: null,
};

/** Adds an item to the outfit, replacing conflicting pieces (unless locked). */
export function withItem(sel: Selection, item: Item, all: Item[]): Selection {
  if (sel.itemIds.includes(item.id)) return sel;
  const byId = new Map(all.map((i) => [i.id, i]));
  const conflicts = (other: Item): boolean => {
    if (item.category === 'accessory') return false;
    if (other.category === item.category) return true;
    const body = ['top', 'pants', 'skirt'];
    if (item.category === 'dress') return body.includes(other.category);
    if (other.category === 'dress') return body.includes(item.category);
    if ((item.category === 'pants' && other.category === 'skirt') || (item.category === 'skirt' && other.category === 'pants')) return true;
    return false;
  };
  let kept = sel.itemIds.filter((id) => {
    const other = byId.get(id);
    if (!other) return false;
    if (sel.lockedItemIds.includes(id)) return true;
    return !conflicts(other);
  });
  if (item.category === 'accessory') {
    const acc = kept.filter((id) => byId.get(id)?.category === 'accessory' && !sel.lockedItemIds.includes(id));
    if (acc.length >= 3) kept = kept.filter((id) => id !== acc[0]);
  }
  return { ...sel, itemIds: [...kept, item.id], lookId: null };
}

export function withoutItem(sel: Selection, id: string): Selection {
  return {
    ...sel,
    itemIds: sel.itemIds.filter((x) => x !== id),
    lockedItemIds: sel.lockedItemIds.filter((x) => x !== id),
    lookId: null,
  };
}

/** The full-body photo used in the fitting room. */
export function activePhoto(profile: Profile): BodyPhoto | null {
  return profile.photos.find((p) => p.id === profile.activePhotoId) ?? profile.photos[0] ?? null;
}
