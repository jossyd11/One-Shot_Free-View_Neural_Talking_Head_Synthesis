/** Axis-aligned box in world metres. (x, y) is the bottom-left corner; +y is up. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Vec {
  x: number;
  y: number;
}

export type MonsterKind = 'goblin' | 'mushroom' | 'skeleton' | 'eye';

export interface MoverDef {
  /** The platform at its start position. */
  box: Box;
  /** Where the platform's bottom-left corner travels to. */
  to: Vec;
}

export interface MonsterDef {
  kind: MonsterKind;
  /** Left end of the patrol, standing on the ground at y (flying eyes hover around y). */
  x: number;
  y: number;
  /** Patrol length to the right of x, in metres. */
  range: number;
}

export interface LevelDef {
  id: string;
  name: string;
  tagline: string;
  /** Where the hero and chat racers appear (feet position). */
  start: Vec;
  goal: Box;
  solids: Box[];
  /** Icicles: touching one is fatal. */
  spikes: Box[];
  /** Platforms on the shared 6-second clock. */
  movers: MoverDef[];
  /** Feet positions. Reaching one makes it the respawn point. */
  checkpoints: Vec[];
  monsters: MonsterDef[];
  /**
   * Climbable surfaces (ice ladders, vines, candy-cane poles). Not solid: PIXPAKO grabs one by
   * pressing up while touching it. Only marked surfaces can be climbed, so jump puzzles stay intact.
   */
  climbables?: Box[];
  /** Target time in seconds for the "fast" medal. */
  par: number;
}

export const boxRight = (b: Box): number => b.x + b.w;
export const boxTop = (b: Box): number => b.y + b.h;

export const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
