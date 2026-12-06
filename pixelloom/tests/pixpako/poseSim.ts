import type { MoveName } from '../../src/pixpako/input/motion';
import type { PoseRecording } from '../../src/pixpako/input/recording';

/**
 * Simulated camera sessions for the motion classifier. A stick figure is animated through the
 * setup-check script with realistic timing (a jump has a ~0.25 s dip before take-off and ~0.45 s
 * of flight), drawn into a camera frame of the given size, with tracking noise, then converted
 * to MediaPipe-style normalised landmarks. Real recordings (fixtures/*.json) complement these.
 */
export interface SimOptions {
  fps: number;
  width: number;
  height: number;
  /** Torso length as a fraction of frame height (0.3 = close, 0.14 = far away). */
  torso: number;
  /** Landmark jitter in pixels (MediaPipe on a webcam is typically 1-3 px). */
  noisePx: number;
  seed?: number;
}

interface Body {
  /** Hip centre offset in torso units: +x = the player's right (image left), +y = up. */
  x: number;
  y: number;
  /** 0 = standing tall, 1 = deep squat (knees forward, hips down). */
  bend: number;
  /** one: the player's right hand up; oneL: the left hand up. */
  arms: 'down' | 'guard' | 'up' | 'punch' | 'one' | 'oneL';
  knee: boolean;
}

export type Segment = { id: string; seconds: number; expect: MoveName | null; times?: number; forbid?: MoveName[]; body: (t: number) => Body };

const rest = (): Body => ({ x: 0, y: 0, bend: 0, arms: 'down', knee: false });
const STILL: MoveName[] = ['Left', 'Right', 'Jump', 'Squat', 'Kick', 'Punch'];

/** One jump starting at t=0: dip, take-off, flight, landing, recovery (in torso units). */
function jumpAt(t: number): Partial<Body> {
  if (t < 0) return {};
  if (t < 0.25) return { y: -0.28 * Math.sin((t / 0.25) * Math.PI * 0.5), bend: 0.45 * Math.sin((t / 0.25) * Math.PI * 0.5) };
  if (t < 0.33) {
    const k = (t - 0.25) / 0.08;
    return { y: -0.28 + 0.28 * k, bend: 0.45 * (1 - k) };
  }
  if (t < 0.78) {
    const f = (t - 0.33) / 0.45;
    return { y: 0.55 * 4 * f * (1 - f) };
  }
  if (t < 0.95) return { y: -0.15 * Math.sin(((t - 0.78) / 0.17) * Math.PI), bend: 0.25 * Math.sin(((t - 0.78) / 0.17) * Math.PI) };
  return {};
}

export const STAND_SCRIPT: readonly Segment[] = [
  { id: 'warmup', seconds: 1.2, expect: null, body: rest },
  { id: 'still', seconds: 2.5, expect: null, forbid: STILL, body: rest },
  { id: 'right', seconds: 2.2, expect: 'Right', times: 1, forbid: ['Left', 'Jump'], body: (t) => ({ ...rest(), x: 0.75 * Math.sin((t / 2.2) * Math.PI) }) },
  { id: 'left', seconds: 2.2, expect: 'Left', times: 1, forbid: ['Right', 'Jump'], body: (t) => ({ ...rest(), x: -0.75 * Math.sin((t / 2.2) * Math.PI) }) },
  { id: 'run', seconds: 2.4, expect: 'Run', times: 1, forbid: ['Left'], body: (t) => ({ ...rest(), x: 1.3 * Math.sin((t / 2.4) * Math.PI) }) },
  { id: 'jump', seconds: 3, expect: 'Jump', times: 2, forbid: ['Squat', 'Left', 'Right', 'Kick'], body: (t) => ({ ...rest(), ...jumpAt(t - 0.3), ...jumpAt(t - 1.7) }) },
  {
    id: 'squat',
    seconds: 3,
    expect: 'Squat',
    times: 1,
    forbid: ['Jump', 'Kick'],
    body: (t) => {
      const k = Math.min(1, t / 0.5) * Math.min(1, Math.max(0, (2.6 - t) / 0.4));
      return { ...rest(), y: -0.4 * k, bend: 0.8 * k };
    },
  },
  { id: 'knee', seconds: 2, expect: 'Kick', times: 1, forbid: ['Jump', 'Squat'], body: (t) => ({ ...rest(), knee: t > 0.5 && t < 1.3 }) },
  { id: 'punch', seconds: 2, expect: 'Punch', times: 1, forbid: ['Jump', 'Squat'], body: (t) => ({ ...rest(), arms: t > 0.5 && t < 1.3 ? 'punch' : 'down' }) },
  { id: 'block', seconds: 2, expect: 'Block', times: 1, forbid: ['Jump'], body: (t) => ({ ...rest(), arms: t > 0.4 && t < 1.6 ? 'guard' : 'down' }) },
  { id: 'dance', seconds: 2, expect: 'Dance', times: 1, forbid: ['Jump'], body: (t) => ({ ...rest(), arms: t > 0.3 && t < 1.6 ? 'up' : 'down' }) },
  { id: 'end', seconds: 1.5, expect: null, forbid: ['Left', 'Right', 'Jump', 'Squat'], body: rest },
];

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1e6) / 1e6;
  };
}

/** 33 landmarks in pixels for a body state (raw, un-mirrored camera image). */
function skeleton(b: Body, o: SimOptions): [number, number][] {
  const T = o.torso * o.height;
  // Player's right is image-left in a raw front camera.
  const hx = o.width / 2 - b.x * T;
  const hy = o.height * 0.62 - b.y * T;
  const bend = b.bend;
  const sy = hy - T * (1 - 0.15 * bend);
  const sw = T * 0.55;
  const thigh = T * 0.9;
  const shin = T * 0.9;
  const p: [number, number][] = Array.from({ length: 33 }, () => [hx, hy]);
  const set = (i: number, x: number, y: number): void => void (p[i] = [x, y]);
  set(0, hx, sy - T * 0.45);
  for (let i = 1; i <= 10; i++) set(i, hx + ((i % 2 ? -1 : 1) * T) / 10, sy - T * 0.45);
  set(11, hx + sw / 2, sy);
  set(12, hx - sw / 2, sy);
  set(23, hx + T * 0.2, hy);
  set(24, hx - T * 0.2, hy);
  // Knees go forward (towards the camera = little screen motion) and down; in a squat they rise relative to the hips.
  const kneeDrop = thigh * (1 - 0.75 * bend);
  set(25, hx + T * 0.2, b.knee ? hy + thigh * 0.15 : hy + kneeDrop);
  set(26, hx - T * 0.2, hy + kneeDrop);
  const ankleY = hy + kneeDrop + shin * (1 - 0.2 * bend);
  for (const [i, s] of [[27, 1], [28, -1], [29, 1], [30, -1], [31, 1], [32, -1]] as const) set(i, hx + s * T * 0.2, ankleY + (i > 28 ? T * 0.08 : 0));
  const arm = (side: 1 | -1, kind: Body['arms']): void => {
    const shx = hx + (side * sw) / 2;
    const [ex, ey, wx, wy] =
      kind === 'guard'
        ? [shx + side * T * 0.15, sy + T * 0.3, hx + side * T * 0.08, sy - T * 0.15]
        : kind === 'up'
          ? [shx + side * T * 0.15, sy - T * 0.5, shx + side * T * 0.1, sy - T * 1.1]
          : kind === 'punch' && side === 1
            ? [shx + T * 0.6, sy, shx + T * 1.25, sy + T * 0.02]
            : kind === 'one' && side === -1
              ? [shx - T * 0.1, sy - T * 0.5, shx - T * 0.05, sy - T * 1.1]
              : kind === 'oneL' && side === 1
                ? [shx + T * 0.1, sy - T * 0.5, shx + T * 0.05, sy - T * 1.1]
              : [shx + side * T * 0.08, sy + T * 0.55, shx + side * T * 0.1, sy + T * 1.05];
    set(side === 1 ? 13 : 14, ex, ey);
    set(side === 1 ? 15 : 16, wx, wy);
    for (const i of side === 1 ? [17, 19, 21] : [18, 20, 22]) set(i, wx, wy + T * 0.05);
  };
  arm(1, b.arms);
  arm(-1, b.arms);
  return p;
}

/** Renders the script into a PoseRecording (same format as real recordings). */
export function simulate(o: SimOptions, script: readonly Segment[] = STAND_SCRIPT): PoseRecording {
  const rand = rng(o.seed ?? 7);
  const gauss = (): number => Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());
  const frames: PoseRecording['frames'] = [];
  const labels: PoseRecording['labels'] = [];
  let t0 = 0;
  for (const seg of script) {
    if (seg.id !== 'warmup') labels.push({ id: seg.id, expect: seg.expect, times: seg.times, forbid: seg.forbid, from: t0, to: t0 + seg.seconds });
    t0 += seg.seconds;
  }
  const total = t0;
  for (let i = 0; i * (1 / o.fps) < total; i++) {
    const t = i / o.fps;
    let start = 0;
    const seg = script.find((s) => {
      if (t < start + s.seconds) return true;
      start += s.seconds;
      return false;
    })!;
    const body = seg.body(t - start);
    const pts = skeleton(body, o);
    frames.push({
      t: Math.round(t * 1e4) / 1e4,
      p: pts.flatMap(([x, y]) => [(x + gauss() * o.noisePx) / o.width, (y + gauss() * o.noisePx) / o.height, 0.95]),
    });
  }
  return { version: 1, profile: 'stand', mirror: true, aspect: o.width / o.height, createdAt: 'simulated', frames, labels };
}
