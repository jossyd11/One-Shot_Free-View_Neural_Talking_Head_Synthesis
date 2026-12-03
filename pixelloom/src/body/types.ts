import type { ArmPose, Vec3 } from '../dance/moves';

/** MediaPipe landmark (normalised image coords, or metres for world landmarks). */
export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface Tracked<T> {
  value: T;
  /** 0..1 how much to trust it (landmark visibility, smoothed). */
  confidence: number;
}

export interface LegPose {
  upper: Vec3;
  lower: Vec3;
  /** Ankle -> toes. */
  foot: Vec3;
}

export interface HandPose {
  /** Wrist -> middle-finger knuckle, avatar space. */
  dir: Vec3;
  /** Out of the palm, avatar space. */
  palm: Vec3;
  /** 0 = straight, 1 = fully curled. Thumb, index, middle, ring, pinky. */
  curls: [number, number, number, number, number] | null;
}

/**
 * Body pose in avatar space (+x = avatar's +x side, +y up, +z toward the camera). "pos" / "neg"
 * are the limbs on the avatar's +x / -x side, the same convention as Dance Studio.
 */
export interface BodyPose {
  pos: Tracked<ArmPose> | null;
  neg: Tracked<ArmPose> | null;
  torso: Tracked<{ twist: number; lean: number; dip: number }> | null;
  handPos: Tracked<HandPose> | null;
  handNeg: Tracked<HandPose> | null;
  legPos: Tracked<LegPose> | null;
  legNeg: Tracked<LegPose> | null;
  /** Full-body mode: body yaw and hip offset (fractions of body height). */
  root: Tracked<{ yaw: number; x: number; y: number }> | null;
}

export interface BodyState {
  pose: BodyPose;
  /** Overall blend 0..1 (fades in when tracking starts, out when you leave the frame). */
  weight: number;
}

export const EMPTY_BODY: BodyPose = Object.freeze({
  pos: null,
  neg: null,
  torso: null,
  handPos: null,
  handNeg: null,
  legPos: null,
  legNeg: null,
  root: null,
}) as BodyPose;
