export type Direction = 'both' | 'recognize' | 'produce';
export const DIRECTIONS: Direction[] = ['both', 'recognize', 'produce'];

const KEY = 'lexi.direction';

/** Last direction picked when starting a session, kept on this device. */
export function loadDirection(): Direction {
  const v = localStorage.getItem(KEY);
  return DIRECTIONS.find((d) => d === v) ?? 'both';
}

export function saveDirection(d: Direction) {
  localStorage.setItem(KEY, d);
}

export function sessionUrl(scope: string, modules?: string[], dir: Direction = 'both') {
  const p = new URLSearchParams({ scope });
  if (modules?.length) p.set('modules', modules.join(','));
  if (dir !== 'both') p.set('dir', dir);
  return `/session?${p.toString()}`;
}
