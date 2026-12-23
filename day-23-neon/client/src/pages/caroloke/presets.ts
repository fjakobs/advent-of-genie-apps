/**
 * Presets: reusable recipes (style, part levels, singing-rhythm lock) that can be tried on any song.
 * A preset never carries lyrics, melody, chords, timings or chat; those always come from the song.
 * Built-ins are fixed; the singer's own presets live in this browser's storage.
 */
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import type { CarolokeEngine } from '@/music/audio/engine';
import type { Arrangement, Seat } from '@/music/arrangement/arrange';
import { STYLES, STYLE_IDS, type StyleId } from '../../../../shared/compose/styles';
import type { ComposeVersion } from './useCompose';

export const SLEEVES = [
  'first-snow',
  'island-christmas',
  'vienna-lights',
  'rio-bells',
  'steel-and-snow',
  'bells',
  'chapel',
  'ships',
  'star',
  'tree',
  'midnight-jazz',
  'pixel-christmas',
  'sugar-plum',
  'candlelight',
  'velvet-lounge',
] as const;
export type Sleeve = (typeof SLEEVES)[number];
export const sleeveSrc = (s: string) => `/art/covers/${s}.webp`;

const SEAT = z.enum(['guide', 'piano', 'bass', 'glock', 'drum', 'lead', 'rhythm', 'hand']);
const STYLE = z.enum(STYLE_IDS);

const PresetSchema = z.object({
  id: z.string(),
  version: z.literal(1),
  name: z.string().min(1).max(60),
  art: z.string(),
  style: STYLE,
  /** Part levels 0–1 by seat; seats a song doesn't have are skipped. */
  levels: z.partialRecord(SEAT, z.number().min(0).max(1)),
  keepRhythm: z.boolean(),
  updatedAt: z.number(),
});
export type Preset = z.infer<typeof PresetSchema> & { builtIn?: boolean };

export const SEAT_LIST: Seat[] = SEAT.options;

function builtIn(art: string, name: string, style: StyleId): Preset {
  return { id: `b-${art}`, version: 1, name, art, style, levels: {}, keepRhythm: false, updatedAt: 0, builtIn: true };
}
/** Only presets whose style the arranger can play. */
export const BUILT_INS: Preset[] = [
  builtIn('first-snow', 'First Snow', 'kpop'),
  builtIn('island-christmas', 'Island Christmas', 'reggae'),
  builtIn('vienna-lights', 'Vienna Lights', 'waltz'),
  builtIn('rio-bells', 'Rio Bells', 'samba'),
  builtIn('steel-and-snow', 'Steel & Snow', 'calypso'),
  builtIn('midnight-jazz', 'Midnight Jazz', 'jazz'),
  builtIn('pixel-christmas', '8-Bit Christmas', 'chip'),
  builtIn('chapel', 'Cathedral Carols', 'cathedral'),
  builtIn('bells', 'Brass & Bells', 'brass'),
  builtIn('star', 'Silent Night Harp', 'harp'),
  builtIn('tree', 'Fireside Folk', 'fireside'),
  builtIn('ships', 'Three Ships Shanty', 'shanty'),
  builtIn('sugar-plum', 'Sugar Plum Pizzicato', 'pizzicato'),
  builtIn('candlelight', 'Candlelight Choir', 'candlelight'),
  builtIn('velvet-lounge', 'Velvet Lounge', 'lounge'),
];

const StoreSchema = z.object({ mine: z.array(PresetSchema), favorites: z.array(z.string()) });
type Store = z.infer<typeof StoreSchema>;
const KEY = 'caroloke.presets.v1';

function read(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? StoreSchema.safeParse(JSON.parse(raw)) : null;
    if (parsed?.success) return parsed.data;
  } catch {
    /* unreadable storage starts empty */
  }
  return { mine: [], favorites: [] };
}

let store: Store = read();
const subs = new Set<() => void>();
function write(next: Store) {
  store = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked: keep in memory for this visit */
  }
  subs.forEach((f) => f());
}

export const presetStore = {
  subscribe: (f: () => void) => {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  },
  get: () => store,
  /** Insert or replace by id. */
  put: (p: Preset) => {
    const clean: Preset = { ...p, builtIn: undefined, updatedAt: Date.now() };
    delete clean.builtIn;
    const mine = store.mine.some((x) => x.id === p.id) ? store.mine.map((x) => (x.id === p.id ? clean : x)) : [clean, ...store.mine];
    write({ ...store, mine });
  },
  remove: (id: string) => {
    write({ mine: store.mine.filter((x) => x.id !== id), favorites: store.favorites.filter((f) => f !== id) });
  },
  restore: (p: Preset, favorite: boolean) => {
    write({ mine: [p, ...store.mine], favorites: favorite ? [...store.favorites, p.id] : store.favorites });
  },
  toggleFavorite: (id: string) => {
    const on = store.favorites.includes(id);
    write({ ...store, favorites: on ? store.favorites.filter((f) => f !== id) : [...store.favorites, id] });
  },
};

export function usePresets() {
  return useSyncExternalStore(presetStore.subscribe, presetStore.get);
}

export const newPresetId = () => `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** The style a take was made with, when it came from a style shortcut or preset. */
export function styleOfTake(v: ComposeVersion | null | undefined): StyleId | null {
  if (!v) return null;
  const hit = STYLE.options.find((id) => STYLES[id].label === v.name || v.name.startsWith(`${STYLES[id].label} `));
  return hit ?? null;
}

/** Backing parts a singer adjusts in a preset, most useful first, at most three. */
const ADJUSTABLE: Seat[] = ['drum', 'hand', 'bass', 'rhythm', 'piano', 'glock'];
export function adjustableSeats(arr: Arrangement): Seat[] {
  return ADJUSTABLE.filter((s) => arr.tracks.some((t) => t.seat === s)).slice(0, 3);
}

export function applyLevels(engine: CarolokeEngine, levels: Preset['levels']) {
  for (const seat of SEAT_LIST) {
    const level = levels[seat];
    if (level !== undefined && engine.mix.get(seat)) engine.setSeat(seat, { level });
  }
}

export function currentLevels(engine: CarolokeEngine, arr: Arrangement): Preset['levels'] {
  const out: Preset['levels'] = {};
  for (const s of adjustableSeats(arr)) {
    const m = engine.mix.get(s);
    if (m) out[s] = Math.round(m.level * 100) / 100;
  }
  return out;
}

/** A preset recipe from a take made with a style (shortcut or preset); null for chat-made takes. */
export function presetFromTake(v: ComposeVersion | null | undefined, engine: CarolokeEngine): Preset | null {
  const style = styleOfTake(v);
  if (!style || !v) return null;
  const base = BUILT_INS.find((b) => b.style === style);
  return {
    id: newPresetId(),
    version: 1,
    name: base ? `My ${base.name}` : STYLES[style].label,
    art: base?.art ?? 'star',
    style,
    levels: currentLevels(engine, v.song.arrangement),
    keepRhythm: v.settings.keepSingingRhythm,
    updatedAt: Date.now(),
  };
}
