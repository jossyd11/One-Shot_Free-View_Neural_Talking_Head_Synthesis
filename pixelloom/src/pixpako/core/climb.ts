import { overlaps, type Box } from './types';

/**
 * Climbing rules shared by PIXPAKO and the chat racers (same surfaces, same reach, same ledges).
 * Positions are feet-centre: (x, y) is the middle of the feet, as for every Body.
 */

export const CLIMB = Object.freeze({
  /** m/s, up and down. */
  speed: 2,
  /** How far beside a climbable a climber can still grab it (m, from their centre to its edge). */
  reach: 0.15,
  /** One camera hand raise or one chat step climbs this far (m). */
  step: 0.5,
  /**
   * Hanging at the top: the top edge is this fraction of the climber's height above the feet.
   * Measured on the PIXPAKO rig: shoulders at 0.55 of his height, arms about 0.2 of it long.
   */
  hangGrip: 0.74,
});

interface Feet {
  x: number;
  y: number;
  h: number;
}

/** The climbable a body is touching (its centre within reach, some of it beside the body), or null. */
export function touchingClimbable(b: Feet, climbables: readonly Box[]): Box | null {
  for (const c of climbables) {
    if (b.x < c.x - CLIMB.reach || b.x > c.x + c.w + CLIMB.reach) continue;
    if (b.y >= c.y + c.h - 0.05 || b.y + b.h <= c.y + 0.2) continue;
    return c;
  }
  return null;
}

/** Feet height when hanging by the hands at a climbable's top edge. */
export const hangHeight = (box: Box, height: number): number => box.y + box.h - height * CLIMB.hangGrip;

/**
 * Where a climber of width w stands after pulling over the top of a climbable: on the near edge
 * of the static solid level with its top, beside or behind it. Null for a free-standing pole.
 */
export function pullOverSpot(box: Box, ledges: readonly Box[], w: number, fromX: number): number | null {
  const top = box.y + box.h;
  let best: { x: number; d: number } | null = null;
  for (const s of ledges) {
    if (Math.abs(s.y + s.h - top) > 0.2) continue;
    if (s.x > box.x + box.w + 0.9 || s.x + s.w < box.x - 0.9 || s.w < w + 0.1) continue;
    const lo = s.x + w / 2 + 0.06;
    const hi = s.x + s.w - w / 2 - 0.06;
    const mid = box.x + box.w / 2;
    const x = s.x >= mid ? lo + 0.06 : s.x + s.w <= mid ? hi - 0.06 : Math.min(hi, Math.max(lo, fromX));
    const spot: Box = { x: x - w / 2, y: s.y + s.h + 0.001, w, h: 1.6 };
    if (ledges.some((o) => o !== s && overlaps(spot, o))) continue;
    const d = Math.abs(x - fromX);
    if (!best || d < best.d) best = { x, d };
  }
  return best ? best.x : null;
}

/** The solid right beside a climbable (-1 left, 1 right, 0 none), to jump away from. */
export function wallBeside(box: Box, ledges: readonly Box[]): -1 | 0 | 1 {
  for (const s of ledges) {
    if (!(s.y < box.y + box.h && s.y + s.h > box.y)) continue;
    if (Math.abs(s.x - (box.x + box.w)) < 0.25) return 1;
    if (Math.abs(s.x + s.w - box.x) < 0.25) return -1;
  }
  return 0;
}
