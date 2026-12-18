import {
  FEATURES,
  HOLIDAY_STYLES,
  INTERESTS,
  type SearchSpec,
  type SpecChange,
} from './travel';

export type Chip = { key: string; label: string; hard: boolean };

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const list = (xs: readonly string[], joiner = ' or ') =>
  xs.length <= 2 ? xs.join(joiner) : `${xs.slice(0, -1).join(', ')}${joiner}${xs[xs.length - 1]}`;

/** Every constraint in the spec as a removable chip. Keys are stable so diffs line up. */
export function specChips(spec: SearchSpec): Chip[] {
  const chips: Chip[] = [];
  if (spec.travellers) chips.push({ key: 'travellers', label: `${spec.travellers} ${spec.travellers === 1 ? 'traveller' : 'travellers'}`, hard: true });
  if (spec.nights) chips.push({ key: 'nights', label: `${spec.nights} ${spec.nights === 1 ? 'night' : 'nights'}`, hard: false });
  if (spec.maxNightlyPrice) chips.push({ key: 'maxNightlyPrice', label: `Up to ${money(spec.maxNightlyPrice)} a night`, hard: true });
  if (spec.totalBudget) chips.push({ key: 'totalBudget', label: `${money(spec.totalBudget)} total budget`, hard: true });
  if (spec.minBedrooms) chips.push({ key: 'minBedrooms', label: `${spec.minBedrooms}+ bedrooms`, hard: true });
  if (spec.region) chips.push({ key: 'region', label: spec.region, hard: true });
  else if (spec.destinations.length) chips.push({ key: 'destinations', label: list(spec.destinations), hard: true });
  if (spec.countries.length) chips.push({ key: 'countries', label: list(spec.countries), hard: true });
  if (spec.continents.length) chips.push({ key: 'continents', label: list(spec.continents), hard: true });
  if (spec.excludeDestinations.length) chips.push({ key: 'excludeDestinations', label: `Not ${list(spec.excludeDestinations, ' or ')}`, hard: true });
  if (spec.propertyTypes.length) chips.push({ key: 'propertyTypes', label: list(spec.propertyTypes), hard: true });
  if (spec.excludePropertyTypes.length) chips.push({ key: 'excludePropertyTypes', label: `No ${list(spec.excludePropertyTypes)}`, hard: true });
  spec.requiredFeatures.forEach((group, i) =>
    chips.push({ key: `requiredFeatures.${i}`, label: list(group.map((f) => FEATURES[f].label)), hard: true }),
  );
  spec.preferredFeatures.forEach((f) => chips.push({ key: `preferredFeatures.${f}`, label: `Ideally ${FEATURES[f].label.toLowerCase()}`, hard: false }));
  spec.excludedFeatures.forEach((f) => chips.push({ key: `excludedFeatures.${f}`, label: `No ${FEATURES[f].label.toLowerCase()}`, hard: true }));
  if (spec.climate) chips.push({ key: 'climate', label: spec.climate === 'warm' ? 'Warm in winter' : 'Snowy winters', hard: spec.climateRequired });
  if (spec.festive) chips.push({ key: 'festive', label: 'Christmas festivities', hard: spec.festive === 'required' });
  spec.interests.forEach((k) => chips.push({ key: `interests.${k}`, label: INTERESTS[k].label, hard: spec.interestsRequired }));
  spec.styles.forEach((k) => chips.push({ key: `styles.${k}`, label: HOLIDAY_STYLES[k].label, hard: false }));
  if (spec.season) chips.push({ key: 'season', label: spec.season, hard: false });
  if (spec.minRating) chips.push({ key: 'minRating', label: `Rated ${spec.minRating}+`, hard: true });
  return chips;
}

/** Removes one chip's constraint and returns the new spec. */
export function removeChip(spec: SearchSpec, key: string): SearchSpec {
  const [field, sub] = key.split('.');
  const next: SearchSpec = { ...spec };
  switch (field) {
    case 'travellers': next.travellers = null; break;
    case 'nights': next.nights = null; break;
    case 'maxNightlyPrice': next.maxNightlyPrice = null; break;
    case 'totalBudget': next.totalBudget = null; break;
    case 'minBedrooms': next.minBedrooms = null; break;
    case 'region': next.region = null; next.destinations = []; break;
    case 'destinations': next.destinations = []; break;
    case 'countries': next.countries = []; break;
    case 'continents': next.continents = []; break;
    case 'excludeDestinations': next.excludeDestinations = []; break;
    case 'propertyTypes': next.propertyTypes = []; break;
    case 'excludePropertyTypes': next.excludePropertyTypes = []; break;
    case 'requiredFeatures': next.requiredFeatures = spec.requiredFeatures.filter((_, i) => String(i) !== sub); break;
    case 'preferredFeatures': next.preferredFeatures = spec.preferredFeatures.filter((f) => f !== sub); break;
    case 'excludedFeatures': next.excludedFeatures = spec.excludedFeatures.filter((f) => f !== sub); break;
    case 'climate': next.climate = null; next.climateRequired = false; break;
    case 'festive': next.festive = null; break;
    case 'interests': next.interests = spec.interests.filter((k) => k !== sub); if (!next.interests.length) next.interestsRequired = false; break;
    case 'styles': next.styles = spec.styles.filter((k) => k !== sub); break;
    case 'season': next.season = null; break;
    case 'minRating': next.minRating = null; break;
    default: break;
  }
  return next;
}

/** Compares two specs chip by chip so the UI can show exactly what a refinement changed. */
export function diffSpecs(prev: SearchSpec | null, next: SearchSpec): SpecChange[] {
  if (!prev) return [];
  const a = new Map(specChips(prev).map((c) => [c.key.split('.')[0] === 'requiredFeatures' ? `rf:${c.label}` : c.key, c]));
  const b = new Map(specChips(next).map((c) => [c.key.split('.')[0] === 'requiredFeatures' ? `rf:${c.label}` : c.key, c]));
  const changes: SpecChange[] = [];
  for (const [k, c] of b) {
    const old = a.get(k);
    if (!old) changes.push({ key: c.key, label: c.label, kind: 'added', value: c.label });
    else if (old.label !== c.label || old.hard !== c.hard) changes.push({ key: c.key, label: c.label, kind: 'changed', value: `${old.label} → ${c.label}` });
  }
  for (const [k, c] of a) if (!b.has(k)) changes.push({ key: c.key, label: c.label, kind: 'removed', value: c.label });
  return changes;
}
