import type { Box, MoverDef } from './types';

/**
 * The shared game clock from Twitch Chat Platformer: a 6-second cycle shown as slots 0-5.
 * Chat players time jumps against it ("r 5 2" = jump right with power 5 when the clock shows 2),
 * and every moving platform follows it, so timed jumps are repeatable.
 */
export const CYCLE = 6;
const PAUSE = 1;
const TRAVEL = (CYCLE - 2 * PAUSE) / 2;

/** The clock slot (0-5) at game time t seconds. */
export const slotAt = (t: number): number => ((Math.floor(t) % CYCLE) + CYCLE) % CYCLE;

/**
 * Progress 0..1 along a mover's path at time t: wait 1 s at the start, travel 2 s,
 * wait 1 s at the end, travel 2 s back.
 */
export function moverProgress(t: number): number {
  const c = ((t % CYCLE) + CYCLE) % CYCLE;
  if (c < PAUSE) return 0;
  if (c < PAUSE + TRAVEL) return (c - PAUSE) / TRAVEL;
  if (c < 2 * PAUSE + TRAVEL) return 1;
  return 1 - (c - 2 * PAUSE - TRAVEL) / TRAVEL;
}

/** A mover's box at time t (writes into `out` to avoid garbage in the game loop). */
export function moverBox(m: MoverDef, t: number, out: Box = { x: 0, y: 0, w: 0, h: 0 }): Box {
  const p = moverProgress(t);
  out.x = m.box.x + (m.to.x - m.box.x) * p;
  out.y = m.box.y + (m.to.y - m.box.y) * p;
  out.w = m.box.w;
  out.h = m.box.h;
  return out;
}
