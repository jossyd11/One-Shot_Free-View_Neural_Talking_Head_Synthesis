import type { Controls } from './controls';
import { makeBody, type Body } from './physics';
import type { Box } from './types';

/** Tuning for the player-controlled PIXPAKO, in metres and seconds. */
export const HERO = Object.freeze({
  w: 0.7,
  h: 1.6,
  walk: 3.4,
  run: 6.2,
  accel: 42,
  decel: 55,
  airAccel: 20,
  gravity: 30,
  /** Falling is a bit heavier than rising: snappier, less floaty jumps. */
  fallGravity: 38,
  maxFall: 24,
  /** ~2.2 m jump. */
  jumpV: 11.5,
  /** Power jump speed range for power 1..10 (~2.4 m to ~4.8 m). */
  powerMinV: 12,
  powerMaxV: 17,
  /** Letting go of jump early multiplies the upward speed by this, once. */
  jumpCut: 0.45,
  coyote: 0.1,
  buffer: 0.14,
  /** A kick pressed this long before the current one ends still comes out (combos feel fair). */
  kickBuffer: 0.15,
  /** Reversing on the ground uses accel + decel, so turning around is snappy. */
  turnBoost: true,
  /** Near the top of a held jump gravity eases off, for a moment of air control. */
  apexSpeed: 1.2,
  apexGravity: 0.55,
  /** Seconds of crouching for a full power-10 jump. */
  chargeTime: 0.8,
  /** Less crouching than this is a normal jump. */
  minCharge: 0.12,
  /** The charge survives this long after standing up, so "crouch, then jump" works on touch. */
  chargeGrace: 0.3,
  kickTime: 0.5,
  kickFrom: 0.08,
  kickTo: 0.38,
  stompBounce: 9,
  respawnDelay: 1.2,
  invulnerable: 1.4,
});

export type HeroAnim = 'idle' | 'walk' | 'run' | 'jump' | 'flip' | 'fall' | 'kick' | 'block' | 'crouch' | 'dance' | 'hurt' | 'win';

export type HeroEvent =
  | { type: 'jump'; power: number }
  | { type: 'land'; hard: boolean }
  | { type: 'kick' }
  | { type: 'dance'; on: boolean };

const approach = (v: number, target: number, step: number): number =>
  v < target ? Math.min(target, v + step) : Math.max(target, v - step);

export class Hero {
  readonly body: Body;
  facing: 1 | -1 = 1;
  alive = true;
  won = false;
  deadFor = 0;
  invulnerable = 0;
  /** Seconds of support shield left (from viewer gifts): icicles and monsters can't hurt. */
  shield = 0;
  /** Knock-back: input is ignored while > 0. */
  stun = 0;
  jumps = 0;
  deaths = 0;
  blocking = false;
  crouching = false;
  dancing = false;
  /** Seconds since the kick started, or -1. */
  kickT = -1;
  /** Seconds of crouch held (power jump charge). */
  charge = 0;
  /** Power (1-10) of the current power jump, 0 for a normal jump or on the ground. */
  jumpPower = 0;
  /** Sideways speed kept from a moving platform after leaving it (fades in the air). */
  momentum = 0;
  /** The player's own sideways speed (body.vx = own + momentum). */
  private ownVx = 0;

  private coyote = 0;
  private buffer = 0;
  private kickBuffered = 0;
  private graceLeft = 0;
  private prevJump = false;
  private prevKick = false;
  private prevDance = false;
  private cut = false;
  private airborne = false;
  private peakFall = 0;

  constructor(x: number, y: number) {
    this.body = makeBody(x, y, HERO.w, HERO.h);
  }

  /** Power 1-10 a jump would have right now, or 0 if the charge is too small. */
  get chargePower(): number {
    return this.charge >= HERO.minCharge ? Math.round(1 + (9 * this.charge) / HERO.chargeTime) : 0;
  }

  get kicking(): boolean {
    return this.kickT >= HERO.kickFrom && this.kickT <= HERO.kickTo;
  }

  /** The kick's hit area in front of the hero (only meaningful while `kicking`). */
  kickBox(out: Box = { x: 0, y: 0, w: 0, h: 0 }): Box {
    const b = this.body;
    out.w = 1.15;
    out.h = 1.2;
    out.y = b.y + 0.25;
    out.x = this.facing > 0 ? b.x : b.x - out.w;
    return out;
  }

  /** Applies input and gravity to velocity. Call before moveBody(). */
  control(c: Readonly<Controls>, dt: number, events: HeroEvent[]): void {
    const b = this.body;
    if (this.invulnerable > 0) this.invulnerable -= dt;
    if (this.shield > 0) this.shield = Math.max(0, this.shield - dt);
    if (!this.alive) return;
    const grounded = b.grounded;
    this.coyote = grounded ? HERO.coyote : this.coyote - dt;

    if (this.won) {
      this.momentum = 0;
      b.vx = this.ownVx = approach(b.vx, 0, HERO.decel * dt);
      this.gravity(dt);
      return;
    }

    const stunned = this.stun > 0;
    if (stunned) this.stun -= dt;
    const input = stunned ? NO_INPUT : c;

    // Edges come from the real buttons even while stunned, so a jump held through a knock-back
    // doesn't fire by itself when the stun ends (a press during the stun is still buffered).
    const jumpEdge = c.jump && !this.prevJump;
    const kickEdge = c.kick && !this.prevKick;
    const danceEdge = c.dance && !this.prevDance;
    this.prevJump = c.jump;
    this.prevKick = c.kick;
    this.prevDance = c.dance;
    const jumpPressed = jumpEdge && !stunned;
    const dancePressed = danceEdge && !stunned;
    this.buffer = jumpEdge ? HERO.buffer : this.buffer - dt;
    this.kickBuffered = kickEdge ? HERO.kickBuffer : this.kickBuffered - dt;

    // Kick (buffered: pressed just before the last one finished still counts).
    if (this.kickT >= 0) {
      this.kickT += dt;
      if (this.kickT > HERO.kickTime) this.kickT = -1;
    }
    if (this.kickBuffered > 0 && this.kickT < 0 && !stunned) {
      this.kickT = 0;
      this.kickBuffered = 0;
      this.dancing = false;
      events.push({ type: 'kick' });
    }

    this.blocking = input.block && grounded && this.kickT < 0;
    this.crouching = input.crouch && grounded && !this.blocking && this.kickT < 0;
    if (this.crouching) {
      this.charge = Math.min(HERO.chargeTime, this.charge + dt);
      this.graceLeft = HERO.chargeGrace;
    } else if ((this.graceLeft -= dt) <= 0) this.charge = 0;

    // Dancing: toggled on the spot, cancelled by doing anything else.
    if (dancePressed && grounded) {
      this.dancing = !this.dancing;
      events.push({ type: 'dance', on: this.dancing });
    } else if (this.dancing && (input.move !== 0 || jumpPressed || this.kickT >= 0 || input.block || input.crouch)) {
      this.dancing = false;
      events.push({ type: 'dance', on: false });
    }

    // Horizontal movement.
    const held = this.blocking || this.crouching;
    let target = held ? 0 : Math.max(-1, Math.min(1, input.move)) * (input.run ? HERO.run : HERO.walk);
    if (this.kickT >= 0 && grounded) target *= 0.3;
    const turning = target !== 0 && this.ownVx !== 0 && Math.sign(target) !== Math.sign(this.ownVx);
    const rate = grounded ? (target === 0 ? HERO.decel : turning && HERO.turnBoost ? HERO.accel + HERO.decel : HERO.accel) : HERO.airAccel;
    // Platform momentum adds on top of the player's own speed and fades slowly in the air.
    this.momentum = grounded ? 0 : approach(this.momentum, 0, 3 * dt);
    if (stunned) this.ownVx = b.vx - this.momentum;
    else this.ownVx = approach(this.ownVx, target, rate * dt);
    if (b.wall !== 0 && Math.sign(this.ownVx) === b.wall && grounded) this.ownVx = 0;
    b.vx = this.ownVx + this.momentum;
    if (input.move !== 0 && !held && this.kickT < 0) this.facing = input.move > 0 ? 1 : -1;

    // Jump (with coyote time and input buffering).
    if (this.buffer > 0 && this.coyote > 0 && !this.blocking && !stunned) {
      const power = this.chargePower;
      b.vy = power ? HERO.powerMinV + ((HERO.powerMaxV - HERO.powerMinV) * (power - 1)) / 9 : HERO.jumpV;
      this.jumpPower = power;
      this.buffer = 0;
      this.coyote = 0;
      this.charge = 0;
      this.graceLeft = 0;
      this.cut = false;
      this.dancing = false;
      this.jumps++;
      events.push({ type: 'jump', power });
    } else if (!input.jump && b.vy > 0 && !this.cut && this.jumpPower === 0 && !grounded) {
      b.vy *= HERO.jumpCut;
      this.cut = true;
    }
    this.gravity(dt, input.jump && !grounded);
  }

  private gravity(dt: number, holdingJump = false): void {
    const b = this.body;
    let g = b.vy > 0 ? HERO.gravity : HERO.fallGravity;
    // Apex hang: a short floaty moment at the top of a held jump (more time to aim the landing).
    if (holdingJump && Math.abs(b.vy) < HERO.apexSpeed) g *= HERO.apexGravity;
    b.vy = Math.max(-HERO.maxFall, b.vy - g * dt);
  }

  /** Call after moveBody(): turns ground contact changes into events. */
  afterMove(events: HeroEvent[]): void {
    const b = this.body;
    if (!b.grounded) {
      this.airborne = true;
      this.peakFall = Math.min(this.peakFall, b.vy);
      return;
    }
    if (this.airborne) events.push({ type: 'land', hard: this.peakFall < -14 });
    this.airborne = false;
    this.peakFall = 0;
    this.jumpPower = 0;
  }

  /** Bounce off a stomped monster (higher if jump is held). */
  bounce(jumpHeld: boolean): void {
    this.body.vy = jumpHeld ? HERO.jumpV : HERO.stompBounce;
    this.cut = !jumpHeld;
    this.jumpPower = 0;
  }

  /** Called when leaving a moving platform that was moving at vx. */
  inheritMomentum(vx: number): void {
    this.momentum = vx;
  }

  knockBack(dir: number): void {
    this.momentum = 0;
    this.ownVx = dir * 6;
    this.body.vx = dir * 6;
    this.body.vy = 4;
    this.stun = 0.25;
  }

  kill(): boolean {
    if (!this.alive || this.won) return false;
    this.alive = false;
    this.deadFor = 0;
    this.deaths++;
    this.dancing = this.blocking = this.crouching = false;
    this.kickT = -1;
    return true;
  }

  respawn(x: number, y: number): void {
    const b = this.body;
    b.x = x;
    b.y = y;
    b.vx = b.vy = 0;
    this.ownVx = this.momentum = 0;
    b.grounded = false;
    b.ground = -1;
    this.alive = true;
    this.invulnerable = HERO.invulnerable;
    this.charge = this.stun = 0;
    this.jumpPower = 0;
    this.airborne = false;
  }

  /** Back to the start of the level with fresh stats. */
  reset(x: number, y: number): void {
    this.respawn(x, y);
    this.invulnerable = 0;
    this.shield = 0;
    this.won = false;
    this.jumps = this.deaths = 0;
    this.facing = 1;
  }

  anim(): HeroAnim {
    const b = this.body;
    if (!this.alive) return 'hurt';
    if (this.won) return 'win';
    if (this.kickT >= 0) return 'kick';
    if (this.blocking) return 'block';
    if (!b.grounded) {
      if (this.jumpPower > 0 && b.vy > -2) return 'flip';
      return b.vy > 0 ? 'jump' : 'fall';
    }
    if (this.crouching) return 'crouch';
    if (this.dancing) return 'dance';
    const speed = Math.abs(b.vx);
    if (speed > HERO.walk + 0.6) return 'run';
    if (speed > 0.3) return 'walk';
    return 'idle';
  }
}

const NO_INPUT: Readonly<Controls> = Object.freeze({
  move: 0,
  run: false,
  jump: false,
  crouch: false,
  kick: false,
  block: false,
  dance: false,
});
