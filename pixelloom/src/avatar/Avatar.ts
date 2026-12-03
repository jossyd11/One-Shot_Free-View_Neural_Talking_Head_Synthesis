import type { Object3D } from 'three';
import type { TrackingFrame } from '../tracking/types';
import type { Framing } from './framing';

export type GestureName = 'wave' | 'cheer' | 'clap';
export const GESTURES: readonly GestureName[] = ['wave', 'cheer', 'clap'];

export type LipSyncKind = 'visemes' | 'arkit' | 'vowels' | 'jaw' | 'none';

/** What a loaded model can do, shown to the user in the Avatar tab. */
export interface AvatarCapabilities {
  kind: 'builtin' | 'vrm' | 'glb';
  lipSync: LipSyncKind;
  /** Number of face shapes PIXELLOOM can drive. */
  faceShapes: number;
  blink: boolean;
  head: boolean;
  talkClips: number;
  gestures: GestureName[];
  /** Has arms the dance rig can drive (otherwise only bounce / sway / nod). */
  dance: boolean;
  /** Body parts webcam body tracking can drive. */
  body?: { arms: boolean; hands: boolean; fingers: boolean; legs: boolean };
}

export interface Avatar {
  readonly root: Object3D;
  /** Region of the model the camera should frame (avatar-root space). */
  readonly framing?: Framing;
  readonly capabilities?: AvatarCapabilities;
  /** Pose the avatar from a tracking frame. `dt` and `t` are in seconds. */
  apply(frame: TrackingFrame, dt: number, t: number): void;
  /** Play a one-shot body animation. Returns false if unsupported or busy. */
  playGesture?(name: GestureName): boolean;
  setColors?(skin: string, hair: string): void;
  dispose(): void;
}

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));
