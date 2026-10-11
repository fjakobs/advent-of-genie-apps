import { z } from 'zod';

export interface PhotoMeta {
  id: string;
  scene: string;
  sceneLabel: string;
  published: boolean;
  publishedAt: string | null;
  createdAt: string;
}

export interface GeneratedPhoto {
  id: string;
  scene: string;
  sceneLabel: string;
  published: boolean;
  createdAt: string;
  dataUrl: string;
}

export interface GalleryItem {
  id: string;
  sceneLabel: string;
  owner: string;
  mine: boolean;
  publishedAt: string | null;
  createdAt: string;
}

const GenerateResult = z.union([
  z.object({
    id: z.string(),
    scene: z.string(),
    sceneLabel: z.string(),
    published: z.boolean(),
    createdAt: z.string(),
    dataUrl: z.string(),
  }),
  z.object({ error: z.string() }),
]);

/** Streams the long-running generation request (blank heartbeat lines, then one JSON line). */
export async function generatePhoto(scene: string, image: string, tier: string): Promise<GeneratedPhoto> {
  const res = await fetch('/api/photos/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scene, image, tier }),
  });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim().split('\n').pop() ?? '') as unknown;
  } catch {
    throw new Error(`The booth hiccuped (${res.status}). Please try again.`);
  }
  const result = GenerateResult.parse(parsed);
  if ('error' in result) throw new Error(result.error);
  return result;
}

async function okJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export async function whoami(): Promise<string> {
  const data = await okJson<{ email: string }>(await fetch('/api/whoami'));
  return data.email;
}

export async function listMyPhotos(): Promise<PhotoMeta[]> {
  return okJson<PhotoMeta[]>(await fetch('/api/photos'));
}

export async function listGallery(): Promise<GalleryItem[]> {
  return okJson<GalleryItem[]>(await fetch('/api/gallery'));
}

export async function publishPhoto(id: string, publish: boolean): Promise<void> {
  const res = await fetch(`/api/photos/${id}/${publish ? 'publish' : 'unpublish'}`, { method: 'POST' });
  if (!res.ok) throw new Error(`Could not ${publish ? 'publish' : 'unpublish'} the photo.`);
}

export async function deletePhoto(id: string): Promise<void> {
  const res = await fetch(`/api/photos/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Could not delete the photo.');
}

export function imageUrl(id: string): string {
  return `/api/photos/${id}/image`;
}

/** Download a stored photo via its protected image endpoint. */
export async function downloadPhoto(id: string, filename: string): Promise<void> {
  const res = await fetch(imageUrl(id));
  if (!res.ok) throw new Error('Could not download the photo.');
  const blob = await res.blob();
  triggerDownload(URL.createObjectURL(blob), filename, true);
}

/** Download an in-memory data URL (used right after generation). */
export function downloadDataUrl(dataUrl: string, filename: string): void {
  triggerDownload(dataUrl, filename, false);
}

function triggerDownload(href: string, filename: string, revoke: boolean): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (revoke) setTimeout(() => URL.revokeObjectURL(href), 4000);
}
