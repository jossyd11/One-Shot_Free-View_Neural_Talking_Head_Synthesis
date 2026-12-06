import { Euler, Quaternion, Vector3, type Object3D } from 'three';
import type { Vec3 } from '../dance/moves';
import type { BodyPose, HandPose } from '../body/types';
import type { ArmChain } from './DanceRig';

export interface LegChain {
  upper: Object3D;
  lower: Object3D;
  foot: Object3D;
  toe: Object3D | null;
}

/** Up to 3 segments per finger, base first. Order: thumb, index, middle, ring, pinky. */
export type FingerChains = (Object3D[] | null)[];

export interface BodyRigParts {
  root: Object3D;
  pos?: ArmChain | null;
  neg?: ArmChain | null;
  fingersPos?: FingerChains | null;
  fingersNeg?: FingerChains | null;
  legPos?: LegChain | null;
  legNeg?: LegChain | null;
  spine?: Object3D | null;
  chest?: Object3D | null;
}

export interface BodyApplyOptions {
  /** Overall blend 0..1. */
  weight: number;
  /** Bones something else wrote this frame (clips, dance): blend from their current value. */
  fresh: (bone: Object3D) => boolean;
  /** Arms only blend in this much (e.g. less while the dance leads). */
  armWeight?: number;
}

// Max bend per finger segment (radians) at curl = 1.
const FINGER_BEND = [0.9, 1.25, 0.9];
const THUMB_BEND = [0.5, 0.7, 0.7];

/**
 * Drives a skeleton from a tracked BodyPose by aiming bones (the same direction-matching idea as
 * DanceRig and as ThreeDPose's VNectModel). Blends over whatever already moved the bones.
 */
export class BodyRig {
  private readonly rest = new Map<Object3D, Quaternion>();
  /** Palm normal in the hand bone's local space, measured from the bind pose. */
  private readonly palmLocal = new Map<Object3D, Vector3>();
  private readonly qRoot = new Quaternion();
  private readonly qTorso = new Quaternion();
  private readonly e = new Euler();
  private touched = new Set<Object3D>();

  constructor(private readonly parts: BodyRigParts) {
    for (const o of this.bones()) this.rest.set(o, o.quaternion.clone());
    parts.root.updateWorldMatrix(true, true);
    for (const [chain, fingers, pos] of [
      [parts.pos, parts.fingersPos, true],
      [parts.neg, parts.fingersNeg, false],
    ] as const) {
      const hand = chain?.hand;
      const index = fingers?.[1]?.[0];
      const pinky = fingers?.[4]?.[0] ?? fingers?.[3]?.[0];
      if (!hand || !index || !pinky) continue;
      const w = hand.getWorldPosition(new Vector3());
      const n = new Vector3()
        .crossVectors(index.getWorldPosition(new Vector3()).sub(w), pinky.getWorldPosition(new Vector3()).sub(w))
        .normalize();
      if (pos) n.negate(); // see solver.palmNormal: flip so it points out of the palm on both sides
      // World -> avatar-root space so it matches the solver, then -> hand local.
      const handWorld = hand.getWorldQuaternion(new Quaternion());
      this.palmLocal.set(hand, n.applyQuaternion(handWorld.invert()));
    }
  }

  get capabilities(): { arms: boolean; hands: boolean; fingers: boolean; legs: boolean } {
    const p = this.parts;
    return {
      arms: !!(p.pos || p.neg),
      hands: !!(p.pos?.hand || p.neg?.hand),
      fingers: this.palmLocal.size > 0,
      legs: !!(p.legPos || p.legNeg),
    };
  }

  private bones(): Object3D[] {
    const p = this.parts;
    const list: (Object3D | null | undefined)[] = [p.spine, p.chest];
    for (const a of [p.pos, p.neg]) list.push(a?.upper, a?.fore, a?.hand);
    for (const l of [p.legPos, p.legNeg]) list.push(l?.upper, l?.lower, l?.foot);
    for (const f of [p.fingersPos, p.fingersNeg]) for (const c of f ?? []) list.push(...(c ?? []));
    return [...new Set(list.filter((o): o is Object3D => !!o))];
  }

  private base(o: Object3D, fresh: (b: Object3D) => boolean): Quaternion {
    return fresh(o) ? o.quaternion.clone() : this.rest.get(o)!.clone();
  }

  apply(pose: BodyPose, opts: BodyApplyOptions): void {
    const W = Math.min(1, Math.max(0, opts.weight));
    const { root, spine, chest } = this.parts;
    if (W <= 1e-3) {
      // Faded out: restore bones nothing else is driving.
      for (const o of this.touched) if (!opts.fresh(o)) o.quaternion.copy(this.rest.get(o)!);
      this.touched.clear();
      return;
    }
    root.updateWorldMatrix(true, false);
    root.getWorldQuaternion(this.qRoot);

    // Torso
    const t = pose.torso;
    const tw = t ? W * t.confidence : 0;
    this.e.set((t?.value.dip ?? 0) * tw, (t?.value.twist ?? 0) * tw, (t?.value.lean ?? 0) * tw, 'YXZ');
    this.qTorso.setFromEuler(this.e);
    if (chest && spine) {
      this.rotate(spine, 0.4, opts.fresh);
      this.rotate(chest, 0.6, opts.fresh);
    } else if (chest || spine) this.rotate((chest ?? spine)!, 1, opts.fresh);

    // Arms + hands + fingers. Arm targets are absolute (world-facing) directions, so the torso
    // rotation above is already accounted for by solving in avatar space.
    const armW = W * (opts.armWeight ?? 1);
    const sides = [
      [this.parts.pos, pose.pos, pose.handPos, this.parts.fingersPos],
      [this.parts.neg, pose.neg, pose.handNeg, this.parts.fingersNeg],
    ] as const;
    for (const [chain, arm, hand, fingers] of sides) {
      if (!chain) continue;
      const aw = arm ? armW * arm.confidence : 0;
      this.aim(chain.upper, chain.fore, arm?.value.upper, aw, opts.fresh);
      this.aim(chain.fore, chain.hand, arm?.value.fore, aw, opts.fresh);
      const hw = hand ? armW * hand.confidence : 0;
      this.aimHand(chain.hand, fingers, hand?.value ?? null, hw, opts.fresh);
      this.curl(chain.hand, fingers, hand?.value.curls ?? null, hw, opts.fresh, chain === this.parts.pos);
    }

    // Legs
    for (const [chain, leg] of [
      [this.parts.legPos, pose.legPos],
      [this.parts.legNeg, pose.legNeg],
    ] as const) {
      if (!chain) continue;
      const lw = leg ? W * leg.confidence : 0;
      this.aim(chain.upper, chain.lower, leg?.value.upper, lw, opts.fresh);
      this.aim(chain.lower, chain.foot, leg?.value.lower, lw, opts.fresh);
      if (chain.toe) this.aim(chain.foot, chain.toe, leg?.value.foot, lw, opts.fresh);
    }
  }

  /** local' = parentWorld⁻¹ · (R · D^share · R⁻¹) · parentWorld · base */
  private rotate(bone: Object3D, share: number, fresh: (b: Object3D) => boolean): void {
    const d = new Quaternion().slerp(this.qTorso, share);
    d.premultiply(this.qRoot).multiply(this.qRoot.clone().invert());
    const parent = bone.parent!.getWorldQuaternion(new Quaternion());
    bone.quaternion.copy(parent.clone().invert().multiply(d).multiply(parent).multiply(this.base(bone, fresh)));
    bone.updateWorldMatrix(false, true);
    this.touched.add(bone);
  }

  /** Aims bone -> child along `dir` (avatar space); w = 0 leaves the base pose. */
  private aim(bone: Object3D, child: Object3D, dir: Vec3 | undefined, w: number, fresh: (b: Object3D) => boolean): void {
    const base = this.base(bone, fresh);
    if (!dir || w <= 1e-3) {
      if (!fresh(bone) && this.touched.has(bone)) {
        bone.quaternion.copy(base);
        bone.updateWorldMatrix(false, true);
      }
      return;
    }
    bone.quaternion.copy(base);
    bone.updateWorldMatrix(true, true);
    const from = child.getWorldPosition(new Vector3()).sub(bone.getWorldPosition(new Vector3()));
    if (from.lengthSq() < 1e-12) return;
    from.normalize();
    const to = new Vector3(dir[0], dir[1], dir[2]).applyQuaternion(this.qRoot).normalize();
    const delta = new Quaternion().setFromUnitVectors(from, to);
    const world = bone.getWorldQuaternion(new Quaternion());
    const parent = bone.parent!.getWorldQuaternion(new Quaternion());
    const solved = parent.invert().multiply(delta.multiply(world));
    bone.quaternion.copy(base.slerp(solved, Math.min(1, w)));
    bone.updateWorldMatrix(false, true);
    this.touched.add(bone);
  }

  /** Hand: aim at the middle knuckle, then twist around that axis so the palm faces correctly. */
  private aimHand(hand: Object3D, fingers: FingerChains | null | undefined, h: HandPose | null, w: number, fresh: (b: Object3D) => boolean): void {
    const child = fingers?.[2]?.[0] ?? fingers?.[1]?.[0] ?? hand.children[0];
    if (!child) return;
    this.aim(hand, child, h?.dir, w, fresh);
    const palm = this.palmLocal.get(hand);
    if (!h || !palm || w <= 1e-3) return;
    const axis = child.getWorldPosition(new Vector3()).sub(hand.getWorldPosition(new Vector3())).normalize();
    const handWorld = hand.getWorldQuaternion(new Quaternion());
    const cur = palm.clone().applyQuaternion(handWorld);
    const target = new Vector3(h.palm[0], h.palm[1], h.palm[2]).applyQuaternion(this.qRoot);
    // Project both onto the plane perpendicular to the hand axis and measure the signed angle.
    cur.addScaledVector(axis, -cur.dot(axis));
    target.addScaledVector(axis, -target.dot(axis));
    if (cur.lengthSq() < 1e-8 || target.lengthSq() < 1e-8) return;
    cur.normalize();
    target.normalize();
    const ang = Math.atan2(new Vector3().crossVectors(cur, target).dot(axis), cur.dot(target));
    const twist = new Quaternion().setFromAxisAngle(axis, ang * Math.min(1, w));
    const parent = hand.parent!.getWorldQuaternion(new Quaternion());
    hand.quaternion.copy(parent.invert().multiply(twist.multiply(handWorld)));
    hand.updateWorldMatrix(false, true);
  }

  /** Curls each finger toward the palm. */
  private curl(
    hand: Object3D,
    fingers: FingerChains | null | undefined,
    curls: HandPose['curls'],
    w: number,
    fresh: (b: Object3D) => boolean,
    _pos: boolean,
  ): void {
    const palmL = this.palmLocal.get(hand);
    if (!fingers || !palmL) return;
    const palm = palmL.clone().applyQuaternion(hand.getWorldQuaternion(new Quaternion()));
    fingers.forEach((segs, f) => {
      if (!segs) return;
      const c = curls ? curls[f]! : 0;
      segs.forEach((seg, i) => {
        const base = this.base(seg, fresh);
        seg.quaternion.copy(base);
        if (!curls || w <= 1e-3) {
          seg.updateWorldMatrix(false, true);
          return;
        }
        seg.updateWorldMatrix(true, true);
        const next = segs[i + 1] ?? seg.children[0];
        if (!next) return;
        const dir = next.getWorldPosition(new Vector3()).sub(seg.getWorldPosition(new Vector3())).normalize();
        // Rotating dir about (dir × palm) moves the fingertip toward the palm.
        const axis = new Vector3().crossVectors(dir, palm);
        if (axis.lengthSq() < 1e-8) return;
        axis.normalize();
        const bend = (f === 0 ? THUMB_BEND : FINGER_BEND)[i] ?? 0.8;
        const q = new Quaternion().setFromAxisAngle(axis, c * bend * Math.min(1, w));
        const world = seg.getWorldQuaternion(new Quaternion());
        const parent = seg.parent!.getWorldQuaternion(new Quaternion());
        seg.quaternion.copy(parent.invert().multiply(q.multiply(world)));
        seg.updateWorldMatrix(false, true);
        this.touched.add(seg);
      });
    });
  }
}

// ---------------------------------------------------------------- rig discovery

const FINGER_PATTERNS = [/thumb/i, /index/i, /middle/i, /ring/i, /pinky|little/i];

/** Finger chains under a hand bone, by name (Mixamo, VRM, Blender, CC). Null if none found. */
export function findFingers(hand: Object3D): FingerChains | null {
  const chains: FingerChains = FINGER_PATTERNS.map((re) => {
    const start = hand.children.find((c) => re.test(c.name));
    if (!start) return null;
    const segs: Object3D[] = [start];
    let cur = start;
    while (segs.length < 3 && cur.children[0] && re.test(cur.children[0].name)) {
      cur = cur.children[0];
      segs.push(cur);
    }
    return segs;
  });
  return chains.filter(Boolean).length >= 3 ? chains : null;
}

/** Leg chains under the hips (hips -> upper -> lower -> foot -> toe), longest per side. */
export function findLegChains(hips: Object3D, exclude: Object3D | null, root: Object3D): { pos: LegChain | null; neg: LegChain | null } {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const local = (o: Object3D): Vector3 => o.getWorldPosition(new Vector3()).applyMatrix4(inv);
  const cx = local(hips).x;
  let pos: { c: LegChain; len: number } | null = null;
  let neg: { c: LegChain; len: number } | null = null;
  for (const upper of hips.children) {
    if (upper === exclude) continue;
    const lower = upper.children[0];
    const foot = lower?.children[0];
    if (!lower || !foot) continue;
    const pu = local(upper);
    const pl = local(lower);
    const pf = local(foot);
    // Legs point down.
    if (pl.y >= pu.y || pf.y >= pl.y) continue;
    const len = pu.distanceTo(pl) + pl.distanceTo(pf);
    const side = pu.x - cx;
    if (Math.abs(side) < 1e-4) continue;
    const entry = { c: { upper, lower, foot, toe: foot.children[0] ?? null }, len };
    if (side > 0 && (!pos || len > pos.len)) pos = entry;
    if (side < 0 && (!neg || len > neg.len)) neg = entry;
  }
  return { pos: pos?.c ?? null, neg: neg?.c ?? null };
}
