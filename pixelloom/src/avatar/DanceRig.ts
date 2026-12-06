import { Euler, Quaternion, Vector3, type Object3D } from 'three';
import type { DancePose } from '../dance/choreographer';
import type { ArmPose } from '../dance/moves';

export interface ArmChain {
  upper: Object3D;
  fore: Object3D;
  hand: Object3D;
}

export interface DanceRigParts {
  /** Avatar root: arm targets and torso angles are in this object's space. */
  root: Object3D;
  /** Arm on the avatar's +x side and -x side. */
  pos?: ArmChain | null;
  neg?: ArmChain | null;
  spine?: Object3D | null;
  chest?: Object3D | null;
  /** Bones the avatar's own clips (or other code) write every frame: blend from their value. */
  animated?: ReadonlySet<Object3D>;
}

/**
 * Applies a DancePose to any skeleton. Arms are solved by aiming bone directions (the same
 * trick used to relax T-poses), so moves are defined once and fit every rig. The result blends
 * with whatever the avatar was doing via `weight`, so dancing fades in and out smoothly.
 */
export class DanceRig {
  private readonly rest = new Map<Object3D, Quaternion>();
  private readonly qRoot = new Quaternion();
  private readonly qTorso = new Quaternion();
  private readonly qa = new Quaternion();
  private readonly qb = new Quaternion();
  private readonly va = new Vector3();
  private readonly vb = new Vector3();
  private readonly e = new Euler();
  private active = false;

  constructor(private readonly parts: DanceRigParts) {
    for (const o of this.bones()) this.rest.set(o, o.quaternion.clone());
  }

  get hasArms(): boolean {
    return !!(this.parts.pos || this.parts.neg);
  }

  private bones(): Object3D[] {
    const { pos, neg, spine, chest } = this.parts;
    return [pos?.upper, pos?.fore, neg?.upper, neg?.fore, spine, chest].filter((o): o is Object3D => !!o);
  }

  private base(o: Object3D): Quaternion {
    return this.parts.animated?.has(o) ? o.quaternion.clone() : this.rest.get(o)!.clone();
  }

  apply(pose: DancePose, weight: number): void {
    const w = Math.min(1, Math.max(0, weight));
    if (w <= 1e-3) {
      if (!this.active) return;
      // Fully faded out: put non-animated bones back exactly where they started.
      for (const o of this.bones()) if (!this.parts.animated?.has(o)) o.quaternion.copy(this.rest.get(o)!);
      this.active = false;
      return;
    }
    this.active = true;
    const { root, spine, chest } = this.parts;
    root.updateWorldMatrix(true, false);
    root.getWorldQuaternion(this.qRoot);

    // Torso: dip / twist / lean split between chest and spine, in avatar space.
    this.e.set(pose.dip * w, pose.twist * w, pose.lean * w, 'YXZ');
    this.qTorso.setFromEuler(this.e);
    if (chest && spine) {
      this.rotate(spine, 0.4);
      this.rotate(chest, 0.6);
    } else if (chest || spine) this.rotate((chest ?? spine)!, 1);

    // Arms follow the torso rotation (a twist turns the shoulders and the arms with them).
    if (this.parts.pos) this.aimArm(this.parts.pos, pose.pos, w);
    if (this.parts.neg) this.aimArm(this.parts.neg, pose.neg, w);
  }

  /** local' = parentWorld⁻¹ · (R · D^share · R⁻¹) · parentWorld · base */
  private rotate(bone: Object3D, share: number): void {
    const d = this.qa.identity().slerp(this.qTorso, share);
    d.premultiply(this.qRoot).multiply(this.qb.copy(this.qRoot).invert());
    const parent = bone.parent!.getWorldQuaternion(new Quaternion());
    const next = parent.clone().invert().multiply(d).multiply(parent).multiply(this.base(bone));
    bone.quaternion.copy(next);
    bone.updateWorldMatrix(false, true);
  }

  private aimArm(chain: ArmChain, target: ArmPose, w: number): void {
    this.aim(chain.upper, chain.fore, target.upper, w);
    this.aim(chain.fore, chain.hand, target.fore, w);
  }

  /** Rotates `bone` so the direction bone -> child matches `dir` (avatar space, after torso). */
  private aim(bone: Object3D, child: Object3D, dir: readonly [number, number, number], w: number): void {
    const base = this.base(bone);
    // Solve from rest every frame: deterministic, no twist drift from frame-to-frame solving.
    bone.quaternion.copy(this.rest.get(bone)!);
    bone.updateWorldMatrix(true, true);
    const from = child.getWorldPosition(this.va).sub(bone.getWorldPosition(this.vb));
    if (from.lengthSq() < 1e-12) {
      bone.quaternion.copy(base);
      return;
    }
    from.normalize();
    const to = new Vector3(dir[0], dir[1], dir[2]).applyQuaternion(this.qTorso).applyQuaternion(this.qRoot).normalize();
    const delta = new Quaternion().setFromUnitVectors(from, to);
    const world = bone.getWorldQuaternion(new Quaternion());
    const parent = bone.parent!.getWorldQuaternion(new Quaternion());
    const solved = parent.invert().multiply(delta.multiply(world));
    bone.quaternion.copy(base.slerp(solved, w));
    bone.updateWorldMatrix(false, true);
  }
}

/**
 * Finds both arm chains below the chest (chest -> collar -> upper -> fore -> hand), choosing the
 * longest chain on each side of the avatar. Works with generic bone names ("bone_7").
 */
export function findArmChains(chest: Object3D, exclude: Object3D | null, root: Object3D): { pos: ArmChain | null; neg: ArmChain | null } {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const local = (o: Object3D): Vector3 => o.getWorldPosition(new Vector3()).applyMatrix4(inv);
  const cx = local(chest).x;
  let pos: { chain: ArmChain; len: number } | null = null;
  let neg: { chain: ArmChain; len: number } | null = null;
  for (const collar of chest.children) {
    if (collar === exclude) continue;
    const upper = collar.children[0];
    const fore = upper?.children[0];
    const hand = fore?.children[0];
    if (!upper || !fore || !hand) continue;
    const pu = local(upper);
    const len = pu.distanceTo(local(fore)) + local(fore).distanceTo(local(hand));
    if (len < 1e-4) continue;
    const side = pu.x - cx;
    if (Math.abs(side) < 1e-4) continue;
    const entry = { chain: { upper, fore, hand }, len };
    if (side > 0 && (!pos || len > pos.len)) pos = entry;
    if (side < 0 && (!neg || len > neg.len)) neg = entry;
  }
  return { pos: pos?.chain ?? null, neg: neg?.chain ?? null };
}
