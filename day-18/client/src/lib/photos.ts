/**
 * Illustrative photography generated for the agency. Catalogue image URLs point at a
 * placeholder domain, so every image in the app is labelled as illustrative.
 */
export type Photo = { src: string; alt: string };

const AVAILABLE = new Set([
  'abu-dhabi', 'agra', 'alpine-christmas-market', 'amalfi', 'aspen', 'banff', 'barcelona', 'bath', 'beach-sunset',
  'beijing', 'berlin', 'byron-bay', 'cairo', 'chalet-exterior', 'chamonix', 'city-hotel-room', 'courchevel', 'dubai',
  'florence', 'gold-coast', 'heated-pool-alps', 'hero-alpine-dusk', 'historic-residence', 'hot-tub-snow', 'ibiza',
  'innsbruck', 'jaipur', 'kitzbuhel', 'krabi', 'lake-tahoe', 'lodge-fireplace', 'london', 'luxor', 'madrid', 'mallorca',
  'mountain-dinner', 'munich', 'museum-hall', 'mykonos', 'new-york', 'osaka', 'paris', 'phuket', 'rome',
  'san-francisco', 'santorini', 'sardinia', 'singapore', 'ski-powder', 'snowshoe-forest', 'spa-relax', 'st-moritz',
  'tokyo', 'tropical-bungalow', 'voucher-envelope', 'whistler', 'winter-cafe', 'xian', 'zermatt',
]);

export const slug = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['.]/g, '')
    .trim()
    .replace(/\s+/g, '-');

export const photo = (key: string, alt: string): Photo => ({ src: `/photos/${key}.webp`, alt });

export function destinationPhoto(destination: string, propertyType?: string): Photo {
  const key = slug(destination);
  if (AVAILABLE.has(key)) return photo(key, `Illustrative view of ${destination}`);
  return typePhoto(propertyType ?? '', destination);
}

export function typePhoto(propertyType: string, destination: string): Photo {
  switch (propertyType) {
    case 'Ski Resort': return photo('chalet-exterior', `Illustrative mountain lodge near ${destination}`);
    case 'Summer Getaway': return photo('tropical-bungalow', `Illustrative seaside stay near ${destination}`);
    case 'Historical Place': return photo('historic-residence', `Illustrative historic residence in ${destination}`);
    default: return photo('city-hotel-room', `Illustrative city stay in ${destination}`);
  }
}

/** A small gallery for a property: destination first, then type- and feature-led interiors. */
export function propertyGallery(p: { destination: string; propertyType: string; features: readonly string[] }): Photo[] {
  const has = (re: RegExp) => p.features.some((f) => re.test(f));
  const out: Photo[] = [destinationPhoto(p.destination, p.propertyType)];
  if (p.propertyType === 'Ski Resort') {
    out.push(photo('chalet-exterior', 'Illustrative chalet exterior in the snow'));
    if (has(/fireplace/i)) out.push(photo('lodge-fireplace', 'Illustrative lodge living room with a fireplace'));
    if (has(/hot tub/i)) out.push(photo('hot-tub-snow', 'Illustrative outdoor hot tub in the snow'));
    if (has(/pool/i)) out.push(photo('heated-pool-alps', 'Illustrative heated pool with mountain views'));
    out.push(photo('mountain-dinner', 'Illustrative candlelit mountain dinner'));
  } else if (p.propertyType === 'Summer Getaway') {
    out.push(photo('tropical-bungalow', 'Illustrative seaside bungalow'));
    if (has(/spa|hot tub/i)) out.push(photo('spa-relax', 'Illustrative spa treatment room'));
    out.push(photo('beach-sunset', 'Illustrative beach at sunset'));
  } else if (p.propertyType === 'Historical Place') {
    out.push(photo('historic-residence', 'Illustrative historic residence interior'));
    out.push(photo('museum-hall', 'Illustrative painted gallery hall'));
  } else {
    out.push(photo('city-hotel-room', 'Illustrative city hotel room'));
    out.push(photo('winter-cafe', 'Illustrative winter café'));
  }
  return out.slice(0, 4);
}

export const HERO = photo('hero-alpine-dusk', 'Illustrative alpine village at dusk under fresh snow');
