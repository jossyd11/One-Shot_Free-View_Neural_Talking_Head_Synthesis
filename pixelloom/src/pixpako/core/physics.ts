import { overlaps, type Box } from './types';

/** A moving body. (x, y) is the centre of the feet; the hit box is w x h above it. */
export interface Body {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  grounded: boolean;
  /** -1 / 1 while pressed against a wall on that side, else 0. */
  wall: number;
  /** Index into the solids array of what the body stands on, or -1. */
  ground: number;
}

export const makeBody = (x: number, y: number, w: number, h: number): Body => ({
  x,
  y,
  w,
  h,
  vx: 0,
  vy: 0,
  grounded: false,
  wall: 0,
  ground: -1,
});

export function bodyBox(b: Body, out: Box = { x: 0, y: 0, w: 0, h: 0 }): Box {
  out.x = b.x - b.w / 2;
  out.y = b.y;
  out.w = b.w;
  out.h = b.h;
  return out;
}

const scratch: Box = { x: 0, y: 0, w: 0, h: 0 };
/** How far a landing may start below a platform's top and still count (catches fast falls). */
const LAND_TOLERANCE = 0.25;

/**
 * Moves a body by its velocity and resolves collisions against solid boxes, one axis at a time
 * (x first, then y), which is stable for box platformers and never tunnels at our speeds
 * (fixed 120 Hz steps, max ~25 m/s = 0.21 m per step).
 */
export function moveBody(b: Body, dt: number, solids: readonly Box[], nudge = 0): void {
  b.grounded = false;
  b.wall = 0;
  b.ground = -1;

  // X axis.
  b.x += b.vx * dt;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i]!;
    if (!overlaps(bodyBox(b, scratch), s)) continue;
    const pushRight = b.vx < 0 || (b.vx === 0 && b.x > s.x + s.w / 2);
    if (pushRight) {
      b.x = s.x + s.w + b.w / 2;
      b.wall = -1;
    } else {
      b.x = s.x - b.w / 2;
      b.wall = 1;
    }
  }

  // Y axis.
  const prevY = b.y;
  b.y += b.vy * dt;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i]!;
    if (!overlaps(bodyBox(b, scratch), s)) continue;
    const top = s.y + s.h;
    if (b.vy <= 0 && prevY >= top - LAND_TOLERANCE) {
      b.y = top;
      b.vy = 0;
      b.grounded = true;
      b.ground = i;
    } else if (b.vy > 0 && prevY + b.h <= s.y + LAND_TOLERANCE) {
      // Corner correction: a head that only clips a ledge's corner slides past it instead of
      // stopping the jump dead (`nudge` metres at most, and only into free space).
      if (nudge > 0) {
        const left = b.x + b.w / 2 - s.x;
        const right = s.x + s.w - (b.x - b.w / 2);
        const shift = left <= nudge ? -(left + 0.001) : right <= nudge ? right + 0.001 : 0;
        if (shift !== 0) {
          b.x += shift;
          const nb = bodyBox(b, scratch);
          if (!solids.some((o) => overlaps(nb, o))) continue;
          b.x -= shift;
        }
      }
      b.y = s.y - b.h;
      b.vy = 0;
    } else {
      // Pushed sideways by a moving platform: step out on the nearer side.
      const left = s.x - b.w / 2;
      const right = s.x + s.w + b.w / 2;
      b.x = Math.abs(b.x - left) < Math.abs(b.x - right) ? left : right;
    }
  }
}

/** True if any box in the list overlaps the body (used for spikes and goals). */
export function touchesAny(b: Body, boxes: readonly Box[], shrink = 0): boolean {
  const bb = bodyBox(b, scratch);
  bb.x += shrink;
  bb.w -= 2 * shrink;
  bb.h -= shrink;
  for (const s of boxes) if (overlaps(bb, s)) return true;
  return false;
}
