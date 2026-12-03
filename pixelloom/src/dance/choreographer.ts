import type { Tier, TrackAnalysis } from '../music/analysis';
import { beatAt, sectionForBeat, type BeatInfo } from '../music/beatClock';
import { ACCENTS, MOVES, POOLS, REST_POSE, STYLE_POOLS, type ArmPose, type Move, type MoveName, type Vec3 } from './moves';
import type { DanceStyle } from '../vibes/library';

/** Arm targets on the avatar's +x and -x sides, in avatar space (x is real, not outward). */
export interface DancePose {
  pos: ArmPose;
  neg: ArmPose;
  twist: number;
  lean: number;
  /** Forward torso dip on the beat (radians). */
  dip: number;
  /** Head nod (radians, positive = chin down). */
  nod: number;
  /** 0..~1.5 vertical bounce amount. */
  bounce: number;
  /** 1 on the beat, decaying to 0: drives beat zoom and UI. */
  pulse: number;
  /** Strong on downbeats. */
  accent: number;
}

export interface DanceState {
  pose: DancePose;
  /** 0..1 blend between the avatar's own animation and the dance. */
  weight: number;
}

export interface Step {
  move: MoveName;
  mirrored: boolean;
  alt: boolean;
}

/** Small integer hash (deterministic choreography per song + seed). */
export function hash(...n: number[]): number {
  let h = 2166136261;
  for (const x of n) {
    h ^= x | 0;
    h = Math.imul(h, 16777619);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/**
 * Which move happens on beat `index`. Moves follow 8-beat phrases from the downbeat:
 *   high/mid: A A' | mirror(A) mirror(A)' | B B' | mirror(B) | accent
 *   low:      A A' A A' | mirror(A) …  (slower changes when the music is calm)
 * The robot repo picked random moves every beat; phrases read as choreography instead.
 */
export function stepFor(index: number, downbeat: number, tier: Tier, seed: number, style: DanceStyle = 'auto'): Step {
  const rel = index - downbeat;
  const phrase = Math.floor(rel / 8);
  const pos = mod(rel, 8);
  // A vibe style replaces the energy pools; chill stays in slow 4-beat changes.
  const pool = style === 'auto' ? POOLS[tier] : STYLE_POOLS[style];
  if (style === 'chill') tier = 'low';
  else if (style === 'hype') tier = 'high';
  const m1 = pool[hash(seed, phrase, 1, tier.length) % pool.length]!;
  let m2 = pool[hash(seed, phrase, 2, tier.length) % pool.length]!;
  if (m2 === m1) m2 = pool[(pool.indexOf(m1) + 1) % pool.length]!;
  const alt = pos % 2 === 1;
  if (tier === 'low') return { move: m1, mirrored: pos >= 4 && MOVES[m1].mirrorable, alt };
  if (pos <= 1) return { move: m1, mirrored: false, alt };
  if (pos <= 3) return { move: m1, mirrored: MOVES[m1].mirrorable, alt };
  if (pos <= 5) return { move: m2, mirrored: false, alt };
  if (pos === 6) return { move: m2, mirrored: MOVES[m2].mirrorable, alt: false };
  const accents = ACCENTS[tier];
  return { move: accents[mod(phrase, accents.length)]!, mirrored: mod(phrase, 2) === 1, alt: false };
}

const toPos = (p: ArmPose): ArmPose => p;
const toNeg = (p: ArmPose): ArmPose => ({ upper: [-p.upper[0], p.upper[1], p.upper[2]], fore: [-p.fore[0], p.fore[1], p.fore[2]] });

/** Resolves a step to concrete +x/-x arm targets and torso angles. */
export function poseForStep(step: Step): { pos: ArmPose; neg: ArmPose; twist: number; lean: number } {
  const m: Move = MOVES[step.move];
  const a = (step.alt && m.alt?.a) || m.a;
  const b = (step.alt && m.alt?.b) || m.b;
  const twist = step.alt && m.alt?.twist !== undefined ? m.alt.twist : m.twist;
  const lean = step.alt && m.alt?.lean !== undefined ? m.alt.lean : m.lean;
  return step.mirrored
    ? { pos: toPos(b), neg: toNeg(a), twist: -twist, lean: -lean }
    : { pos: toPos(a), neg: toNeg(b), twist, lean };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function slerpDir(a: Vec3, b: Vec3, t: number): Vec3 {
  const x = lerp(a[0], b[0], t);
  const y = lerp(a[1], b[1], t);
  const z = lerp(a[2], b[2], t);
  const l = Math.hypot(x, y, z);
  // Opposite directions: fall back to the start so we never return a zero vector.
  return l > 1e-6 ? [x / l, y / l, z / l] : a;
}
const lerpArm = (a: ArmPose, b: ArmPose, t: number): ArmPose => ({ upper: slerpDir(a.upper, b.upper, t), fore: slerpDir(a.fore, b.fore, t) });
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export interface DanceOptions {
  /** 0..1.5 user intensity. */
  intensity: number;
  seed: number;
  style?: DanceStyle;
}

const REST_POS = toPos(REST_POSE);
const REST_NEG = toNeg(REST_POSE);

/**
 * Full-body pose for the current moment. Each move *lands on* its beat: the transition to the
 * next beat's pose happens in the second half of the current beat (anticipation), so hits read
 * as on-beat even with a little rendering latency.
 */
export function danceAt(a: TrackAnalysis, t: number, opts: DanceOptions): { pose: DancePose; beat: BeatInfo; step: Step } {
  const beat = beatAt(a, t);
  const tierAt = (i: number): Tier => sectionForBeat(a, i)?.tier ?? 'mid';
  const style = opts.style ?? 'auto';
  const cur = stepFor(beat.index, a.downbeat, tierAt(beat.index), opts.seed, style);
  const next = stepFor(beat.index + 1, a.downbeat, tierAt(beat.index + 1), opts.seed, style);
  const p0 = poseForStep(cur);
  const p1 = poseForStep(next);
  const s = smoothstep(0.5, 1, beat.phase);

  const e = beat.energy;
  const k = Math.max(0, opts.intensity);
  // Quieter passages stay closer to rest; the drop goes all the way.
  const amp = Math.min(1, (0.55 + 0.45 * e) * Math.min(1, k));
  const posArm = lerpArm(REST_POS, lerpArm(p0.pos, p1.pos, s), amp);
  const negArm = lerpArm(REST_NEG, lerpArm(p0.neg, p1.neg, s), amp);

  const pulse = Math.exp(-beat.phase * 7);
  const barPhase = beat.beatInBar + beat.phase;
  const sway = 0.06 * Math.sin(Math.PI * barPhase) * (0.5 + e) * k;
  return {
    beat,
    step: cur,
    pose: {
      pos: posArm,
      neg: negArm,
      twist: lerp(p0.twist, p1.twist, s) * amp,
      lean: lerp(p0.lean, p1.lean, s) * amp + sway,
      dip: 0.07 * (0.4 + e) * k * pulse,
      nod: 0.13 * (0.3 + e) * k * pulse,
      bounce: (0.3 + e) * k * pulse,
      pulse,
      accent: beat.beatInBar === 0 ? pulse : pulse * 0.35,
    },
  };
}

/** Neutral pose (used before the music starts and while fading out). */
export const IDLE_POSE: DancePose = Object.freeze({
  pos: REST_POS,
  neg: REST_NEG,
  twist: 0,
  lean: 0,
  dip: 0,
  nod: 0,
  bounce: 0,
  pulse: 0,
  accent: 0,
}) as DancePose;
