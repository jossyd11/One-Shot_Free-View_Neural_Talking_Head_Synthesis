import { describe, expect, it } from 'vitest';
import { AnimationClip, Bone, Euler, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';
import { classifyClips, findBone, isGreeting } from '../../src/avatar/rig';
import { fitCamera, framingFromBox, LOOMIE_FRAMING } from '../../src/avatar/framing';
import { relaxArms, trimBindPose } from '../../src/avatar/GlbAvatar';

/** Node names as three.js sees them in the Pizzarophuges GLB ("mixamorig:Head" is sanitised). */
const NODES = ['mixamorigHead', 'mixamorigNeck', 'bone_12', 'bone_3', 'bone_0', 'node_0', 'Armature'];
const CLIPS = [
  'Idle', 'Hello_Wave', 'Two_Hand_Cheer', 'Applause', 'Talk_Explain', 'Talk_Agree', 'Talk_Emphasis',
  'Conversation_Demo', 'Running', 'Walking', 'Sword_Judgment', 'Pizzarophuges_Idle',
];

describe('findBone', () => {
  it('finds Mixamo head and neck', () => {
    expect(findBone(NODES, 'head')).toBe('mixamorigHead');
    expect(findBone(NODES, 'neck')).toBe('mixamorigNeck');
    expect(findBone(NODES, 'jaw')).toBeNull();
  });
  it('handles other rig conventions and skips helper bones', () => {
    expect(findBone(['J_Bip_C_Head', 'J_Bip_C_HeadTop_End', 'J_Bip_C_Neck'], 'head')).toBe('J_Bip_C_Head');
    expect(findBone(['DEF-forehead', 'DEF-head'], 'head')).toBe('DEF-head');
    expect(findBone(['Bip01 Head', 'Bip01 Neck1'], 'neck')).toBe('Bip01 Neck1');
    expect(findBone(['head_ik', 'Head'], 'head')).toBe('Head');
    expect(findBone(['Jaw', 'Jaw_end'], 'jaw')).toBe('Jaw');
  });
});

describe('classifyClips', () => {
  it('picks idle, talk and gestures and ignores locomotion/demo', () => {
    expect(classifyClips(CLIPS)).toEqual({
      idle: 'Idle',
      talk: ['Talk_Explain', 'Talk_Agree', 'Talk_Emphasis'],
      gestures: { wave: 'Hello_Wave', cheer: 'Two_Hand_Cheer', clap: 'Applause' },
    });
    expect(classifyClips(['Walk_Idle_Loop', 'Breathing_Idle']).idle).toBe('Breathing_Idle');
    expect(classifyClips([])).toEqual({ idle: null, talk: [], gestures: {} });
  });
});

describe('isGreeting', () => {
  it.each([['Hello chat!', true], ['hey there', true], ['Welcome back', true], ['Good evening everyone', true], ['They said hello', false], ['Highway', false]])(
    '%s', (t, ok) => expect(isGreeting(t)).toBe(ok),
  );
});

describe('framing', () => {
  it('reproduces the original Loomie camera', () => {
    const p = fitCamera(LOOMIE_FRAMING, 16 / 9, 30, 1, 0);
    expect(p.position[1]).toBeCloseTo(0.1, 5);
    expect(p.position[2]).toBeCloseTo(8.4, 1);
    expect(p.target).toEqual([0, -0.35, 0]);
  });
  it('backs off for portrait so the width still fits, and zoom moves closer', () => {
    const land = fitCamera(LOOMIE_FRAMING, 16 / 9, 30, 1, 0).position[2];
    expect(fitCamera(LOOMIE_FRAMING, 9 / 16, 30, 1, 0).position[2]).toBeGreaterThan(land);
    expect(fitCamera(LOOMIE_FRAMING, 16 / 9, 30, 2, 0).position[2]).toBeCloseTo(land / 2);
  });
  it('frames head to thigh for a 1 m model with feet at the origin', () => {
    const f = framingFromBox([-0.48, 0, -0.15], [0.48, 1.05, 0.14]);
    expect(f.cy + f.height / 2).toBeGreaterThan(1.05); // head fully in view
    expect(f.cy - f.height / 2).toBeGreaterThan(0.1); // feet cropped
    expect(f.width).toBeLessThanOrEqual(1.05 * 0.7 + 1e-9); // T-pose arm span doesn't shrink the shot
  });
});

describe('relaxArms', () => {
  it('lowers T-pose upper arms and leaves the neck alone', () => {
    const chest = new Bone();
    const neck = new Bone();
    neck.position.set(0, 0.2, 0);
    chest.add(neck);
    const arm = (side: number): Bone => {
      const collar = new Bone();
      collar.position.set(side * 0.05, 0.15, 0);
      const upper = new Bone();
      upper.position.set(side * 0.1, 0, 0);
      const fore = new Bone();
      fore.position.set(side * 0.25, 0, 0); // pointing sideways = T-pose
      upper.add(fore);
      collar.add(upper);
      chest.add(collar);
      return fore;
    };
    const left = arm(1);
    const right = arm(-1);
    chest.updateMatrixWorld(true);
    expect(relaxArms(neck)).toHaveLength(2);
    chest.updateMatrixWorld(true);
    for (const fore of [left, right]) {
      const upper = fore.parent!;
      const dir = fore.getWorldPosition(new Vector3()).sub(upper.getWorldPosition(new Vector3())).normalize();
      expect(dir.y).toBeLessThan(-0.9); // now hangs down
      expect(Math.sign(dir.x)).toBe(Math.sign(upper.position.x)); // slightly outward on its own side
    }
    expect(neck.quaternion.equals(new Quaternion())).toBe(true);
    expect(relaxArms(neck)).toHaveLength(0); // idempotent: already relaxed
  });
});

describe('trimBindPose', () => {
  const bind = new Map([['arm', new Quaternion()]]);
  const q = (deg: number): number[] => new Quaternion().setFromEuler(new Euler(0, 0, (deg * Math.PI) / 180)).toArray();
  const clip = (degs: number[]): AnimationClip => {
    const times = degs.map((_, i) => (i / (degs.length - 1)) * 2);
    return new AnimationClip('Talk', 2, [new QuaternionKeyframeTrack('arm.quaternion', times, degs.flatMap(q))]);
  };

  it('cuts the bind-pose lead-in and tail of a clip', () => {
    const out = trimBindPose(clip([0, 10, 60, 70, 65, 60, 10, 0]), bind);
    expect(out.duration).toBeLessThan(1.6);
    expect(out.duration).toBeGreaterThan(0.5);
    const first = new Quaternion().fromArray(out.tracks[0]!.values as unknown as number[], 0);
    expect(first.angleTo(new Quaternion())).toBeGreaterThan(0.3);
    expect(out.tracks[0]!.times[0]).toBeGreaterThanOrEqual(0);
  });

  it('leaves clips that never visit the bind pose unchanged', () => {
    const c = clip([60, 70, 65, 60]);
    expect(trimBindPose(c, bind)).toBe(c);
    const still = clip([0, 0, 0]);
    expect(trimBindPose(still, bind)).toBe(still);
  });
});
