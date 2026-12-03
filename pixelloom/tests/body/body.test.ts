import { describe, expect, it } from 'vitest';
import { Bone, Group, Quaternion, Vector3 } from 'three';
import { P, palmNormal, solveBody, solveHand, toAvatar } from '../../src/body/solver';
import { BodyFilter } from '../../src/body/BodyFilter';
import { BodyRig, findFingers, findLegChains } from '../../src/avatar/BodyRig';
import { findArmChains } from '../../src/avatar/DanceRig';
import type { Landmark } from '../../src/body/types';

/** A standing person in MediaPipe world coords (x right in image, y down, z away from camera). */
function person(o: { leftHandUp?: boolean; turn?: number } = {}): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.99 }));
  const set = (i: number, x: number, y: number, z = 0): void => void (lm[i] = { x, y, z, visibility: 0.99 });
  // The person's LEFT side appears on the image's RIGHT (+x) when facing the camera.
  set(P.lShoulder, 0.2, -0.5, o.turn ?? 0);
  set(P.rShoulder, -0.2, -0.5, -(o.turn ?? 0));
  set(P.lElbow, 0.25, o.leftHandUp ? -0.8 : -0.2);
  set(P.lWrist, 0.27, o.leftHandUp ? -1.05 : 0.05);
  set(P.rElbow, -0.25, -0.2);
  set(P.rWrist, -0.27, 0.05);
  set(P.lIndex, 0.27, 0.12, -0.02);
  set(P.lPinky, 0.3, 0.1, 0.02);
  set(P.rIndex, -0.27, 0.12, -0.02);
  set(P.rPinky, -0.3, 0.1, 0.02);
  set(P.lHip, 0.12, 0);
  set(P.rHip, -0.12, 0);
  set(P.lKnee, 0.13, 0.45);
  set(P.rKnee, -0.13, 0.45);
  set(P.lAnkle, 0.13, 0.9);
  set(P.rAnkle, -0.13, 0.9);
  set(P.lToe, 0.13, 0.95, -0.12);
  set(P.rToe, -0.13, 0.95, -0.12);
  return lm;
}
const image = (): Landmark[] => Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.6, z: 0, visibility: 0.99 }));

describe('solveBody', () => {
  it('maps image space to avatar space, flipping x in mirror view', () => {
    expect(toAvatar({ x: 1, y: 2, z: 3 }, false)).toEqual([1, -2, -3]);
    expect(toAvatar({ x: 1, y: 2, z: 3 }, true)).toEqual([-1, -2, -3]);
  });

  it('raising your left hand raises the avatar arm on the same screen side', () => {
    const lm = person({ leftHandUp: true });
    // Not mirrored: your left hand is on image-right, i.e. the avatar's +x side.
    const direct = solveBody(lm, image(), [], { mirror: false, fullBody: false });
    expect(direct.pos!.value.upper[1]).toBeGreaterThan(0.8);
    expect(direct.neg!.value.upper[1]).toBeLessThan(0);
    // Mirror (selfie) view: it appears on screen-left, the avatar's -x side.
    const mirrored = solveBody(lm, image(), [], { mirror: true, fullBody: false });
    expect(mirrored.neg!.value.upper[1]).toBeGreaterThan(0.8);
    expect(mirrored.pos!.value.upper[1]).toBeLessThan(0);
  });

  it('measures torso twist with the right sign and ignores legs in upper-body mode', () => {
    // +x-side shoulder toward the camera (world z negative = closer).
    const b = solveBody(person({ turn: -0.1 }), image(), [], { mirror: false, fullBody: false });
    expect(b.torso!.value.twist).toBeLessThan(-0.3); // rotating +x toward +z is negative yaw
    expect(b.legPos).toBeNull();
    const full = solveBody(person(), image(), [], { mirror: false, fullBody: true });
    expect(full.legPos!.value.upper[1]).toBeLessThan(-0.9); // legs point down
    expect(full.legPos!.value.foot[2]).toBeGreaterThan(0.5); // toes toward the camera
    expect(full.root).not.toBeNull();
  });

  it('drops parts below the visibility threshold', () => {
    const lm = person();
    lm[P.lWrist] = { ...lm[P.lWrist]!, visibility: 0.1 };
    const b = solveBody(lm, image(), [], { mirror: false, fullBody: false });
    expect(b.pos).toBeNull();
    expect(b.neg).not.toBeNull();
    expect(solveBody([], [], [], { mirror: false, fullBody: true }).torso).toBeNull();
  });
});

describe('hands', () => {
  const hand = (fist: boolean): Landmark[] => {
    const lm: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
    lm[0] = { x: 0, y: 0, z: 0 };
    const finger = (base: number, x: number): void => {
      for (let j = 0; j < 4; j++) {
        // Straight: continues upward (image -y). Fist: folds forward and back down.
        const y = fist ? [-0.08, -0.1, -0.08, -0.05][j]! : -0.08 - 0.03 * j;
        const z = fist ? [0, -0.02, -0.04, -0.03][j]! : 0;
        lm[base + j] = { x, y, z };
      }
    };
    finger(1, -0.04);
    finger(5, -0.02);
    finger(9, 0);
    finger(13, 0.02);
    finger(17, 0.04);
    return lm;
  };
  it('curls are ~0 for an open hand and high for a fist', () => {
    const open = solveHand(hand(false), true, false).curls!;
    const fist = solveHand(hand(true), true, false).curls!;
    for (let f = 1; f < 5; f++) {
      expect(open[f]).toBeLessThan(0.15);
      expect(fist[f]).toBeGreaterThan(0.6);
    }
  });
  it('palm normal flips with the side so it points out of the palm on both hands', () => {
    const a = palmNormal([1, 0, 1], [1, 0, -1], true);
    const b = palmNormal([-1, 0, 1], [-1, 0, -1], false);
    expect(a[1]).toBeCloseTo(-1); // T-pose, palms down
    expect(b[1]).toBeCloseTo(-1);
  });
});

describe('BodyFilter', () => {
  it('fades a part out over a few frames instead of snapping', () => {
    const f = new BodyFilter();
    const b = solveBody(person(), image(), [], { mirror: false, fullBody: false });
    for (let i = 0; i < 10; i++) f.filter(b, i / 30, 1 / 30);
    const gone = { ...b, pos: null };
    const c1 = f.filter(gone, 11 / 30, 1 / 30).pos!.confidence;
    const c2 = f.filter(gone, 12 / 30, 1 / 30).pos!.confidence;
    expect(c2).toBeLessThan(c1);
    let p = f.filter(gone, 13 / 30, 1 / 30).pos;
    for (let i = 14; i < 40 && p; i++) p = f.filter(gone, i / 30, 1 / 30).pos;
    expect(p).toBeNull();
  });
});

/** Mixamo-like rig: hips -> spine -> chest -> (neck, collars -> arms -> hands -> fingers), hips -> legs. */
function rig() {
  const root = new Group();
  const hips = new Bone();
  hips.name = 'Hips';
  hips.position.set(0, 1, 0);
  root.add(hips);
  const spine = new Bone();
  spine.position.set(0, 0.1, 0);
  hips.add(spine);
  const chest = new Bone();
  chest.position.set(0, 0.3, 0);
  spine.add(chest);
  const neck = new Bone();
  neck.position.set(0, 0.2, 0);
  chest.add(neck);
  const arm = (s: number, side: string) => {
    const collar = new Bone();
    collar.position.set(s * 0.05, 0.15, 0);
    const upper = new Bone();
    upper.position.set(s * 0.1, 0, 0);
    const fore = new Bone();
    fore.position.set(s * 0.25, 0, 0);
    const hand = new Bone();
    hand.name = `${side}Hand`;
    hand.position.set(s * 0.22, 0, 0);
    for (const [name, z] of [['Thumb', 0.04], ['Index', 0.02], ['Middle', 0], ['Ring', -0.02], ['Pinky', -0.04]] as const) {
      let parent: Bone = hand;
      for (let j = 1; j <= 3; j++) {
        const b = new Bone();
        b.name = `${side}Hand${name}${j}`;
        b.position.set(s * (j === 1 ? 0.08 : 0.03), 0, j === 1 ? z : 0);
        parent.add(b);
        parent = b;
      }
    }
    fore.add(hand);
    upper.add(fore);
    collar.add(upper);
    chest.add(collar);
  };
  arm(1, 'Left');
  arm(-1, 'Right');
  const leg = (s: number) => {
    const up = new Bone();
    up.position.set(s * 0.1, -0.05, 0);
    const low = new Bone();
    low.position.set(0, -0.45, 0);
    const foot = new Bone();
    foot.position.set(0, -0.45, 0);
    const toe = new Bone();
    toe.position.set(0, -0.05, 0.12);
    foot.add(toe);
    low.add(foot);
    up.add(low);
    hips.add(up);
  };
  leg(1);
  leg(-1);
  root.updateMatrixWorld(true);
  return { root, hips, spine, chest, neck };
}

describe('BodyRig', () => {
  it('finds fingers by name and legs structurally', () => {
    const { root, hips, spine, chest, neck } = rig();
    const arms = findArmChains(chest, neck, root);
    const f = findFingers(arms.pos!.hand)!;
    expect(f.map((c) => c?.length)).toEqual([3, 3, 3, 3, 3]);
    const legs = findLegChains(hips, spine, root);
    expect(legs.pos).not.toBeNull();
    expect(legs.neg).not.toBeNull();
    expect(legs.pos!.toe).not.toBeNull();
  });

  it('aims arms and legs at tracked directions and restores rest when tracking fades', () => {
    const { root, hips, spine, chest, neck } = rig();
    const arms = findArmChains(chest, neck, root);
    const legs = findLegChains(hips, spine, root);
    const r = new BodyRig({
      root, ...arms, spine, chest, legPos: legs.pos, legNeg: legs.neg,
      fingersPos: findFingers(arms.pos!.hand), fingersNeg: findFingers(arms.neg!.hand),
    });
    expect(r.capabilities).toEqual({ arms: true, hands: true, fingers: true, legs: true });
    const restQ = arms.pos!.upper.quaternion.clone();
    const pose = solveBody(person({ leftHandUp: true }), image(), [], { mirror: false, fullBody: true });
    r.apply(pose, { weight: 1, fresh: () => false });
    root.updateMatrixWorld(true);
    const dir = arms.pos!.fore.getWorldPosition(new Vector3()).sub(arms.pos!.upper.getWorldPosition(new Vector3())).normalize();
    const want = new Vector3(...pose.pos!.value.upper);
    expect(dir.angleTo(want)).toBeLessThan(0.05 + (1 - pose.pos!.confidence)); // confidence-weighted blend
    const legDir = legs.pos!.lower.getWorldPosition(new Vector3()).sub(legs.pos!.upper.getWorldPosition(new Vector3())).normalize();
    expect(legDir.y).toBeLessThan(-0.9);
    r.apply(pose, { weight: 0, fresh: () => false });
    expect(arms.pos!.upper.quaternion.angleTo(restQ)).toBeLessThan(1e-9);
    expect(chest.quaternion.angleTo(new Quaternion())).toBeLessThan(1e-9);
  });
});
