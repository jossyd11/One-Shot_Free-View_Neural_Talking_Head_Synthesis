import type { Controls } from '../core/controls';
import { Hero, HERO, type HeroEvent } from '../core/hero';
import { moveBody } from '../core/physics';
import type { Box } from '../core/types';
import type { ActorModel, WeaponName } from './types';

/**
 * PIXPAKO for side-view arcade arenas: the platformer's Hero (same feel: walk, run, jump, power
 * jump, kick, block) on a flat floor between two walls, plus health, damage and a gift shield.
 */
export class ArenaHero {
  readonly hero: Hero;
  hp: number;
  /** Seconds of gift shield. */
  shield = 0;
  /** Seconds of invulnerability after a hit. */
  grace = 0;
  weapon: WeaponName | null = null;
  /** Flash the weapon to another one briefly (e.g. the blaster while shooting). */
  weaponFlash: { name: WeaponName; t: number } | null = null;
  private readonly solids: Box[];
  readonly heroEvents: HeroEvent[] = [];

  constructor(
    readonly halfWidth: number,
    readonly maxHp = 100,
    x = 0,
  ) {
    this.hero = new Hero(x, 0);
    this.hp = maxHp;
    this.solids = [
      { x: -halfWidth - 40, y: -3, w: halfWidth * 2 + 80, h: 3 },
      { x: -halfWidth - 1, y: 0, w: 1, h: 30 },
      { x: halfWidth, y: 0, w: 1, h: 30 },
    ];
  }

  get x(): number {
    return this.hero.body.x;
  }

  get y(): number {
    return this.hero.body.y;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  /** Steps input + physics; returns the hero events (jump, land, kick...). */
  update(c: Readonly<Controls>, dt: number): HeroEvent[] {
    const ev = this.heroEvents;
    ev.length = 0;
    if (this.shield > 0) this.shield = Math.max(0, this.shield - dt);
    if (this.grace > 0) this.grace -= dt;
    if (this.weaponFlash && (this.weaponFlash.t -= dt) <= 0) this.weaponFlash = null;
    if (!this.alive) {
      this.hero.body.vx = 0;
      this.hero.body.vy = Math.max(-20, this.hero.body.vy - 30 * dt);
      moveBody(this.hero.body, dt, this.solids);
      return ev;
    }
    this.hero.control(c, dt, ev);
    if (!this.hero.mantling) moveBody(this.hero.body, dt, this.solids, HERO.cornerNudge);
    this.hero.ledgeAssist(this.solids);
    this.hero.afterMove(ev);
    return ev;
  }

  /**
   * Applies damage unless shielded or in grace time. Blocking takes 30%.
   * Returns the damage actually taken.
   */
  damage(amount: number, fromX: number): number {
    if (!this.alive || this.shield > 0 || this.grace > 0) return 0;
    const taken = Math.round(this.hero.blocking ? amount * 0.3 : amount);
    this.hp = Math.max(0, this.hp - taken);
    this.grace = 0.8;
    this.hero.knockBack(this.x < fromX ? -1 : 1);
    return taken;
  }

  heal(amount: number): void {
    if (this.alive) this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  reset(x = 0): void {
    this.hero.reset(x, 0);
    this.hp = this.maxHp;
    this.shield = this.grace = 0;
    this.weaponFlash = null;
  }

  /** Height of the hero's hit box right now (crouching ducks under high shots). */
  get height(): number {
    return this.hero.crouching ? 0.95 : 1.6;
  }

  actor(id = 'hero', label = 'PIXPAKO'): ActorModel {
    const h = this.hero;
    const speed = Math.abs(h.body.vx);
    const anim = !this.alive ? 'hurt' : this.grace > 0.5 ? 'hurt' : h.anim();
    return {
      id,
      x: h.body.x,
      y: h.body.y,
      anim,
      animSpeed: anim === 'run' ? speed / 5.2 : anim === 'walk' ? speed / 1.9 : 1,
      facing: h.facing,
      weapon: this.weaponFlash?.name ?? this.weapon,
      shield: this.shield > 0,
      label,
      labelClass: 'is-hero',
    };
  }
}
