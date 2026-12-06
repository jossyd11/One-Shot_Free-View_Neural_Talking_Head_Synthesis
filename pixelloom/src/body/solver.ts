import type { Vec3 } from '../dance/moves';
import type { BodyPose, HandPose, Landmark, LegPose, Tracked } from './types';

/**
 * Turns MediaPipe Pose / Hand landmarks into avatar bone directions.
 *
 * Same idea as ThreeDPose / VNectModel's retargeting (each bone points from its joint to the
 * child joint, the body's forward comes from the shoulder/hip triangle), but output as
 * directions so PIXELLOOM's direction-aiming rig fits any skeleton.
 */

// MediaPipe Pose landmark indices.
export const P = {
  nose: 0,
  lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lPinky: 17, rPinky: 18, lIndex: 19, rIndex: 20, lThumb: 21, rThumb: 22,
  lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28, lHeel: 29, rHeel: 30, lToe: 31, rToe: 32,
} as const;

// MediaPipe Hand landmark indices: [base, ..., tip] per finger.
export const FINGERS: readonly (readonly number[])[] = [
  [1, 2, 3, 4], // thumb
  [5, 6, 7, 8], // index
  [9, 10, 11, 12], // middle
  [13, 14, 15, 16], // ring
  [17, 18, 19, 20], // pinky
];

export interface SolveOptions {
  /** Selfie view: the avatar mirrors you like a mirror (same as the face tracker's setting). */
  mirror: boolean;
  /** Legs and root motion only in full-body mode. */
  fullBody: boolean;
  /** Landmarks below this visibility are ignored. */
  minVisibility?: number;
}

export interface HandInput {
  /** World landmarks (metres, around the hand's centre). */
  world: Landmark[];
  /** Image landmarks (0..1), used to pair the hand with a pose wrist. */
  image: Landmark[];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
const angle = (a: Vec3, b: Vec3): number => {
  const la = len(a);
  const lb = len(b);
  if (la < 1e-9 || lb < 1e-9) return 0;
  return Math.acos(Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb))));
};
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * MediaPipe world space (x right in the image, y down, z away from the camera) to avatar space
 * (+y up, +z toward the camera). In mirror (selfie) view x is flipped so the avatar moves like
 * your reflection, matching the face tracker.
 */
export function toAvatar(l: Landmark, mirror: boolean): Vec3 {
  return [mirror ? -l.x : l.x, -l.y, -l.z];
}

const vis = (l: Landmark | undefined): number => (l ? (l.visibility ?? 1) : 0);

/** Solves the body pose from one frame of Pose (and optional Hand) landmarks. */
export function solveBody(world: Landmark[], image: Landmark[], hands: HandInput[], opts: SolveOptions): BodyPose {
  const minVis = opts.minVisibility ?? 0.5;
  const W = (i: number): Vec3 => toAvatar(world[i]!, opts.mirror);
  const conf = (...ids: number[]): number => Math.min(...ids.map((i) => vis(world[i])));
  const ok = (c: number): boolean => c >= minVis;
  const tracked = <T>(value: T, c: number): Tracked<T> | null => (ok(c) ? { value, confidence: clamp01((c - minVis) / (1 - minVis) * 0.7 + 0.3) } : null);

  if (world.length < 33) {
    return { pos: null, neg: null, torso: null, handPos: null, handNeg: null, legPos: null, legNeg: null, root: null };
  }

  // Which of your arms ends up on the avatar's +x side depends on mirroring.
  const lOnPos = W(P.lShoulder)[0] > W(P.rShoulder)[0];
  const side = (pos: boolean) =>
    pos === lOnPos
      ? { sh: P.lShoulder, el: P.lElbow, wr: P.lWrist, pinky: P.lPinky, index: P.lIndex, hip: P.lHip, knee: P.lKnee, ankle: P.lAnkle, toe: P.lToe }
      : { sh: P.rShoulder, el: P.rElbow, wr: P.rWrist, pinky: P.rPinky, index: P.rIndex, hip: P.rHip, knee: P.rKnee, ankle: P.rAnkle, toe: P.rToe };

  const arm = (pos: boolean) => {
    const s = side(pos);
    const upper = norm(sub(W(s.el), W(s.sh)));
    const fore = norm(sub(W(s.wr), W(s.el)));
    // Elbow must be visible for the upper arm; wrist for the forearm. Use the weaker one.
    return tracked({ upper, fore }, conf(s.sh, s.el, s.wr));
  };

  // Torso from the shoulder line (twist, lean) and the hips -> shoulders line (dip).
  const posSh = W(side(true).sh);
  const negSh = W(side(false).sh);
  const d = sub(posSh, negSh);
  const twist = Math.atan2(-d[2], d[0]);
  const lean = Math.atan2(d[1], Math.hypot(d[0], d[2]));
  const midSh = scale(add(posSh, negSh), 0.5);
  const midHip = scale(add(W(P.lHip), W(P.rHip)), 0.5);
  const up = sub(midSh, midHip);
  const dip = Math.atan2(up[2], up[1]);
  const torsoConf = conf(P.lShoulder, P.rShoulder);
  // Hips are often below the frame for seated streamers: then only twist/lean are trusted.
  const hipsSeen = ok(conf(P.lHip, P.rHip));
  const torso = tracked({ twist, lean, dip: hipsSeen ? dip : 0 }, torsoConf);

  // Hands: prefer the Hand Landmarker (fingers + accurate palm); fall back to Pose's hand points.
  const handFor = (pos: boolean): Tracked<HandPose> | null => {
    const s = side(pos);
    const wristImg = image[s.wr];
    let best: HandInput | null = null;
    let bestD = 0.12; // max distance (image units) between the hand and the pose wrist
    for (const h of hands) {
      const w = h.image[0];
      if (!w || !wristImg) continue;
      const dd = Math.hypot(w.x - wristImg.x, w.y - wristImg.y);
      if (dd < bestD) {
        bestD = dd;
        best = h;
      }
    }
    if (best && best.world.length >= 21) return { value: solveHand(best.world, pos, opts.mirror), confidence: 1 };
    const c = conf(s.wr, s.index, s.pinky);
    if (!ok(c)) return null;
    const wr = W(s.wr);
    const toIndex = sub(W(s.index), wr);
    const toPinky = sub(W(s.pinky), wr);
    return tracked({ dir: norm(add(toIndex, toPinky)), palm: palmNormal(toIndex, toPinky, pos), curls: null }, c);
  };

  const leg = (pos: boolean): Tracked<LegPose> | null => {
    if (!opts.fullBody) return null;
    const s = side(pos);
    const v: LegPose = {
      upper: norm(sub(W(s.knee), W(s.hip))),
      lower: norm(sub(W(s.ankle), W(s.knee))),
      foot: norm(sub(W(s.toe), W(s.ankle))),
    };
    return tracked(v, conf(s.hip, s.knee, s.ankle));
  };

  // Root (full body): body yaw from the hip line; hip offset from the image (world landmarks are
  // hip-centred, so they can't tell where you are in the room).
  let root: BodyPose['root'] = null;
  if (opts.fullBody && hipsSeen && image.length >= 33) {
    const hp = W(side(true).hip);
    const hn = W(side(false).hip);
    const hd = sub(hp, hn);
    const hx = (image[P.lHip]!.x + image[P.rHip]!.x) / 2;
    const hy = (image[P.lHip]!.y + image[P.rHip]!.y) / 2;
    root = tracked({ yaw: Math.atan2(-hd[2], hd[0]), x: (opts.mirror ? 0.5 - hx : hx - 0.5), y: 0.5 - hy }, conf(P.lHip, P.rHip));
  }

  return {
    pos: arm(true),
    neg: arm(false),
    torso,
    handPos: handFor(true),
    handNeg: handFor(false),
    legPos: leg(true),
    legNeg: leg(false),
    root,
  };
}

/**
 * Palm normal (out of the palm) from wrist->index and wrist->pinky. The cross product points out
 * of the back of the hand for one side and out of the palm for the other, so flip by side.
 */
export function palmNormal(toIndex: Vec3, toPinky: Vec3, posSide: boolean): Vec3 {
  const n = norm(cross(toIndex, toPinky));
  return posSide ? scale(n, -1) : n;
}

/** Hand pose and finger curls from Hand Landmarker world landmarks. */
export function solveHand(world: Landmark[], posSide: boolean, mirror: boolean): HandPose {
  const H = (i: number): Vec3 => toAvatar(world[i]!, mirror);
  const wrist = H(0);
  const toIndex = sub(H(5), wrist);
  const toPinky = sub(H(17), wrist);
  const curls = FINGERS.map((f) => {
    // Sum of the bend angles along the finger, normalised (≈ 2.4 rad for a full fist).
    const a = sub(H(f[1]!), H(f[0]!));
    const b = sub(H(f[2]!), H(f[1]!));
    const c = sub(H(f[3]!), H(f[2]!));
    const base = f === FINGERS[0] ? sub(H(f[0]!), wrist) : sub(H(f[0]!), wrist);
    const bend = angle(base, a) + angle(a, b) + angle(b, c);
    return clamp01((bend - 0.25) / 2.2);
  }) as HandPose['curls'];
  return { dir: norm(sub(H(9), wrist)), palm: palmNormal(toIndex, toPinky, posSide), curls };
}
