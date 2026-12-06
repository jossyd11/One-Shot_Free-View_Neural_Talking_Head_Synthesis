import type { Tier } from '../music/analysis';

export type Vec3 = readonly [number, number, number];

/**
 * Arm pose as two directions in avatar space: shoulder->elbow ("upper") and elbow->wrist
 * ("fore"). x is written *outward for that arm* (so the same numbers mean the same pose on
 * either side), y is up, z is toward the camera. Directions, not joint angles, so one move
 * library fits any skeleton (Mixamo, VRM, Blender rigs…). This is the robot repo's pose-library
 * idea, made rig-independent.
 */
export interface ArmPose {
  upper: Vec3;
  fore: Vec3;
}

export interface Move {
  name: MoveName;
  /** Arm on the avatar's +x side, and on its -x side. */
  a: ArmPose;
  b: ArmPose;
  /** Torso yaw / roll (radians). */
  twist: number;
  lean: number;
  /** Variant used on every other beat while the move is held (pumping, waving). */
  alt?: Partial<Pick<Move, 'a' | 'b' | 'twist' | 'lean'>>;
  /** Whether a mirrored copy looks different (asymmetric moves). */
  mirrorable: boolean;
}

export type MoveName =
  | 'rest'
  | 'groove'
  | 'swing'
  | 'sway'
  | 'clap'
  | 'twist'
  | 'flex'
  | 'point'
  | 'handsUp'
  | 'raiseRoof'
  | 'dab';

const v = (x: number, y: number, z: number): Vec3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const arm = (upper: Vec3, fore: Vec3): ArmPose => ({ upper, fore });
const both = (p: ArmPose): { a: ArmPose; b: ArmPose } => ({ a: p, b: p });

const REST = arm(v(0.28, -1, 0.06), v(0.2, -1, 0.3));

export const MOVES: Readonly<Record<MoveName, Move>> = {
  rest: { name: 'rest', ...both(REST), twist: 0, lean: 0, mirrorable: false },
  groove: {
    name: 'groove',
    ...both(arm(v(0.3, -1, 0.18), v(0.15, -0.25, 1))),
    twist: 0,
    lean: 0,
    alt: both(arm(v(0.32, -1, 0.1), v(0.15, -0.65, 0.8))),
    mirrorable: false,
  },
  swing: {
    name: 'swing',
    a: arm(v(0.2, -0.8, 0.6), v(0.1, -0.35, 1)),
    b: arm(v(0.2, -0.92, -0.38), v(0.12, -0.95, -0.25)),
    twist: 0.12,
    lean: 0,
    mirrorable: true,
  },
  sway: {
    name: 'sway',
    a: arm(v(0.6, -0.8, 0.12), v(0.65, -0.4, 0.5)),
    b: arm(v(0.25, -1, 0.15), v(0.1, -0.5, 0.9)),
    twist: 0.08,
    lean: 0.09,
    mirrorable: true,
  },
  clap: {
    name: 'clap',
    ...both(arm(v(0.25, -0.55, 0.85), v(-0.65, 0.15, 0.8))),
    twist: 0,
    lean: 0,
    alt: both(arm(v(0.3, -0.6, 0.75), v(0.35, 0.05, 1))),
    mirrorable: false,
  },
  twist: {
    name: 'twist',
    ...both(arm(v(0.35, -0.5, 0.8), v(-0.2, 0.45, 0.85))),
    twist: 0.38,
    lean: 0,
    mirrorable: true,
  },
  flex: {
    name: 'flex',
    ...both(arm(v(1, 0.12, 0.05), v(0.05, 1, 0.15))),
    twist: 0,
    lean: 0,
    alt: both(arm(v(1, 0.05, 0.1), v(0.2, 1, 0.2))),
    mirrorable: false,
  },
  point: {
    name: 'point',
    a: arm(v(0.5, 0.85, 0.12), v(0.42, 0.9, 0.1)),
    b: arm(v(0.3, -1, 0.1), v(0.1, -1, 0.3)),
    twist: 0.1,
    lean: 0.12,
    alt: { b: arm(v(0.35, -0.9, 0.3), v(0.15, -0.6, 0.8)) },
    mirrorable: true,
  },
  handsUp: {
    name: 'handsUp',
    ...both(arm(v(0.35, 0.95, 0.02), v(0.15, 1, 0))),
    twist: 0,
    lean: 0,
    alt: both(arm(v(0.55, 0.8, 0.05), v(0.65, 0.75, 0))),
    mirrorable: false,
  },
  raiseRoof: {
    name: 'raiseRoof',
    ...both(arm(v(0.92, 0.2, 0.08), v(0.02, 1, 0.05))),
    twist: 0,
    lean: 0,
    alt: both(arm(v(0.88, 0.48, 0.05), v(0.1, 1, 0))),
    mirrorable: false,
  },
  dab: {
    name: 'dab',
    a: arm(v(0.82, 0.55, 0.15), v(0.62, 0.72, 0.15)),
    b: arm(v(-0.25, 0.55, 0.8), v(-0.9, 0.3, 0.3)),
    twist: 0.15,
    lean: 0.1,
    mirrorable: true,
  },
};

/** Moves that suit each energy tier (calm verses vs. the drop). */
export const POOLS: Readonly<Record<Tier, readonly MoveName[]>> = {
  low: ['groove', 'swing', 'sway'],
  mid: ['groove', 'clap', 'twist', 'swing', 'flex'],
  high: ['raiseRoof', 'point', 'handsUp', 'twist', 'clap', 'flex'],
};

/**
 * Vibe dance styles override the energy-based pools. 'auto' keeps Dance Studio's behaviour
 * (calm moves in quiet parts, big ones on the drop).
 */
export const STYLE_POOLS: Readonly<Record<'hype' | 'groove' | 'chill' | 'disco', readonly MoveName[]>> = {
  hype: ['raiseRoof', 'handsUp', 'point', 'flex', 'clap'],
  groove: ['groove', 'clap', 'swing', 'twist'],
  chill: ['sway', 'groove', 'swing'],
  disco: ['point', 'twist', 'sway', 'clap'],
};

/** End-of-phrase accent per tier. */
export const ACCENTS: Readonly<Record<Tier, readonly MoveName[]>> = {
  low: ['groove'],
  mid: ['clap', 'flex'],
  high: ['handsUp', 'dab'],
};

export const REST_POSE = REST;
