// The pixel-art palette lives in index.css as --px-* custom properties so the artwork
// can be re-colored without touching rendering code. Colors are resolved once at startup.

const NAMES = [
  'sky-0', 'sky-1', 'sky-2', 'aurora', 'aurora-2', 'star',
  'snow-hi', 'snow-1', 'snow-2', 'snow-3', 'snow-4', 'snow-5',
  'cliff-1', 'cliff-2', 'cliff-3', 'road-1', 'road-2', 'road-3', 'plaza-1', 'plaza-2',
  'ice-1', 'ice-2', 'ice-3', 'pine-1', 'pine-2', 'pine-3', 'pine-4', 'trunk',
  'brick-1', 'brick-2', 'brick-3', 'mortar', 'wood-1', 'wood-2', 'wood-3',
  'stone-1', 'stone-2', 'stone-3', 'stone-4', 'roof-1', 'roof-2', 'roof-3',
  'teal-1', 'teal-2', 'teal-3', 'cream-1', 'cream-2', 'cream-3',
  'win-lit', 'win-hot', 'win-warm', 'win-dark', 'win-dark-2', 'glow',
  'lava', 'red', 'red-dark', 'gold', 'gold-dark', 'green', 'berry', 'blue', 'purple', 'white',
  'metal-1', 'metal-2', 'metal-3', 'metal-4', 'black', 'skin',
  'status-ok', 'status-warn', 'status-bad', 'power', 'smoke-1', 'smoke-2', 'night',
] as const;

export type PaletteName = (typeof NAMES)[number];
export type RGB = [number, number, number];

const rgbCache = new Map<PaletteName, RGB>();

function parse(value: string): RGB {
  const v = value.trim().replace('#', '');
  if (v.length !== 6) return [255, 0, 255];
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

export function loadPalette() {
  const style = getComputedStyle(document.documentElement);
  for (const n of NAMES) rgbCache.set(n, parse(style.getPropertyValue(`--px-${n}`)));
}

export function rgb(name: PaletteName): RGB {
  return rgbCache.get(name) ?? [255, 0, 255];
}

/** CSS color string for a palette entry, optionally shaded (f < 1 darker, > 1 lighter) and with alpha. */
export function col(name: PaletteName, f = 1, a = 1): string {
  return mix(rgb(name), f, a);
}

export function mix(c: RGB, f = 1, a = 1): string {
  const s = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 1 ? v + (255 - v) * (f - 1) : v * f)));
  return a >= 1 ? `rgb(${s(c[0])},${s(c[1])},${s(c[2])})` : `rgba(${s(c[0])},${s(c[1])},${s(c[2])},${a})`;
}

/** Linear blend between two palette entries. */
export function lerpCol(a: PaletteName, b: PaletteName, t: number, alpha = 1): string {
  const x = rgb(a);
  const y = rgb(b);
  const k = Math.max(0, Math.min(1, t));
  const c: RGB = [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k];
  return mix(c, 1, alpha);
}

export const GIFT_COLORS: PaletteName[] = ['lava', 'gold', 'green', 'berry', 'blue', 'purple', 'white'];
