import type { DanceState } from '../dance/choreographer';
import type { BodyPose } from '../body/types';

/** Tracked body for avatars: pose, overall weight, and how much the arms may override a dance. */
export interface BodyFrame {
  pose: BodyPose;
  weight: number;
  armWeight: number;
}

/** ARKit-style blendshape weights keyed by MediaPipe category name (0..1). */
export type Blendshapes = Record<string, number>;

export interface HeadPose {
  /** radians */
  pitch: number;
  yaw: number;
  roll: number;
}

/** VRM-standard mouth shapes (0..1), produced by audio or text lip-sync. */
export interface Visemes {
  aa: number;
  ih: number;
  ou: number;
  ee: number;
  oh: number;
}

export const VISEME_KEYS: readonly (keyof Visemes)[] = ['aa', 'ih', 'ou', 'ee', 'oh'];
export const ZERO_VISEMES: Readonly<Visemes> = Object.freeze({ aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 });

export type EmotionName = 'happy' | 'sad' | 'angry' | 'surprised' | 'relaxed';
export const EMOTIONS: readonly EmotionName[] = ['happy', 'sad', 'angry', 'surprised', 'relaxed'];

export interface Emotion {
  name: EmotionName;
  weight: number;
}

/** Normalised input for avatars: face tracking merged with lip-sync and emotion. */
export interface TrackingFrame {
  hasFace: boolean;
  blendshapes: Blendshapes;
  head: HeadPose;
  /** Gaze in -1..1 (x: avatar looks to screen-right, y: up). */
  gaze: { x: number; y: number };
  visemes: Visemes;
  emotion: Emotion | null;
  /** Beat-synced dance from the music player (null when not dancing). */
  dance: DanceState | null;
  /** Webcam body tracking (null when off). */
  body: BodyFrame | null;
}

export interface RawTracking {
  blendshapes: Blendshapes;
  /** Column-major 4x4 facial transformation matrix. */
  matrix: ArrayLike<number> | null;
}

export const EMPTY_FRAME: TrackingFrame = Object.freeze({
  hasFace: false,
  blendshapes: {},
  head: { pitch: 0, yaw: 0, roll: 0 },
  gaze: { x: 0, y: 0 },
  visemes: ZERO_VISEMES,
  emotion: null,
  dance: null,
  body: null,
}) as TrackingFrame;
