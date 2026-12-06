import { noControls, type Controls } from './controls';
import { makeBody, type Body } from './physics';
import { overlaps, type Box } from './types';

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
  /** Ledge assist: a jump that ends this far below a ledge's top pulls PIXPAKO up onto it. */
  mantleReach: 0.65,
  /** Walking into a lip this low steps up onto it. */
  stepUp: 0.35,
  /** A head clipping a ledge corner by this much slides past it. */
  cornerNudge: 0.22,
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
  /** Hand-over-hand climbing speed, up and down (m/s). */
  climbSpeed: 2,
  /** How far beside a climbable PIXPAKO can still grab it (m, from his centre to its edge). */
  climbReach: 0.15,
  /** Hanging at the top: hands at this fraction of his height above the feet. */
  hangGrip: 0.92,
  /** Holding up this long while hanging pulls him over (a fresh press does it at once). */
  hangPull: 0.2,
  /** After letting go or jumping off, no grabbing the same surface again for this long. */
  climbRegrab: 0.3,
  /** Leaping off a climbable: sideways and upward speed. */
  climbJumpVx: 3.2,
  climbJumpVy: 9.5,
  /** Easing onto the climbable's centre line (1/s). */
  climbSnap: 14,
});

export type HeroAnim = 'idle' | 'walk' | 'run' | 'jump' | 'flip' | 'fall' | 'kick' | 'block' | 'crouch' | 'dance' | 'hurt' | 'win' | 'climb' | 'climbwall' | 'hang';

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
  /** Climbable surfaces of the level (set by Game). */
  climbables: readonly Box[] = [];
  /** Holding a climbable: which one, and whether hanging at its top edge. No gravity meanwhile. */
  climb: { box: Box; hang: boolean; hangFor: number } | null = null;
  /** Static solids for pull-ups at the top of a climbable (set by Game). */
  ledges: readonly Box[] = [];
  private regrab = 0;
  private prevUp = false;
  private prevDown = false;
  /** An active pull-up onto a ledge (positions are eased; physics is paused meanwhile). */
  mantle: { t: number; dur: number; x0: number; y0: number; x1: number; y1: number; dir: 1 | -1 } | null = null;
  private lastMove = 0;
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
    if (this.regrab > 0) this.regrab -= dt;

    // With a climbable at hand, up (↑ / W) climbs and only a real jump button jumps. Anywhere else
    // up still jumps, exactly as before.
    const atClimbable = !!this.climb || !!this.reachable();
    const jumpHeld = atClimbable ? c.jumpKey : c.jump;
    const upEdge = c.up && !this.prevUp;
    const downEdge = c.crouch && !this.prevDown;
    this.prevUp = c.up;
    this.prevDown = c.crouch;

    // Edges come from the real buttons even while stunned, so a jump held through a knock-back
    // doesn't fire by itself when the stun ends (a press during the stun is still buffered).
    const jumpEdge = jumpHeld && !this.prevJump;
    const kickEdge = c.kick && !this.prevKick;
    const danceEdge = c.dance && !this.prevDance;
    this.prevJump = jumpHeld;
    this.prevKick = c.kick;
    this.prevDance = c.dance;
    const jumpPressed = jumpEdge && !stunned;
    const dancePressed = danceEdge && !stunned;
    this.buffer = jumpEdge ? HERO.buffer : this.buffer - dt;
    this.kickBuffered = kickEdge ? HERO.kickBuffer : this.kickBuffered - dt;
    this.lastMove = input.move;
    if (this.mantle) {
      this.stepMantle(dt, input);
      return;
    }
    if (this.climb) {
      this.stepClimb(dt, input, jumpPressed, upEdge, downEdge && !stunned, events);
      return;
    }
    // Grab: touching a climbable and pressing up (not mid-kick, not stunned, not just let go).
    if (input.up && this.regrab <= 0 && this.kickT < 0) {
      const box = this.reachable();
      if (box) {
        this.startClimb(box);
        return;
      }
    }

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
    } else if (!(jumpHeld && !stunned) && b.vy > 0 && !this.cut && this.jumpPower === 0 && !grounded) {
      b.vy *= HERO.jumpCut;
      this.cut = true;
    }
    this.gravity(dt, jumpHeld && !stunned && !grounded);
  }

  // ---- Climbing -----------------------------------------------------------------------------

  get climbing(): boolean {
    return this.climb !== null;
  }

  /** A climbable PIXPAKO is touching: his centre within reach of it, his body overlapping it. */
  reachable(): Box | null {
    if (!this.alive || this.won || !this.climbables.length) return null;
    const b = this.body;
    for (const c of this.climbables) {
      if (b.x < c.x - HERO.climbReach || b.x > c.x + c.w + HERO.climbReach) continue;
      // Some of it must be beside his body: feet below its top, head above its bottom.
      if (b.y >= c.y + c.h - 0.05 || b.y + b.h <= c.y + 0.2) continue;
      return c;
    }
    return null;
  }

  private startClimb(box: Box): void {
    const b = this.body;
    this.climb = { box, hang: false, hangFor: 0 };
    b.vx = b.vy = 0;
    this.ownVx = this.momentum = 0;
    this.kickT = -1;
    this.charge = 0;
    this.jumpPower = 0;
    this.dancing = this.blocking = this.crouching = false;
    // Grabbing mid-fall is not a landing.
    this.peakFall = 0;
  }

  private endClimb(regrab: number = HERO.climbRegrab): void {
    this.climb = null;
    this.regrab = regrab;
  }

  /** Hand over hand: up and down at climbSpeed, no gravity. At the top he hangs, then pulls over. */
  private stepClimb(dt: number, input: Readonly<Controls>, jumpPressed: boolean, upEdge: boolean, downEdge: boolean, events: HeroEvent[]): void {
    const b = this.body;
    const cl = this.climb!;
    const box = cl.box;
    this.ownVx = this.momentum = 0;
    if (jumpPressed) {
      // Leap off, away from the wall beside the climbable (or the way he is pushing / facing).
      const wall = this.wallBeside(box);
      const dir: 1 | -1 = input.move !== 0 ? (input.move > 0 ? 1 : -1) : wall ? (-wall as 1 | -1) : this.facing;
      this.facing = dir;
      b.vx = this.ownVx = dir * HERO.climbJumpVx;
      b.vy = HERO.climbJumpVy;
      this.cut = false;
      this.coyote = 0;
      this.buffer = 0;
      this.jumps++;
      this.endClimb();
      events.push({ type: 'jump', power: 0 });
      return;
    }
    if (cl.hang) {
      b.vx = b.vy = 0;
      if (downEdge) {
        // Let go: drop from the top edge.
        this.endClimb();
        return;
      }
      cl.hangFor = input.up ? cl.hangFor + dt : 0;
      if (upEdge || cl.hangFor >= HERO.hangPull) this.pullOver(box);
      return;
    }
    // Hands meet the rungs: ease onto the climbable's centre line.
    const centre = box.x + box.w / 2;
    b.x += (centre - b.x) * Math.min(1, dt * HERO.climbSnap);
    b.vx = 0;
    const dirY = (input.up ? 1 : 0) - (input.crouch ? 1 : 0);
    b.vy = dirY * HERO.climbSpeed;
    // Climbing down onto the floor: step off.
    if (dirY < 0 && b.grounded) this.endClimb(0.15);
  }

  /** Call after moveBody(): stops at the top edge (hang), and lets go below the bottom. */
  afterClimbMove(): void {
    const cl = this.climb;
    if (!cl) return;
    const b = this.body;
    const top = cl.box.y + cl.box.h;
    const hangY = top - HERO.h * HERO.hangGrip;
    if (b.y >= hangY - 1e-6) {
      b.y = hangY;
      if (b.vy > 0) b.vy = 0;
      if (!cl.hang) {
        cl.hang = true;
        cl.hangFor = 0;
      }
    } else if (cl.hang && b.y < hangY - 0.01) cl.hang = false;
    // Climbed (or slid) off the bottom of a climbable that ends in the air.
    if (b.y + b.h < cl.box.y + 0.2) this.endClimb();
  }

  /** The solid wall right beside a climbable (-1 left, 1 right, 0 none), for jumping away from it. */
  private wallBeside(box: Box): -1 | 0 | 1 {
    for (const s of this.ledges) {
      const vertical = s.y < box.y + box.h && s.y + s.h > box.y;
      if (!vertical) continue;
      if (Math.abs(s.x - (box.x + box.w)) < 0.25) return 1;
      if (Math.abs(s.x + s.w - box.x) < 0.25) return -1;
    }
    return 0;
  }

  /** Pull-up from the hang onto the ledge level with the climbable's top (reuses stepMantle). */
  private pullOver(box: Box): void {
    const b = this.body;
    const top = box.y + box.h;
    let best: { x1: number; d: number } | null = null;
    for (const s of this.ledges) {
      const sTop = s.y + s.h;
      if (Math.abs(sTop - top) > 0.2) continue;
      // Beside or behind the climbable, wide enough to stand on.
      if (s.x > box.x + box.w + 0.9 || s.x + s.w < box.x - 0.9 || s.w < b.w + 0.1) continue;
      const lo = s.x + b.w / 2 + 0.06;
      const hi = s.x + s.w - b.w / 2 - 0.06;
      // Onto the near edge of the ledge, a short step from the climbable.
      const x1 = s.x >= box.x + box.w / 2 ? lo + 0.06 : s.x + s.w <= box.x + box.w / 2 ? hi - 0.06 : Math.min(hi, Math.max(lo, b.x));
      const spot: Box = { x: x1 - b.w / 2, y: sTop + 0.001, w: b.w, h: b.h };
      if (this.ledges.some((o) => o !== s && overlaps(spot, o))) continue;
      const d = Math.abs(x1 - b.x);
      if (!best || d < best.d) best = { x1, d };
    }
    if (!best) return; // a free-standing pole: nowhere to climb onto, keep hanging
    const dir: 1 | -1 = best.x1 >= b.x ? 1 : -1;
    this.climb = null;
    this.mantle = { t: 0, dur: 0.36, x0: b.x, y0: b.y, x1: best.x1, y1: top, dir };
    this.facing = dir;
  }

  private gravity(dt: number, holdingJump = false): void {
    const b = this.body;
    let g = b.vy > 0 ? HERO.gravity : HERO.fallGravity;
    // Apex hang: a short floaty moment at the top of a held jump (more time to aim the landing).
    if (holdingJump && Math.abs(b.vy) < HERO.apexSpeed) g *= HERO.apexGravity;
    b.vy = Math.max(-HERO.maxFall, b.vy - g * dt);
  }

  get mantling(): boolean {
    return this.mantle !== null;
  }

  /** Eases the body up, then over the ledge; lands with a little forward momentum. */
  private stepMantle(dt: number, input: Readonly<Controls>): void {
    const m = this.mantle!;
    const b = this.body;
    m.t += dt;
    const p = Math.min(1, m.t / m.dur);
    // Up first (fast, easing out), then over the edge, so the body never cuts into the ledge.
    const up = Math.min(1, p / 0.55);
    const over = Math.max(0, (p - 0.56) / 0.44);
    b.y = m.y0 + (m.y1 - m.y0) * (1 - (1 - up) ** 3);
    b.x = m.x0 + (m.x1 - m.x0) * (over * over * (3 - 2 * over));
    b.vx = 0;
    b.vy = 0;
    this.facing = m.dir;
    if (p >= 1) {
      this.mantle = null;
      b.y = m.y1;
      b.x = m.x1;
      b.vy = -0.5; // touches down on the next step (a normal landing, with its event)
      this.momentum = 0;
      this.ownVx = Math.sign(input.move) === m.dir ? m.dir * HERO.walk * 0.8 : 0;
      this.coyote = HERO.coyote;
      this.jumpPower = 0;
      this.cut = true;
    }
  }

  /**
   * Ledge assist, called after moveBody(): pressing into a wall whose top is just above the feet
   * (a jump a few centimetres short, or a low lip while walking) starts a quick pull-up instead
   * of sliding back down. Only static solids (the first `count`) qualify, so lifts stay fair.
   */
  ledgeAssist(solids: readonly Box[], count = solids.length): boolean {
    const b = this.body;
    if (this.mantle || this.climb || !this.alive || this.won || this.stun > 0 || this.blocking) return false;
    const dir = b.wall as -1 | 0 | 1;
    if (!dir || Math.sign(this.lastMove) !== dir) return false;
    if (!b.grounded && b.vy > 6) return false; // still rising fast: the jump itself will make it
    const reach = b.grounded ? HERO.stepUp : HERO.mantleReach;
    const front = b.x + (dir * b.w) / 2;
    for (let i = 0; i < count; i++) {
      const s = solids[i]!;
      const edge = dir > 0 ? s.x : s.x + s.w;
      if (Math.abs(edge - front) > 0.02 || s.y >= b.y + b.h || s.y + s.h <= b.y) continue;
      const top = s.y + s.h;
      const rise = top - b.y;
      if (rise <= 0.01 || rise > reach) continue;
      const x1 = edge + dir * (b.w / 2 + 0.12);
      if (x1 - b.w / 2 < s.x - 0.01 || x1 + b.w / 2 > s.x + s.w + 0.01) continue; // too narrow to stand on
      // Room to climb: the column above PIXPAKO, and the spot on the ledge.
      const column: Box = { x: b.x - b.w / 2 + 0.002, y: b.y, w: b.w - 0.004, h: top + b.h - b.y };
      const spot: Box = { x: x1 - b.w / 2, y: top + 0.001, w: b.w, h: b.h };
      if (solids.some((o) => overlaps(column, o) || overlaps(spot, o))) continue;
      this.mantle = { t: 0, dur: b.grounded ? 0.12 : 0.14 + rise * 0.14, x0: b.x - dir * 0.001, y0: b.y, x1, y1: top, dir };
      this.kickT = -1;
      this.dancing = this.crouching = false;
      return true;
    }
    return false;
  }

  /** Call after moveBody(): turns ground contact changes into events. */
  afterMove(events: HeroEvent[]): void {
    const b = this.body;
    if (this.climb) {
      this.airborne = false;
      this.peakFall = 0;
      return;
    }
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
    // Getting hit knocks him off whatever he is holding.
    if (this.climb) this.endClimb(0.5);
    this.momentum = 0;
    this.ownVx = dir * 6;
    this.body.vx = dir * 6;
    this.body.vy = 4;
    this.stun = 0.25;
  }

  kill(): boolean {
    if (!this.alive || this.won) return false;
    this.mantle = null;
    this.climb = null;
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
    this.mantle = null;
    this.climb = null;
    this.regrab = 0;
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
    if (this.mantle) return 'climb';
    if (this.climb) return this.climb.hang ? 'hang' : 'climbwall';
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

const NO_INPUT: Readonly<Controls> = Object.freeze(noControls());
