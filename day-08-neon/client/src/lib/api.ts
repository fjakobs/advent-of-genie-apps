import { z } from 'zod';
import { fetchJson, fetchOrThrow } from './fetch-or-throw';

export const CATEGORIES = ['top', 'pants', 'skirt', 'dress', 'jacket', 'shoes', 'accessory'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = {
  top: 'Tops',
  pants: 'Pants',
  skirt: 'Skirts',
  dress: 'Dresses',
  jacket: 'Jackets',
  shoes: 'Shoes',
  accessory: 'Accessories',
};
export const ANGLES = ['front', 'side', 'back', 'other'] as const;
export type Angle = (typeof ANGLES)[number];

export const Item = z.object({
  id: z.string(),
  category: z.enum(CATEGORIES),
  name: z.string(),
  color: z.string(),
  description: z.string(),
  status: z.enum(['processing', 'ready', 'failed']),
  error: z.string(),
  background: z.string(),
  has_original: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Item = z.infer<typeof Item>;

export const Hairstyle = z.object({
  id: z.string(),
  name: z.string(),
  notes: z.string(),
  created_at: z.string(),
  photos: z.array(z.object({ id: z.string(), angle: z.string() })),
});
export type Hairstyle = z.infer<typeof Hairstyle>;

export const Look = z.object({
  id: z.string(),
  item_ids: z.array(z.string()),
  hairstyle_id: z.string().nullable(),
  title: z.string(),
  occasion: z.string(),
  source: z.string(),
  liked: z.boolean(),
  favorite: z.boolean(),
  created_at: z.string(),
});
export type Look = z.infer<typeof Look>;

export const BodyPhoto = z.object({
  id: z.string(),
  status: z.enum(['processing', 'ready', 'failed']),
  error: z.string(),
  background: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type BodyPhoto = z.infer<typeof BodyPhoto>;

export const Profile = z.object({ background: z.string(), activePhotoId: z.string().nullable(), photos: z.array(BodyPhoto) });
export type Profile = z.infer<typeof Profile>;

/** Background presets for cleaned-up photos (swatch colors live in CSS as .swatch-<key>). */
export const BACKGROUNDS = [
  { key: 'white', label: 'White' },
  { key: 'cream', label: 'Cream' },
  { key: 'grey', label: 'Light grey' },
  { key: 'sand', label: 'Sand' },
  { key: 'blush', label: 'Blush' },
  { key: 'festive', label: 'Festive' },
  { key: 'original', label: 'Keep original' },
] as const;

export function backgroundLabel(bg: string): string {
  return BACKGROUNDS.find((b) => b.key === bg)?.label ?? (bg.startsWith('#') ? `Custom ${bg.toUpperCase()}` : 'Studio');
}

export const OutfitSuggestion = z.object({
  title: z.string(),
  itemIds: z.array(z.string()),
  hairstyleId: z.string().nullable(),
  why: z.string(),
});
export type OutfitSuggestion = z.infer<typeof OutfitSuggestion>;

const fail = (what: string) => (r: Response) => `${what} failed (${r.status})`;
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Versioned so the browser refetches after a photo is restyled. */
export const itemImage = (item: Pick<Item, 'id' | 'updated_at'>) => `/api/images/item/${item.id}?v=${encodeURIComponent(item.updated_at)}`;
export const itemOriginalImage = (id: string) => `/api/images/item-original/${id}`;
export const photoImage = (p: Pick<BodyPhoto, 'id' | 'updated_at'>) => `/api/images/photo/${p.id}?v=${encodeURIComponent(p.updated_at)}`;
export const photoOriginalImage = (id: string) => `/api/images/photo-original/${id}`;
export const hairImage = (id: string) => `/api/images/hair/${id}`;
export const lookImage = (id: string) => `/api/images/look/${id}`;

/** Reads a long-running NDJSON route: blank heartbeat lines, then one JSON result line. */
async function streamed<T>(url: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
  const res = await fetch(url, json('POST', body));
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim().split('\n').pop() ?? '');
  } catch {
    throw new Error(`Unexpected response (${res.status})`);
  }
  const err = z.object({ error: z.string() }).safeParse(parsed);
  if (err.success) throw new Error(err.data.error);
  const ok = schema.safeParse(parsed);
  if (!ok.success) throw new Error('Unexpected response from the server');
  return ok.data;
}

/** Upload directly to the private bucket; the API issues a constrained PUT and confirms its metadata. */
async function uploadImage(image: string, kind: 'items' | 'photos' | 'hair'): Promise<string> {
  const blob = await (await fetch(image)).blob();
  if (blob.size < 1 || blob.size > 8 * 1024 * 1024) throw new Error('Image must be at most 8 MB');
  const upload = await fetchJson('/api/uploads', json('POST', { mime: blob.type, size: blob.size, kind }), z.object({ id: z.string(), url: z.string().url() }), fail('Preparing upload'));
  const response = await fetch(upload.url, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob });
  if (!response.ok) throw new Error(`Uploading image failed (${response.status})`);
  await fetchOrThrow(`/api/uploads/${upload.id}/confirm`, json('POST', {}), fail('Confirming upload'));
  return upload.id;
}

export const api = {
  profile: () => fetchJson('/api/profile', undefined, Profile, fail('Loading profile')),
  updateSettings: (patch: { background?: string; activePhotoId?: string | null }) =>
    fetchJson('/api/settings', json('PUT', patch), Profile, fail('Saving settings')),
  addPhoto: async (image: string) => fetchJson('/api/photos', json('POST', { image: await uploadImage(image, 'photos') }), BodyPhoto, fail('Uploading photo')),
  restylePhoto: (id: string, background?: string) => fetchJson(`/api/photos/${id}/restyle`, json('POST', { background }), Profile, fail('Restyling photo')),
  deletePhoto: (id: string) => fetchJson(`/api/photos/${id}`, { method: 'DELETE' }, Profile, fail('Deleting photo')),
  restyleAll: (target: 'items' | 'photos' | 'all') =>
    fetchJson('/api/restyle-all', json('POST', { target }), z.object({ queued: z.number() }), fail('Restyling photos')),
  deleteEverything: () => fetchOrThrow('/api/me', { method: 'DELETE' }, fail('Deleting data')),

  items: () => fetchJson('/api/items', undefined, z.array(Item), fail('Loading wardrobe')),
  addItem: async (image: string, hint?: string) => streamed('/api/items', { image: await uploadImage(image, 'items'), hint }, z.object({ item: Item })),
  updateItem: (id: string, patch: Partial<Pick<Item, 'category' | 'name' | 'color'>>) =>
    fetchJson(`/api/items/${id}`, json('PATCH', patch), Item, fail('Saving item')),
  restyleItem: (id: string, background?: string) => fetchJson(`/api/items/${id}/restyle`, json('POST', { background }), Item, fail('Restyling item')),
  deleteItem: (id: string) => fetchOrThrow(`/api/items/${id}`, { method: 'DELETE' }, fail('Deleting item')),

  hairstyles: () => fetchJson('/api/hairstyles', undefined, z.array(Hairstyle), fail('Loading hairstyles')),
  addHairstyle: async (body: { name: string; notes: string; photos: { angle: Angle; image: string }[] }) => {
    const photos = await Promise.all(body.photos.map(async (photo) => ({ ...photo, image: await uploadImage(photo.image, 'hair') })));
    return fetchOrThrow('/api/hairstyles', json('POST', { ...body, photos }), fail('Saving hairstyle'));
  },
  addHairPhoto: async (id: string, angle: Angle, image: string) =>
    fetchOrThrow(`/api/hairstyles/${id}/photos`, json('POST', { angle, image: await uploadImage(image, 'hair') }), fail('Adding photo')),
  deleteHairPhoto: (id: string) => fetchOrThrow(`/api/hair-photos/${id}`, { method: 'DELETE' }, fail('Deleting photo')),
  deleteHairstyle: (id: string) => fetchOrThrow(`/api/hairstyles/${id}`, { method: 'DELETE' }, fail('Deleting hairstyle')),

  looks: () => fetchJson('/api/looks', undefined, z.array(Look), fail('Loading looks')),
  updateLook: (id: string, patch: { liked?: boolean; favorite?: boolean; title?: string }) =>
    fetchJson(`/api/looks/${id}`, json('PATCH', patch), Look, fail('Saving look')),
  deleteLook: (id: string) => fetchOrThrow(`/api/looks/${id}`, { method: 'DELETE' }, fail('Deleting look')),

  generate: (body: { itemIds: string[]; hairstyleId: string | null; photoId?: string | null; occasion?: string; title?: string; source: 'fitting' | 'surprise' | 'stylist' }) =>
    streamed('/api/generate', body, z.object({ look: Look })),
  surprise: (body: { lockedItemIds: string[]; lockedHairstyleId: string | null; occasion?: string }) =>
    streamed('/api/surprise', body, z.object({ title: z.string(), itemIds: z.array(z.string()), hairstyleId: z.string().nullable(), why: z.string() })),
  stylist: (body: { messages: { role: 'user' | 'assistant'; content: string }[]; preferences: Record<string, string> }) =>
    streamed('/api/stylist', body, z.object({ reply: z.string(), outfits: z.array(OutfitSuggestion) })),
};

/** Downscales an image file to a JPEG data URL (max edge in px). */
export async function fileToDataUrl(file: File, maxEdge = 1536): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser cannot process images');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.88);
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong';
}

export type Attempt<T> = { ok: true; value: T } | { ok: false; error: string };

/** Awaits a promise and returns its value or a readable error, so callers don't need try/catch. */
export async function attempt<T>(p: Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, value: await p };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
