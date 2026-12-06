import { Quaternion, Vector3, type Object3D } from 'three';
import type { Box } from '../core/types';

/**
 * Hands on rungs: a small CCD solver turns the shoulder and elbow so each hand reaches its grip
 * point, and the fingers curl round the rung. Used while climbing and hanging, on top of the held
 * placeholder pose (until real climbing clips are retargeted onto the rig).
 */

/** Ladder rungs (world/game metres): first rung height above the bottom, spacing, and depth. Shared with World.ladder(). */
export const RUNG = Object.freeze({ first: 0.3, spacing: 0.35, z: -0.22, hold: 0.17 });

/** PIXPAKO's proportions (fractions of his height), measured on the rig: shoulder height and arm reach. */
export const BODY = Object.freeze({ shoulder: 0.55, reach: 0.2 });

const tmpJ = new Vector3();
const tmpE = new Vector3();
const tmpA = new Vector3();
const tmpB = new Vector3();
const q = new Quaternion();
const qWorld = new Quaternion();
const qParent = new Quaternion();

/**
 * Cyclic coordinate descent: rotate each joint (end of chain first) so the effector moves towards
 * the target. Each joint turns at most `maxStep` radians per pass, so poses stay natural.
 * Returns the remaining distance (m).
 */
export function reach(joints: readonly Object3D[], effector: Object3D, target: Vector3, iterations = 8, maxStep = 0.6): number {
  for (let it = 0; it < iterations; it++) {
    for (let k = joints.length - 1; k >= 0; k--) {
      const j = joints[k]!;
      j.getWorldPosition(tmpJ);
      effector.getWorldPosition(tmpE);
      tmpA.subVectors(tmpE, tmpJ);
      tmpB.subVectors(target, tmpJ);
      if (tmpA.lengthSq() < 1e-10 || tmpB.lengthSq() < 1e-10) continue;
      tmpA.normalize();
      tmpB.normalize();
      const angle = Math.acos(Math.max(-1, Math.min(1, tmpA.dot(tmpB))));
      if (angle < 1e-4) continue;
      q.setFromUnitVectors(tmpA, tmpB);
      if (angle > maxStep) q.slerp(new Quaternion(), 1 - maxStep / angle);
      // World rotation change -> local: local' = parentWorld^-1 * q * jointWorld.
      j.getWorldQuaternion(qWorld);
      qWorld.premultiply(q);
      if (j.parent) j.parent.getWorldQuaternion(qParent);
      else qParent.identity();
      j.quaternion.copy(qParent.invert().multiply(qWorld));
      j.updateMatrixWorld(true);
    }
    effector.getWorldPosition(tmpE);
    if (tmpE.distanceTo(target) < 0.005) break;
  }
  effector.getWorldPosition(tmpE);
  return tmpE.distanceTo(target);
}

/** Curls finger bones (rotation about their local X axis, the Mixamo hinge), thumbs less. */
export function curl(fingers: readonly Object3D[], amount: number): void {
  for (const f of fingers) {
    const thumb = /Thumb/i.test(f.name);
    f.rotateX(thumb ? amount * 0.35 : amount);
  }
}

/**
 * Where each hand holds on (world/game metres), for a climber whose feet are at y and whose
 * height is h. Climbing: hands on the rungs nearest reach height, left on one parity and right on
 * the other, so they move hand over hand as the climber rises. Hanging: both hands on the top edge.
 * PIXPAKO faces the surface (back to camera), so his left hand is on screen left.
 */
export function gripPoints(box: Box, y: number, h: number, hang: boolean): { left: Vector3; right: Vector3 } {
  const cx = box.x + box.w / 2;
  const top = box.y + box.h;
  if (hang) {
    return { left: new Vector3(cx - RUNG.hold, top, RUNG.z + 0.05), right: new Vector3(cx + RUNG.hold, top, RUNG.z + 0.05) };
  }
  const rungY = (i: number): number => Math.min(top - 0.05, box.y + RUNG.first + i * RUNG.spacing);
  // The highest rung the arms reach from the shoulder goes to one hand, the rung below to the
  // other; which hand has which follows the rung's parity, so they swap (hand over hand) as he rises.
  const reachY = y + h * (BODY.shoulder + BODY.reach * 0.8);
  const idx = Math.max(0, Math.floor((reachY - box.y - RUNG.first) / RUNG.spacing));
  const below = Math.max(0, idx - 1);
  const even = idx % 2 === 0 ? idx : below;
  const odd = idx % 2 === 1 ? idx : below;
  return {
    left: new Vector3(cx - RUNG.hold, rungY(Math.max(0, even)), RUNG.z),
    right: new Vector3(cx + RUNG.hold, rungY(Math.max(0, odd)), RUNG.z),
  };
}
