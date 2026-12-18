import * as THREE from 'three';
import type { CameraPose } from '../engine/Engine';
import { lerp, smoothstep } from '../engine/noise';
import { nextWorld, type WorldId } from '../engine/types';

/**
 * Cinematic camera track. Keys live in their own world's coordinates. Within
 * a world the path is a cubic Hermite spline with Catmull-Rom tangents; a
 * segment whose end key sits in the next world is a "dive" that flies into
 * the globe in log-polar space, so the apparent speed stays constant while
 * the scale changes by orders of magnitude.
 */
export interface TrackKey {
  world: WorldId;
  time: number;
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  roll: number;
}

export interface Track {
  duration: number;
  keys: TrackKey[];
}

/** What the track needs to know about how worlds nest. */
export interface LinkSpace {
  /** Destination → host transform of the globe in `host`. */
  link(host: WorldId): { M: THREE.Matrix4; Minv: THREE.Matrix4; q: THREE.Quaternion; k: number };
  globe(host: WorldId): { center: THREE.Vector3; radius: number };
}

export interface TrackSample extends CameraPose {
  /** Index of the segment being played. */
  segment: number;
  /** 0..1 progress through a dive, or -1 outside dives. */
  dive: number;
}

const DIVE_EASE = 0.6;
const EPS = 1e-3;

function diveEase(s: number): number {
  return lerp(s, smoothstep(0, 1, s), DIVE_EASE);
}

export function sortKeys(track: Track): void {
  track.keys.sort((a, b) => a.time - b.time);
}

export function cloneTrack(track: Track): Track {
  return {
    duration: track.duration,
    keys: track.keys.map((k) => ({ ...k, position: k.position.clone(), target: k.target.clone() })),
  };
}

export class TrackSampler {
  track: Track;
  private readonly space: LinkSpace;
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();

  constructor(track: Track, space: LinkSpace) {
    this.track = track;
    this.space = space;
  }

  private key(i: number): TrackKey {
    const n = this.track.keys.length;
    const k = this.track.keys[((i % n) + n) % n];
    if (!k) throw new Error('Track has no keys');
    return k;
  }

  /** Unwrapped time of key `i` (keys past the end are shifted by the duration). */
  private timeOf(i: number): number {
    const n = this.track.keys.length;
    const wraps = Math.floor(i / n);
    return this.key(i).time + wraps * this.track.duration;
  }

  isDive(seg: number): boolean {
    const a = this.key(seg);
    const b = this.key(seg + 1);
    return a.world !== b.world && nextWorld(a.world) === b.world;
  }

  /** Dive position/target at eased progress `s`, in the host (start) world. */
  private diveAt(seg: number, s: number, outPos: THREE.Vector3, outTarget: THREE.Vector3): void {
    const a = this.key(seg);
    const b = this.key(seg + 1);
    const link = this.space.link(a.world);
    const c = this.space.globe(a.world).center;
    const u = diveEase(s);
    const oa = this.tmp.copy(a.position).sub(c);
    const ob = this.tmp2.copy(b.position).applyMatrix4(link.M).sub(c);
    const ra = Math.max(1e-9, oa.length());
    const rb = Math.max(1e-9, ob.length());
    const r = Math.exp(lerp(Math.log(ra), Math.log(rb), u));
    const qd = new THREE.Quaternion().setFromUnitVectors(oa.normalize(), ob.normalize());
    const qPart = new THREE.Quaternion().slerp(qd, u);
    outPos.copy(oa).applyQuaternion(qPart).multiplyScalar(r).add(c);

    const fa = new THREE.Vector3().subVectors(a.target, a.position).normalize();
    const fb = new THREE.Vector3().subVectors(b.target, b.position).normalize().applyQuaternion(link.q);
    const qf = new THREE.Quaternion().setFromUnitVectors(fa, fb);
    const f = fa.applyQuaternion(new THREE.Quaternion().slerp(qf, u));
    const da = Math.max(1e-9, a.position.distanceTo(a.target));
    const db = Math.max(1e-9, b.position.distanceTo(b.target) * link.k);
    outTarget.copy(outPos).addScaledVector(f, Math.exp(lerp(Math.log(da), Math.log(db), u)));
  }

  /** Velocity (units/s) at the start (`end`=false) or end of a dive, in host coordinates. */
  private diveVelocity(seg: number, end: boolean, target: boolean): THREE.Vector3 {
    const T = this.timeOf(seg + 1) - this.timeOf(seg);
    const s0 = end ? 1 - EPS : 0;
    const s1 = end ? 1 : EPS;
    const p0 = new THREE.Vector3();
    const t0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const t1 = new THREE.Vector3();
    this.diveAt(seg, s0, p0, t0);
    this.diveAt(seg, s1, p1, t1);
    const a = target ? t0 : p0;
    const b = target ? t1 : p1;
    return b.sub(a).divideScalar(EPS * Math.max(1e-3, T));
  }

  /** Tangent of key `j` in its own world. */
  private tangent(j: number, target: boolean): THREE.Vector3 {
    const n = this.track.keys.length;
    if (n < 2) return new THREE.Vector3();
    if (this.isDive(j)) return this.diveVelocity(j, false, target);
    if (this.isDive(j - 1 + n)) {
      const v = this.diveVelocity(j - 1 + n, true, target);
      const host = this.key(j - 1 + n).world;
      const link = this.space.link(host);
      const o = new THREE.Vector3().applyMatrix4(link.Minv);
      return v.applyMatrix4(link.Minv).sub(o);
    }
    const prev = this.key(j - 1 + n);
    const next = this.key(j + 1);
    const me = this.key(j);
    if (prev.world !== me.world || next.world !== me.world) return new THREE.Vector3();
    const dt = this.timeOf(j + 1 + n) - this.timeOf(j - 1 + n);
    const pa = target ? prev.target : prev.position;
    const pb = target ? next.target : next.position;
    return new THREE.Vector3().subVectors(pb, pa).divideScalar(Math.max(1e-3, dt));
  }

  private hermite(seg: number, s: number, T: number, target: boolean, out: THREE.Vector3): void {
    const a = this.key(seg);
    const b = this.key(seg + 1);
    const p0 = target ? a.target : a.position;
    const p1 = target ? b.target : b.position;
    const m0 = this.tangent(seg, target).multiplyScalar(T);
    const m1 = this.tangent(seg + 1, target).multiplyScalar(T);
    const s2 = s * s;
    const s3 = s2 * s;
    out
      .copy(p0)
      .multiplyScalar(2 * s3 - 3 * s2 + 1)
      .addScaledVector(m0, s3 - 2 * s2 + s)
      .addScaledVector(p1, -2 * s3 + 3 * s2)
      .addScaledVector(m1, s3 - s2);
  }

  /** Index of the segment containing time `t` (already wrapped into [0, duration)). */
  segmentAt(t: number): number {
    const keys = this.track.keys;
    const n = keys.length;
    const first = keys[0];
    if (!first || t < first.time) return n - 1;
    for (let i = n - 1; i >= 0; i--) {
      const k = keys[i];
      if (k && k.time <= t) return i;
    }
    return n - 1;
  }

  sample(time: number): TrackSample {
    const d = this.track.duration;
    const t = ((time % d) + d) % d;
    const n = this.track.keys.length;
    const seg = this.segmentAt(t);
    const a = this.key(seg);
    const b = this.key(seg + 1);
    const ta = this.timeOf(seg);
    let tt = t;
    if (tt < ta) tt += d;
    const T = Math.max(1e-3, this.timeOf(seg + 1) - ta);
    const s = n < 2 ? 0 : THREE.MathUtils.clamp((tt - ta) / T, 0, 1);
    const position = new THREE.Vector3();
    const target = new THREE.Vector3();
    let dive = -1;
    if (n < 2) {
      position.copy(a.position);
      target.copy(a.target);
    } else if (this.isDive(seg)) {
      this.diveAt(seg, s, position, target);
      dive = s;
    } else if (a.world !== b.world) {
      // Not a neighbouring world: hard cut at the end of the segment.
      position.copy(a.position);
      target.copy(a.target);
    } else {
      this.hermite(seg, s, T, false, position);
      this.hermite(seg, s, T, true, target);
    }
    const fov = lerp(a.fov, b.fov, smoothstep(0, 1, s));
    const roll = lerp(a.roll, b.roll, smoothstep(0, 1, s));
    return { world: a.world, position, target, fov, roll, allowExit: false, segment: seg, dive };
  }

  /** Times at which the camera passes through glass, with the world it enters. */
  crossings(): { time: number; to: WorldId }[] {
    const out: { time: number; to: WorldId }[] = [];
    const n = this.track.keys.length;
    for (let i = 0; i < n; i++) {
      if (!this.isDive(i)) continue;
      const a = this.key(i);
      const g = this.space.globe(a.world);
      const ta = this.timeOf(i);
      const T = this.timeOf(i + 1) - ta;
      const p = new THREE.Vector3();
      const q = new THREE.Vector3();
      let hit = 0.5;
      for (let k = 0; k <= 200; k++) {
        this.diveAt(i, k / 200, p, q);
        if (p.distanceTo(g.center) < g.radius) {
          hit = k / 200;
          break;
        }
      }
      out.push({ time: (ta + hit * T) % this.track.duration, to: this.key(i + 1).world });
    }
    return out;
  }
}
