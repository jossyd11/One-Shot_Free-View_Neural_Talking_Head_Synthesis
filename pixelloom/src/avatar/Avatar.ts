import type { Object3D } from 'three';
import type { TrackingFrame } from '../tracking/types';

export interface Avatar {
  readonly root: Object3D;
  /** Pose the avatar from a tracking frame. `dt` and `t` are in seconds. */
  apply(frame: TrackingFrame, dt: number, t: number): void;
  setColors?(skin: string, hair: string): void;
  dispose(): void;
}

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));
