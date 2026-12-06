import { describe, expect, it } from 'vitest';
import { Bone, Group, Quaternion, Vector3 } from 'three';
import type { TrackAnalysis } from '../../src/music/analysis';
import { beatAt } from '../../src/music/beatClock';
import { danceAt, poseForStep, slerpDir, stepFor, IDLE_POSE } from '../../src/dance/choreographer';
import { MOVES, POOLS, ACCENTS, type MoveName } from '../../src/dance/moves';
import { DanceRig, findArmChains } from '../../src/avatar/DanceRig';

const song = (o: Partial<TrackAnalysis> = {}): TrackAnalysis => ({
  version: 1, duration: 60, bpm: 120, tempoConfidence: 0.8,
  beats: Array.from({ length: 116 }, (_, i) => 1 + i * 0.5), downbeat: 0,
  energyCurve: Array.from({ length: 240 }, (_, i) => (i < 120 ? 0.2 : 0.9)), energyHop: 0.25,
  sections: [{ start: 0, end: 30, energy: 0.2, tier: 'low' }, { start: 30, end: 60, energy: 0.9, tier: 'high' }],
  energy: 0.7, danceability: 0.8, valence: 0.6, key: 'C', mode: 'major', mood: 'Upbeat', ...o,
});

describe('beatAt', () => {
  const a = song();
  it('finds beat, phase, bar position and energy', () => {
    const b = beatAt(a, 3.25); // beats at 1, 1.5, … -> index 4, halfway to the next
    expect(b).toMatchObject({ index: 4, beatInBar: 0, bar: 1 });
    expect(b.phase).toBeCloseTo(0.5);
    expect(b.period).toBeCloseTo(0.5);
    expect(b.energy).toBe(0.2);
    expect(beatAt(a, 40).section?.tier).toBe('high');
  });
  it('respects the downbeat offset', () => {
    expect(beatAt(song({ downbeat: 1 }), 1.5).beatInBar).toBe(0);
    expect(beatAt(song({ downbeat: 1 }), 1.0).beatInBar).toBe(3);
  });
  it('extrapolates before the first and after the last beat, and without beats', () => {
    const before = beatAt(a, 0.25);
    expect(before.index).toBe(-2);
    expect(before.phase).toBeCloseTo(0.5);
    expect(beatAt(a, 59.75).index).toBe(117);
    const none = beatAt(song({ beats: [], bpm: 100 }), 1.5);
    expect(none.index).toBe(2);
    expect(none.period).toBeCloseTo(0.6);
  });
});

describe('choreography', () => {
  it('is deterministic per seed and varies across seeds', () => {
    const run = (seed: number): string => Array.from({ length: 64 }, (_, i) => stepFor(i, 0, 'high', seed).move).join(',');
    expect(run(1)).toBe(run(1));
    expect(new Set([1, 2, 3, 4, 5].map(run)).size).toBeGreaterThan(1);
  });

  it('follows 8-beat phrases: A, mirrored A, B, accent on beat 8', () => {
    for (let phrase = 0; phrase < 6; phrase++) {
      const s = Array.from({ length: 8 }, (_, p) => stepFor(phrase * 8 + p, 0, 'high', 42));
      expect(s[0]!.move).toBe(s[1]!.move);
      expect(s[2]!.move).toBe(s[0]!.move);
      expect(s[2]!.mirrored).toBe(MOVES[s[0]!.move].mirrorable);
      expect(s[4]!.move).not.toBe(s[0]!.move);
      expect(ACCENTS.high).toContain(s[7]!.move);
      expect(s.filter((x) => x.alt).length).toBeGreaterThan(0);
    }
  });

  it('only uses moves from the tier pool (plus accents)', () => {
    for (const tier of ['low', 'mid', 'high'] as const) {
      const allowed = new Set<MoveName>([...POOLS[tier], ...ACCENTS[tier]]);
      for (let i = -16; i < 200; i++) expect(allowed.has(stepFor(i, 3, tier, 9).move)).toBe(true);
    }
  });

  it('mirroring swaps arms and flips torso direction', () => {
    const p = poseForStep({ move: 'point', mirrored: false, alt: false });
    const m = poseForStep({ move: 'point', mirrored: true, alt: false });
    expect(p.pos.upper[1]).toBeGreaterThan(0.5); // +x arm points up
    expect(m.neg.upper[1]).toBeGreaterThan(0.5); // mirrored: -x arm points up
    expect(m.neg.upper[0]).toBeLessThan(0); // and outward on its own side
    expect(m.twist).toBeCloseTo(-p.twist);
  });

  it('produces unit vectors and lands each move on its beat', () => {
    const a = song();
    for (let t = 0; t < 60; t += 0.137) {
      const { pose } = danceAt(a, t, { intensity: 1, seed: 3 });
      for (const v of [pose.pos.upper, pose.pos.fore, pose.neg.upper, pose.neg.fore]) {
        expect(Math.hypot(...v)).toBeCloseTo(1, 5);
      }
      expect(Number.isFinite(pose.dip + pose.nod + pose.twist + pose.lean)).toBe(true);
    }
    // At (just after) a beat, the pose equals that beat's step (no blending yet).
    const t = a.beats[40]! + 0.001;
    const { pose, step } = danceAt(a, t, { intensity: 1, seed: 3 });
    const expected = poseForStep(step);
    expect(pose.pos.upper[1]).toBeCloseTo(expected.pos.upper[1], 1);
    expect(pose.pulse).toBeGreaterThan(0.95);
  });

  it('calm sections move less than the drop', () => {
    const a = song();
    const reach = (t: number): number => {
      const { pose } = danceAt(a, t, { intensity: 1, seed: 1 });
      return Math.max(pose.pos.upper[1], pose.neg.upper[1]);
    };
    const calm = Math.max(...Array.from({ length: 40 }, (_, i) => reach(2 + i * 0.5)));
    const drop = Math.max(...Array.from({ length: 40 }, (_, i) => reach(32 + i * 0.5)));
    expect(drop).toBeGreaterThan(calm + 0.5); // arms go up in the drop
  });

  it('intensity 0 keeps the avatar at rest', () => {
    const { pose } = danceAt(song(), 40, { intensity: 0, seed: 1 });
    expect(pose.pos.upper).toEqual(IDLE_POSE.pos.upper);
    expect(pose.bounce).toBe(0);
  });

  it('slerpDir handles opposite vectors', () => {
    expect(slerpDir([1, 0, 0], [-1, 0, 0], 0.5)).toEqual([1, 0, 0]);
  });
});

/** Chest with two T-pose arms, like a Mixamo rig, under a root that may be rotated. */
function rig(rootYaw = 0) {
  const root = new Group();
  root.rotation.y = rootYaw;
  const spine = new Bone();
  const chest = new Bone();
  chest.position.set(0, 0.3, 0);
  spine.add(chest);
  root.add(spine);
  const neck = new Bone();
  neck.position.set(0, 0.2, 0);
  chest.add(neck);
  const arm = (side: number) => {
    const collar = new Bone();
    collar.position.set(side * 0.05, 0.15, 0);
    const upper = new Bone();
    upper.position.set(side * 0.1, 0, 0);
    const fore = new Bone();
    fore.position.set(side * 0.25, 0, 0);
    const hand = new Bone();
    hand.position.set(side * 0.22, 0, 0);
    fore.add(hand);
    upper.add(fore);
    collar.add(upper);
    chest.add(collar);
  };
  arm(1);
  arm(-1);
  root.updateMatrixWorld(true);
  return { root, spine, chest, neck };
}

const dirOf = (a: { getWorldPosition(v: Vector3): Vector3 }, b: { getWorldPosition(v: Vector3): Vector3 }, root: Group): Vector3 =>
  b.getWorldPosition(new Vector3()).sub(a.getWorldPosition(new Vector3())).applyQuaternion(root.getWorldQuaternion(new Quaternion()).invert()).normalize();

describe('DanceRig', () => {
  it('finds both arm chains structurally', () => {
    const { root, chest, neck } = rig();
    const c = findArmChains(chest, neck, root);
    expect(c.pos!.upper.position.x).toBeGreaterThan(0);
    expect(c.neg!.upper.position.x).toBeLessThan(0);
  });

  it.each([0, Math.PI / 3])('aims arms at the requested directions (root yaw %f)', (yaw) => {
    const { root, spine, chest, neck } = rig(yaw);
    const { pos, neg } = findArmChains(chest, neck, root);
    const dr = new DanceRig({ root, pos, neg, spine, chest });
    const pose = { ...IDLE_POSE, ...poseForStep({ move: 'dab', mirrored: false, alt: false }), twist: 0, lean: 0 };
    dr.apply(pose, 1);
    root.updateMatrixWorld(true);
    const angle = (a: Vector3, b: readonly number[]): number => a.angleTo(new Vector3(b[0], b[1], b[2]).normalize());
    expect(angle(dirOf(pos!.upper, pos!.fore, root), pose.pos.upper)).toBeLessThan(0.02);
    expect(angle(dirOf(pos!.fore, pos!.hand, root), pose.pos.fore)).toBeLessThan(0.02);
    expect(angle(dirOf(neg!.upper, neg!.fore, root), pose.neg.upper)).toBeLessThan(0.02);
    expect(angle(dirOf(neg!.fore, neg!.hand, root), pose.neg.fore)).toBeLessThan(0.02);
  });

  it('is stable across frames and returns exactly to rest when faded out', () => {
    const { root, spine, chest, neck } = rig();
    const { pos, neg } = findArmChains(chest, neck, root);
    const before = pos!.upper.quaternion.clone();
    const dr = new DanceRig({ root, pos, neg, spine, chest });
    const pose = { ...IDLE_POSE, ...poseForStep({ move: 'raiseRoof', mirrored: false, alt: false }), twist: 0.3 };
    dr.apply(pose, 1);
    const first = pos!.upper.quaternion.clone();
    for (let i = 0; i < 50; i++) dr.apply(pose, 1);
    expect(pos!.upper.quaternion.angleTo(first)).toBeLessThan(1e-6); // no drift
    dr.apply(pose, 0);
    expect(pos!.upper.quaternion.angleTo(before)).toBeLessThan(1e-9);
    expect(chest.quaternion.angleTo(new Quaternion())).toBeLessThan(1e-9);
  });

  it('half weight lands between the base pose and the dance pose', () => {
    const { root, spine, chest, neck } = rig();
    const { pos, neg } = findArmChains(chest, neck, root);
    const dr = new DanceRig({ root, pos, neg, spine, chest });
    const pose = { ...IDLE_POSE, ...poseForStep({ move: 'handsUp', mirrored: false, alt: false }) };
    dr.apply(pose, 1);
    const full = pos!.upper.quaternion.clone();
    dr.apply(pose, 0.5);
    const half = pos!.upper.quaternion.angleTo(new Quaternion());
    expect(half).toBeGreaterThan(0.1);
    expect(half).toBeLessThan(full.angleTo(new Quaternion()));
  });

  it('twist rotates the chest and the arms follow', () => {
    const { root, spine, chest, neck } = rig();
    const { pos, neg } = findArmChains(chest, neck, root);
    const dr = new DanceRig({ root, pos, neg, spine, chest });
    dr.apply({ ...IDLE_POSE, twist: 0.4 }, 1);
    root.updateMatrixWorld(true);
    const fwd = new Vector3(0, 0, 1).applyQuaternion(chest.getWorldQuaternion(new Quaternion()));
    expect(Math.atan2(fwd.x, fwd.z)).toBeCloseTo(0.4, 2);
  });
});
