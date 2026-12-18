import * as THREE from 'three';
import { z } from 'zod';
import type { Track } from '../cinematic/track';
import { DEFAULT_WORLD_PARAMS, type WorldId, type WorldParams } from '../engine/types';

/** Authored settings: camera keys plus per-world look, saved to the app and this browser. */
export interface SceneSettings {
  track: Track;
  params: Record<WorldId, WorldParams>;
}

const STORAGE_KEY = 'infinite-snow-globe:scene-v1';

const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const worldParams = z.object({
  fog: z.number().min(0).max(3),
  sun: z.number().min(0).max(3),
  ambient: z.number().min(0).max(3),
  local: z.number().min(0).max(3),
  particles: z.number().min(0).max(1),
});
const schema = z.object({
  version: z.literal(1),
  duration: z.number().min(10).max(600),
  keys: z
    .array(
      z.object({
        world: z.enum(['alpine', 'frozen', 'workshop']),
        time: z.number().min(0).max(600),
        position: vec3,
        target: vec3,
        fov: z.number().min(10).max(120),
        roll: z.number().min(-3.2).max(3.2),
      }),
    )
    .min(2)
    .max(200),
  params: z.object({ alpine: worldParams, frozen: worldParams, workshop: worldParams }),
});
type Serialized = z.infer<typeof schema>;

export function defaultParams(): Record<WorldId, WorldParams> {
  return { alpine: { ...DEFAULT_WORLD_PARAMS }, frozen: { ...DEFAULT_WORLD_PARAMS }, workshop: { ...DEFAULT_WORLD_PARAMS } };
}

function serialize(s: SceneSettings): Serialized {
  const r = (x: number): number => Math.round(x * 1e5) / 1e5;
  return {
    version: 1,
    duration: s.track.duration,
    keys: s.track.keys.map((k) => ({
      world: k.world,
      time: r(k.time),
      position: [k.position.x, k.position.y, k.position.z],
      target: [k.target.x, k.target.y, k.target.z],
      fov: r(k.fov),
      roll: r(k.roll),
    })),
    params: s.params,
  };
}

function deserialize(raw: unknown): SceneSettings | null {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return null;
  const d = parsed.data;
  return {
    track: {
      duration: d.duration,
      keys: d.keys
        .map((k) => ({
          world: k.world,
          time: Math.min(k.time, d.duration - 0.01),
          position: new THREE.Vector3(...k.position),
          target: new THREE.Vector3(...k.target),
          fov: k.fov,
          roll: k.roll,
        }))
        .sort((a, b) => a.time - b.time),
    },
    params: d.params,
  };
}

/** Loads the app's saved settings, falling back to this browser's copy. */
export async function loadSettings(): Promise<{ settings: SceneSettings; source: 'app' | 'browser' } | null> {
  try {
    const res = await fetch('/api/scene-config', { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const body: unknown = await res.json();
      const s = deserialize(body);
      if (s) return { settings: s, source: 'app' };
    }
  } catch {
    // Offline or not saved yet: use the browser copy.
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const body: unknown = JSON.parse(raw);
      const s = deserialize(body);
      if (s) return { settings: s, source: 'browser' };
    }
  } catch {
    // Ignore unreadable storage.
  }
  return null;
}

/** Saves to this browser and to the app. Resolves to where it was saved. */
export async function saveSettings(s: SceneSettings): Promise<'app' | 'browser'> {
  const data = serialize(s);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage full or blocked; the app copy may still work.
  }
  const res = await fetch('/api/scene-config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }).catch(() => null);
  return res?.ok ? 'app' : 'browser';
}

export function clearBrowserSettings(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
