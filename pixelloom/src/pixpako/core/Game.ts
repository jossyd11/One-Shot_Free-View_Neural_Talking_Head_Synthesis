import { moverBox, slotAt } from './clock';
import { parseCommand, SKIN_COUNT } from './commands';
import { noControls, type Controls } from './controls';
import { Hero, HERO, type HeroEvent } from './hero';
import { Monster } from './monsters';
import { bodyBox, moveBody, touchesAny, type Body } from './physics';
import { Racer } from './racer';
import { overlaps, type Box, type LevelDef, type MonsterKind } from './types';

export type DeathCause = 'icicles' | 'fell' | MonsterKind;

export type GameEvent =
  | { type: 'jump'; who: string; power: number; x: number; y: number }
  | { type: 'land'; who: string; hard: boolean; x: number; y: number }
  | { type: 'kick'; x: number; y: number }
  | { type: 'dance'; on: boolean }
  | { type: 'monster-down'; kind: MonsterKind; how: 'kick' | 'stomp' | 'shield' | 'storm'; by: string; x: number; y: number }
  | { type: 'support'; tier: number; user: string; shield: number; cleared: number; x: number; y: number }
  | { type: 'blocked'; x: number; y: number }
  | { type: 'die'; who: string; cause: DeathCause; x: number; y: number }
  | { type: 'respawn'; who: string }
  | { type: 'checkpoint'; index: number; x: number; y: number }
  | { type: 'win'; who: string; jumps: number; time: number; first: boolean; x: number; y: number }
  | { type: 'join'; who: string; skin: number }
  | { type: 'leave'; who: string; reason: 'exit' | 'afk' | 'died' | 'level' }
  | { type: 'reject'; who: string; reason: 'full' | 'cooldown' }
  | { type: 'tick'; slot: number };

export interface GameOptions {
  maxPlayers: number;
  /** Seconds a viewer who died waits before re-joining (only while the lobby is nearly full). */
  rejoinCooldown: number;
  /** Racers with no command for this long are removed. */
  afkSeconds: number;
}

export const DEFAULT_GAME_OPTIONS: Readonly<GameOptions> = Object.freeze({ maxPlayers: 20, rejoinCooldown: 10, afkSeconds: 300 });

/** The hero's name in events. Chat names are lower-case Twitch logins, so this can't collide. */
export const HERO_ID = 'PIXPAKO';
export const STEP = 1 / 120;

const tmpA: Box = { x: 0, y: 0, w: 0, h: 0 };
const tmpB: Box = { x: 0, y: 0, w: 0, h: 0 };

/** Small deterministic spread so racers who join together don't stack perfectly. */
function spread(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return (((h >>> 0) % 1000) / 1000 - 0.5) * 1.6;
}

/**
 * The whole PIXPAKO simulation, free of DOM and three.js so it is deterministic and testable.
 * Advance it with fixed steps (STEP); read state for rendering; drain events for effects/HUD.
 */
export class Game {
  readonly hero: Hero;
  readonly racers = new Map<string, Racer>();
  readonly monsters: Monster[];
  /** Best (fewest) jumps per racer that reached the goal on this level. */
  readonly winners = new Map<string, number>();
  readonly options: GameOptions;
  /** Static solids followed by the movers' current boxes. */
  readonly solids: Box[];
  readonly moverBoxes: Box[];
  private readonly moverDelta: { x: number; y: number }[];
  private readonly staticCount: number;
  private readonly killY: number;
  private readonly heroEvents: HeroEvent[] = [];
  private readonly deadAt = new Map<string, number>();
  private events: GameEvent[] = [];
  private prevSlot = -1;

  /** Clock time (drives movers and the 0-5 clock). Never reset, so it is also "now". */
  time = 0;
  /** The hero's run timer for this level. Stops when the hero reaches the goal. */
  runTime = 0;
  checkpoint = -1;
  /** When false the game is chat-only: the hero is hidden and skipped. */
  heroActive = true;

  constructor(
    readonly level: LevelDef,
    options: Partial<GameOptions> = {},
  ) {
    this.options = { ...DEFAULT_GAME_OPTIONS, ...options };
    this.hero = new Hero(level.start.x, level.start.y);
    this.monsters = level.monsters.map((m) => new Monster(m));
    this.staticCount = level.solids.length;
    this.moverBoxes = level.movers.map((m) => moverBox(m, 0));
    this.moverDelta = level.movers.map(() => ({ x: 0, y: 0 }));
    this.solids = [...level.solids.map((s) => ({ ...s })), ...this.moverBoxes];
    // Climbing: the level's climbable surfaces, and the static solids a climb can pull up onto.
    this.hero.climbables = level.climbables ?? [];
    this.hero.ledges = this.solids.slice(0, this.staticCount);
    const lowest = Math.min(0, ...level.solids.map((s) => s.y), ...level.spikes.map((s) => s.y));
    this.killY = lowest - 4;
  }

  get slot(): number {
    return slotAt(this.time);
  }

  get respawnPoint(): { x: number; y: number } {
    return this.level.checkpoints[this.checkpoint] ?? this.level.start;
  }

  /** Events since the last call (jumps, deaths, wins…), oldest first. */
  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Advances one fixed step (STEP seconds). */
  step(controls: Readonly<Controls> = noControls(), dt = STEP): void {
    this.time += dt;
    const slot = slotAt(this.time);
    const ticked = slot !== this.prevSlot ? slot : -1;
    if (ticked >= 0) {
      this.prevSlot = slot;
      this.events.push({ type: 'tick', slot });
    }

    this.updateMovers();
    if (this.heroActive) this.updateHero(controls, dt);
    this.updateRacers(dt, ticked);
    for (const m of this.monsters) m.update(dt, this.time);
  }

  private updateMovers(): void {
    this.level.movers.forEach((def, i) => {
      const box = this.moverBoxes[i]!;
      const ox = box.x;
      const oy = box.y;
      moverBox(def, this.time, box);
      this.moverDelta[i]!.x = box.x - ox;
      this.moverDelta[i]!.y = box.y - oy;
    });
  }

  /** Riders move with the platform they stand on. Returns the platform index ridden, or -1. */
  private carry(b: Body): number {
    if (b.ground < this.staticCount) return -1;
    const d = this.moverDelta[b.ground - this.staticCount];
    if (!d) return -1;
    b.x += d.x;
    b.y += d.y;
    return b.ground;
  }

  /** Jumping or walking off a moving platform keeps its momentum. */
  private inherit(b: Body, rode: number, dt: number, hero?: Hero): void {
    if (rode < 0 || b.grounded) return;
    const d = this.moverDelta[rode - this.staticCount]!;
    if (hero) hero.inheritMomentum(d.x / dt);
    else b.vx += d.x / dt;
    if (d.y > 0) b.vy += d.y / dt;
  }

  private updateHero(c: Readonly<Controls>, dt: number): void {
    const hero = this.hero;
    const b = hero.body;
    if (!hero.alive) {
      hero.deadFor += dt;
      if (hero.deadFor >= HERO.respawnDelay) {
        const p = this.respawnPoint;
        hero.respawn(p.x, p.y);
        this.events.push({ type: 'respawn', who: HERO_ID });
      }
      return;
    }
    if (!hero.won) this.runTime += dt;

    const rode = this.carry(b);
    const he = this.heroEvents;
    he.length = 0;
    hero.control(c, dt, he);
    const prevBottom = b.y;
    if (!hero.mantling) moveBody(b, dt, this.solids, HERO.cornerNudge);
    this.inherit(b, rode, dt, hero);
    hero.afterClimbMove();
    hero.ledgeAssist(this.solids, this.staticCount);
    hero.afterMove(he);
    for (const e of he) {
      if (e.type === 'jump') this.events.push({ type: 'jump', who: HERO_ID, power: e.power, x: b.x, y: b.y });
      else if (e.type === 'land') this.events.push({ type: 'land', who: HERO_ID, hard: e.hard, x: b.x, y: b.y });
      else if (e.type === 'kick') this.events.push({ type: 'kick', x: b.x + hero.facing * 0.6, y: b.y + 0.9 });
      else this.events.push({ type: 'dance', on: e.on });
    }

    // Hazards.
    if (b.y < this.killY) return this.killHero('fell');
    if (hero.invulnerable <= 0 && hero.shield <= 0 && touchesAny(b, this.level.spikes, 0.08)) return this.killHero('icicles');

    // Monsters: kick, stomp, block, or get caught.
    const hb = bodyBox(b, tmpA);
    for (const m of this.monsters) {
      if (!m.alive) continue;
      const mb = m.box(tmpB);
      if (hero.kicking && overlaps(hero.kickBox(tmpA), mb)) {
        this.defeat(m, 'kick', HERO_ID);
        continue;
      }
      bodyBox(b, hb);
      if (!overlaps(hb, mb)) continue;
      if (b.vy <= 0 && prevBottom >= mb.y + mb.h * 0.5) {
        this.defeat(m, 'stomp', HERO_ID);
        hero.bounce(c.jump);
      } else if (hero.shield > 0) {
        this.defeat(m, 'shield', HERO_ID);
      } else if (hero.blocking) {
        hero.knockBack(b.x < m.x ? -1 : 1);
        m.repel(b.x);
        this.events.push({ type: 'blocked', x: (b.x + m.x) / 2, y: b.y + 0.8 });
      } else if (hero.invulnerable <= 0) return this.killHero(m.def.kind);
    }

    // Checkpoints and goal.
    this.level.checkpoints.forEach((p, i) => {
      if (i > this.checkpoint && Math.abs(b.x - p.x) < 1 && b.y >= p.y - 0.2 && b.y < p.y + 2) {
        this.checkpoint = i;
        this.events.push({ type: 'checkpoint', index: i, x: p.x, y: p.y });
      }
    });
    if (!hero.won && overlaps(bodyBox(b, hb), this.level.goal)) {
      hero.won = true;
      hero.dancing = false;
      this.events.push({ type: 'win', who: HERO_ID, jumps: hero.jumps, time: this.runTime, first: true, x: b.x, y: b.y });
    }
  }

  private killHero(cause: DeathCause): void {
    const b = this.hero.body;
    if (this.hero.kill()) this.events.push({ type: 'die', who: HERO_ID, cause, x: b.x, y: b.y });
  }

  private defeat(m: Monster, how: 'kick' | 'stomp' | 'shield' | 'storm', by: string): void {
    m.defeat();
    this.events.push({ type: 'monster-down', kind: m.def.kind, how, by, x: m.x, y: m.y + m.stats.h / 2 });
  }

  private updateRacers(dt: number, ticked: number): void {
    const { level, time } = this;
    for (const r of [...this.racers.values()]) {
      const b = r.body;
      if (time - r.lastActive > this.options.afkSeconds) {
        this.removeRacer(r.name, 'afk');
        continue;
      }
      const rode = this.carry(b);
      const prevBottom = b.y;
      const fired = r.control(dt, ticked, this.level.climbables ?? [], this.hero.ledges);
      if (fired) this.events.push({ type: 'jump', who: r.name, power: fired.power, x: b.x, y: b.y });
      moveBody(b, dt, this.solids);
      this.inherit(b, rode, dt);

      let cause: DeathCause | null = null;
      if (b.y < this.killY) cause = 'fell';
      else if (touchesAny(b, level.spikes, 0.06)) cause = 'icicles';
      else {
        const rb = bodyBox(b, tmpA);
        for (const m of this.monsters) {
          if (!m.alive || !overlaps(rb, m.box(tmpB))) continue;
          if (b.vy <= 0 && prevBottom >= tmpB.y + tmpB.h * 0.5) {
            this.defeat(m, 'stomp', r.name);
            b.vy = HERO.stompBounce * 0.8;
          } else {
            cause = m.def.kind;
            break;
          }
        }
      }
      if (cause) {
        this.events.push({ type: 'die', who: r.name, cause, x: b.x, y: b.y });
        this.removeRacer(r.name, 'died');
        continue;
      }
      if (overlaps(bodyBox(b, tmpA), level.goal)) {
        const first = !r.won;
        const best = this.winners.get(r.name);
        if (best === undefined || r.jumps < best) this.winners.set(r.name, r.jumps);
        if (first) this.events.push({ type: 'win', who: r.name, jumps: r.jumps, time, first, x: b.x, y: b.y });
        r.won = true;
      }
    }
  }

  // ---- Viewer support (gifts) ----------------------------------------------------------------

  /**
   * A viewer's gift helps PIXPAKO, by tier (0 = smallest). Effects are bounded and never pick
   * winners among chat players: the gifter's racer only gets a cosmetic supporter star.
   *   tier 1+  shield (4 / 8 / 12 / 15 s): icicles and monsters can't hurt PIXPAKO
   *   tier 2   a snowstorm defeats monsters within 15 m of PIXPAKO
   *   tier 3+  the storm clears every monster on the level
   */
  support(tier: number, user: string): void {
    const shield = [0, 4, 8, 12, 15][Math.max(0, Math.min(4, tier))]!;
    const radius = tier >= 3 ? Infinity : tier === 2 ? 15 : 0;
    const f = this.focus();
    let cleared = 0;
    if (radius > 0) {
      for (const m of this.monsters) {
        if (m.alive && Math.abs(m.x - f.x) <= radius) {
          this.defeat(m, 'storm', user);
          cleared++;
        }
      }
    }
    if (this.heroActive && this.hero.alive && shield > 0) this.hero.shield = Math.max(this.hero.shield, shield);
    const racer = [...this.racers.values()].find((r) => r.name.toLowerCase() === user.toLowerCase());
    if (racer) racer.supporter = true;
    this.events.push({ type: 'support', tier, user, shield: this.heroActive ? shield : 0, cleared, x: f.x, y: f.y });
  }

  // ---- Chat ---------------------------------------------------------------------------------

  /**
   * Applies a chat message. Returns true if it was a game command. The streamer (isHost)
   * can always join, like the channel owner in the original game.
   */
  command(user: string, text: string, isHost = false): boolean {
    const cmd = parseCommand(text);
    if (!cmd) return false;
    const name = user.trim().slice(0, 25) || 'viewer';
    const racer = this.racers.get(name);
    switch (cmd.type) {
      case 'join': {
        if (racer) return true;
        const verdict = this.joinVerdict(name, isHost);
        if (verdict !== 'ok') {
          this.events.push({ type: 'reject', who: name, reason: verdict });
          return true;
        }
        const skin = cmd.skin >= 0 ? cmd.skin : Math.floor(Math.random() * SKIN_COUNT);
        const s = this.level.start;
        const r = new Racer(name, skin, s.x + spread(name), s.y, this.time);
        r.won = this.winners.has(name);
        this.racers.set(name, r);
        this.events.push({ type: 'join', who: name, skin });
        return true;
      }
      case 'exit':
        if (racer) this.removeRacer(name, 'exit');
        return true;
      case 'reset':
        if (racer) racer.reset(this.level.start.x + spread(name), this.level.start.y, this.time);
        return true;
      case 'jumps':
        if (!racer) return false;
        racer.enqueue(cmd.jumps, this.time);
        return true;
    }
  }

  /** The original's rule: a viewer who just died waits, unless there are 5+ free slots. */
  joinVerdict(name: string, isHost: boolean): 'ok' | 'full' | 'cooldown' {
    if (isHost) return 'ok';
    const { maxPlayers, rejoinCooldown } = this.options;
    if (this.racers.size >= maxPlayers) return 'full';
    const died = this.deadAt.get(name);
    if (died !== undefined && maxPlayers - this.racers.size < 5 && this.time - died < rejoinCooldown) return 'cooldown';
    return 'ok';
  }

  removeRacer(name: string, reason: 'exit' | 'afk' | 'died' | 'level'): void {
    if (!this.racers.delete(name)) return;
    if (reason === 'died') this.deadAt.set(name, this.time);
    this.events.push({ type: 'leave', who: name, reason });
  }

  /** Winners sorted by fewest jumps (the original scoreboard). */
  scoreboard(limit = 20): { name: string; jumps: number }[] {
    return [...this.winners.entries()]
      .map(([name, jumps]) => ({ name, jumps }))
      .sort((a, b) => a.jumps - b.jumps || a.name.localeCompare(b.name))
      .slice(0, limit);
  }

  /** Restarts the hero's run (checkpoints, timer, monsters). Chat racers are left alone. */
  restartHero(): void {
    this.checkpoint = -1;
    this.runTime = 0;
    this.hero.reset(this.level.start.x, this.level.start.y);
    for (const m of this.monsters) m.revive();
  }

  /** Respawns the hero at the last checkpoint (counts as a death, like falling). */
  respawnHero(): void {
    if (!this.hero.alive || this.hero.won) return;
    this.hero.deaths++;
    const p = this.respawnPoint;
    this.hero.respawn(p.x, p.y);
    this.events.push({ type: 'respawn', who: HERO_ID });
  }

  /** Whoever the camera should follow: the hero, or in chat-only mode the leading racer. */
  focus(): { x: number; y: number } {
    if (this.heroActive) return this.hero.body;
    let lead: Body | null = null;
    for (const r of this.racers.values()) if (!lead || r.body.x > lead.x) lead = r.body;
    return lead ?? this.level.start;
  }
}
