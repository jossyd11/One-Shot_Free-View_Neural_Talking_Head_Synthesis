import { OneEuroFilter } from '../tracking/OneEuroFilter';
import type { Vec3 } from '../dance/moves';
import { norm } from './solver';
import type { BodyPose, Tracked } from './types';

/**
 * Smooths a BodyPose over time with One Euro filters (steady when still, responsive when moving),
 * the same filter the face tracker uses. VNectModel used a fixed-gain Kalman filter per joint,
 * which lags on fast moves or jitters when still; One Euro adapts to speed.
 *
 * Parts that disappear (out of frame / low visibility) fade out instead of snapping: their last
 * value is held while their confidence decays.
 */
export class BodyFilter {
  private filters = new Map<string, OneEuroFilter[]>();
  private last = new Map<string, { value: unknown; confidence: number }>();
  smoothing = 0.5;

  reset(): void {
    this.filters.clear();
    this.last.clear();
  }

  private bank(key: string, n: number): OneEuroFilter[] {
    let f = this.filters.get(key);
    if (!f || f.length !== n) {
      f = Array.from({ length: n }, () => new OneEuroFilter());
      this.filters.set(key, f);
    }
    // smoothing 0 -> 8 Hz cutoff (snappy), 1 -> 0.6 Hz (very smooth)
    const minCutoff = 8 - this.smoothing * 7.4;
    for (const x of f) {
      x.minCutoff = minCutoff;
      x.beta = 0.8;
    }
    return f;
  }

  private vec(key: string, v: Vec3, t: number): Vec3 {
    const f = this.bank(key, 3);
    return norm([f[0]!.filter(v[0], t), f[1]!.filter(v[1], t), f[2]!.filter(v[2], t)]);
  }

  private nums(key: string, v: readonly number[], t: number): number[] {
    const f = this.bank(key, v.length);
    return v.map((x, i) => f[i]!.filter(x, t));
  }

  /** dt-based fade for parts that went missing (~0.35 s). */
  private part<T>(key: string, cur: Tracked<T> | null, dt: number, smooth: (v: T) => T): Tracked<T> | null {
    if (cur) {
      const value = smooth(cur.value);
      const prev = this.last.get(key)?.confidence ?? 0;
      const confidence = prev + (cur.confidence - prev) * (1 - Math.exp(-10 * dt));
      this.last.set(key, { value, confidence });
      return { value, confidence };
    }
    const held = this.last.get(key) as { value: T; confidence: number } | undefined;
    if (!held) return null;
    const confidence = held.confidence * Math.exp(-dt / 0.12);
    if (confidence < 0.02) {
      this.last.delete(key);
      for (const k of [...this.filters.keys()]) if (k.startsWith(key)) this.filters.delete(k);
      return null;
    }
    this.last.set(key, { value: held.value, confidence });
    return { value: held.value, confidence };
  }

  filter(p: BodyPose, t: number, dt: number): BodyPose {
    const arm = (k: string) => (a: { upper: Vec3; fore: Vec3 }) => ({ upper: this.vec(`${k}.u`, a.upper, t), fore: this.vec(`${k}.f`, a.fore, t) });
    const leg = (k: string) => (l: { upper: Vec3; lower: Vec3; foot: Vec3 }) => ({
      upper: this.vec(`${k}.u`, l.upper, t),
      lower: this.vec(`${k}.l`, l.lower, t),
      foot: this.vec(`${k}.f`, l.foot, t),
    });
    const hand = (k: string) => (h: { dir: Vec3; palm: Vec3; curls: [number, number, number, number, number] | null }) => ({
      dir: this.vec(`${k}.d`, h.dir, t),
      palm: this.vec(`${k}.p`, h.palm, t),
      curls: h.curls ? (this.nums(`${k}.c`, h.curls, t) as [number, number, number, number, number]) : null,
    });
    return {
      pos: this.part('pos', p.pos, dt, arm('pos')),
      neg: this.part('neg', p.neg, dt, arm('neg')),
      torso: this.part('torso', p.torso, dt, (v) => {
        const [twist, lean, dip] = this.nums('torso.a', [v.twist, v.lean, v.dip], t);
        return { twist: twist!, lean: lean!, dip: dip! };
      }),
      handPos: this.part('handPos', p.handPos, dt, hand('handPos')),
      handNeg: this.part('handNeg', p.handNeg, dt, hand('handNeg')),
      legPos: this.part('legPos', p.legPos, dt, leg('legPos')),
      legNeg: this.part('legNeg', p.legNeg, dt, leg('legNeg')),
      root: this.part('root', p.root, dt, (v) => {
        const [yaw, x, y] = this.nums('root.a', [v.yaw, v.x, v.y], t);
        return { yaw: yaw!, x: x!, y: y! };
      }),
    };
  }
}
