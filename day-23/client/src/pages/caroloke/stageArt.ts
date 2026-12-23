/** The Winter listening room: which illustrated instrument stands in for each voice, and where it stands. */
import type { InstrumentKind, Seat } from '@/music/arrangement/arrange';

export type ArtKey =
  | 'flute'
  | 'piano'
  | 'bass'
  | 'vibraphone'
  | 'drums'
  | 'synth'
  | 'electric-guitar'
  | 'violin'
  | 'steelpan'
  | 'cavaquinho'
  | 'surdo';

/** Where the overlay draws its live accents, in the image's native pixels. */
export type Accent =
  | { type: 'keys'; x0: number; x1: number; y: number; h: number }
  | { type: 'bars'; x0: number; x1: number; y: number; h: number; count: number }
  | { type: 'strings'; from: [number, number]; to: [number, number] }
  | { type: 'cymbal'; cx: number; cy: number; rx: number; ry: number; head: [number, number, number] }
  | { type: 'glow' };

export interface ArtInfo {
  src: string;
  w: number;
  h: number;
  accent: Accent;
}

/** Native sizes from art/index.json. */
export const ART: Record<ArtKey, ArtInfo> = {
  flute: { src: '/art/band/flute.webp', w: 307, h: 433, accent: { type: 'glow' } },
  piano: { src: '/art/band/piano.webp', w: 443, h: 450, accent: { type: 'keys', x0: 32, x1: 254, y: 256, h: 18 } },
  bass: { src: '/art/band/bass.webp', w: 227, h: 483, accent: { type: 'strings', from: [132, 110], to: [96, 420] } },
  vibraphone: {
    src: '/art/band/vibraphone.webp',
    w: 421,
    h: 330,
    accent: { type: 'bars', x0: 28, x1: 396, y: 42, h: 32, count: 15 },
  },
  drums: {
    src: '/art/band/drums.webp',
    w: 463,
    h: 389,
    accent: { type: 'cymbal', cx: 81, cy: 84, rx: 78, ry: 24, head: [215, 285, 88] },
  },
  synth: { src: '/art/band/synth.webp', w: 451, h: 246, accent: { type: 'glow' } },
  'electric-guitar': { src: '/art/band/electric-guitar.webp', w: 349, h: 464, accent: { type: 'glow' } },
  violin: { src: '/art/band/violin.webp', w: 327, h: 461, accent: { type: 'glow' } },
  steelpan: { src: '/art/band/steelpan.webp', w: 421, h: 414, accent: { type: 'glow' } },
  cavaquinho: { src: '/art/band/cavaquinho.webp', w: 250, h: 477, accent: { type: 'glow' } },
  surdo: { src: '/art/band/surdo.webp', w: 338, h: 422, accent: { type: 'glow' } },
};

const BY_KIND: Partial<Record<InstrumentKind, ArtKey>> = {
  guideFlute: 'flute',
  musicBox: 'flute',
  piano: 'piano',
  grand: 'piano',
  celesta: 'piano',
  organ: 'piano',
  guitar: 'electric-guitar',
  sawPad: 'synth',
  bass: 'bass',
  cello: 'bass',
  danceBass: 'synth',
  glockenspiel: 'vibraphone',
  tubularBells: 'vibraphone',
  strings: 'violin',
  frameDrum: 'surdo',
  sleighBells: 'drums',
  kit: 'drums',
  glassPluck: 'synth',
  steelpan: 'steelpan',
  violins: 'violin',
  mutedGuitar: 'electric-guitar',
  cleanGuitar: 'electric-guitar',
  cavaquinho: 'cavaquinho',
  violas: 'violin',
  handPerc: 'surdo',
  // Orchestra voices: nearest existing illustration until dedicated art is supplied.
  rhodes: 'piano',
  organChapel: 'piano',
  organCathedral: 'piano',
  organGrand: 'piano',
  accordion: 'synth',
  accordionBass: 'synth',
  harp: 'cavaquinho',
  nylonGuitar: 'cavaquinho',
  brushKit: 'drums',
  frenchHorn: 'flute',
  hornSection: 'flute',
  pizzViolin: 'violin',
  pizzViola: 'violin',
  pizzCello: 'bass',
  pizzBass: 'bass',
  pizzSection: 'violin',
  choirChamber: 'flute',
  choirChurch: 'flute',
  choirGrand: 'flute',
  chipLead: 'synth',
  chipSquare: 'synth',
  chipArp: 'synth',
  chipChime: 'vibraphone',
  chipBass: 'bass',
  chipFlute: 'flute',
  chipDrums: 'drums',
};

const BY_SEAT: Record<Seat, ArtKey> = {
  guide: 'flute',
  piano: 'piano',
  bass: 'bass',
  glock: 'vibraphone',
  drum: 'drums',
  lead: 'synth',
  rhythm: 'electric-guitar',
  hand: 'surdo',
};

export const artFor = (seat: Seat, kind: InstrumentKind): ArtInfo => ART[BY_KIND[kind] ?? BY_SEAT[seat]];

/** Left-to-right order on the stage. */
export const STAGE_ORDER: Seat[] = ['guide', 'lead', 'piano', 'rhythm', 'bass', 'glock', 'drum', 'hand'];

/** The classic quintet's x centres and slot widths (% of the scene width). */
const QUINTET: Partial<Record<Seat, { x: number; max: number }>> = {
  guide: { x: 22, max: 12 },
  piano: { x: 37, max: 16 },
  bass: { x: 51, max: 9 },
  glock: { x: 64, max: 14 },
  drum: { x: 78, max: 14 },
};

export interface Slot {
  x: number;
  max: number;
}

/** x centre and maximum width for each seat, so instruments never overlap. */
export function stageSlots(seats: Seat[], narrow: boolean): Map<Seat, Slot> {
  const out = new Map<Seat, Slot>();
  const quintet = !narrow && seats.length === 5 && seats.every((s) => QUINTET[s]);
  if (quintet) {
    for (const s of seats) {
      const q = QUINTET[s];
      if (q) out.set(s, q);
    }
    return out;
  }
  const lo = narrow ? 10 : 18;
  // On phones the right corner stays free for the Band button.
  const hi = narrow ? 76 : 82;
  const n = seats.length;
  const step = n > 1 ? (hi - lo) / (n - 1) : 0;
  const max = n > 1 ? step * (narrow ? 0.98 : 0.94) : 18;
  seats.forEach((s, i) => out.set(s, { x: n > 1 ? lo + i * step : 50, max: Math.min(max, 18) }));
  return out;
}
