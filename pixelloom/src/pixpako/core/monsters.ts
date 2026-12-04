import type { Box, MonsterDef, MonsterKind } from './types';

export interface MonsterStats {
  w: number;
  h: number;
  speed: number;
  flies: boolean;
}

export const MONSTER_STATS: Readonly<Record<MonsterKind, MonsterStats>> = Object.freeze({
  goblin: { w: 0.8, h: 1.0, speed: 1.8, flies: false },
  mushroom: { w: 0.65, h: 1.0, speed: 1.1, flies: false },
  skeleton: { w: 0.8, h: 1.35, speed: 0.9, flies: false },
  eye: { w: 0.8, h: 0.85, speed: 1.4, flies: true },
});

/** Seconds before a defeated monster comes back, so the level stays a challenge for chat. */
export const MONSTER_RESPAWN = 12;

/** A patrolling monster. x is the centre, y the bottom of its hit box. */
export class Monster {
  readonly stats: MonsterStats;
  x: number;
  y: number;
  dir: 1 | -1 = 1;
  alive = true;
  /** Seconds since it was defeated (drives the death animation and respawn). */
  downFor = 0;

  constructor(readonly def: MonsterDef) {
    this.stats = MONSTER_STATS[def.kind];
    this.x = def.x;
    this.y = def.y;
  }

  update(dt: number, time: number): boolean {
    if (!this.alive) {
      this.downFor += dt;
      if (this.downFor < MONSTER_RESPAWN) return false;
      this.revive();
      return true;
    }
    const { def, stats } = this;
    this.x += this.dir * stats.speed * dt;
    if (this.x >= def.x + def.range) {
      this.x = def.x + def.range;
      this.dir = -1;
    } else if (this.x <= def.x) {
      this.x = def.x;
      this.dir = 1;
    }
    if (stats.flies) this.y = def.y + Math.sin(time * 2.2 + def.x) * 0.3;
    return false;
  }

  defeat(): void {
    this.alive = false;
    this.downFor = 0;
  }

  /** Turns around and steps back (after being blocked). */
  repel(fromX: number): void {
    this.dir = this.x < fromX ? -1 : 1;
    const { def } = this;
    this.x = Math.min(def.x + def.range, Math.max(def.x, this.x + this.dir * 0.4));
  }

  revive(): void {
    this.alive = true;
    this.downFor = 0;
    this.x = this.def.x;
    this.y = this.def.y;
    this.dir = 1;
  }

  box(out: Box = { x: 0, y: 0, w: 0, h: 0 }): Box {
    out.x = this.x - this.stats.w / 2;
    out.y = this.y;
    out.w = this.stats.w;
    out.h = this.stats.h;
    return out;
  }
}
