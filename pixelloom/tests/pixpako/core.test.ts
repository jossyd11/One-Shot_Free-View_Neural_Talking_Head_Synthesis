import { describe, expect, it } from 'vitest';
import { CYCLE, moverBox, moverProgress, slotAt } from '../../src/pixpako/core/clock';
import { MAX_CHAIN, parseCommand } from '../../src/pixpako/core/commands';
import { noControls, type Controls } from '../../src/pixpako/core/controls';
import { Game, HERO_ID, STEP, type GameEvent } from '../../src/pixpako/core/Game';
import { HERO } from '../../src/pixpako/core/hero';
import { LEVELS } from '../../src/pixpako/core/levels';
import { MONSTER_STATS } from '../../src/pixpako/core/monsters';
import { makeBody, moveBody } from '../../src/pixpako/core/physics';
import { boxTop, overlaps, type LevelDef } from '../../src/pixpako/core/types';

const flat = (extra: Partial<LevelDef> = {}): LevelDef => ({
  id: 'test',
  name: 'Test',
  tagline: '',
  start: { x: 0, y: 0 },
  goal: { x: 200, y: 0, w: 2, h: 3 },
  solids: [{ x: -50, y: -3, w: 300, h: 3 }],
  spikes: [],
  movers: [],
  checkpoints: [],
  monsters: [],
  par: 10,
  ...extra,
});

const ctl = (c: Partial<Controls> = {}): Controls => ({ ...noControls(), ...c });

/** Runs the game for `seconds` with fixed controls and collects all events. */
function run(g: Game, seconds: number, c: Partial<Controls> = {}): GameEvent[] {
  const events: GameEvent[] = [];
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) {
    g.step(ctl(c));
    events.push(...g.drainEvents());
  }
  return events;
}

/** Jumps from flat ground and returns the peak height reached. */
function peak(g: Game, before: Partial<Controls>, beforeSec: number, jump: Partial<Controls>, holdSec: number): number {
  run(g, 0.3);
  if (beforeSec) run(g, beforeSec, before);
  let top = 0;
  for (let i = 0; i < Math.round(2 / STEP); i++) {
    g.step(ctl(i * STEP < holdSec ? jump : {}));
    top = Math.max(top, g.hero.body.y);
  }
  return top;
}

describe('clock (6-second cycle shared by lifts and timed chat jumps)', () => {
  it('counts slots 0-5 and wraps', () => {
    expect([0, 0.99, 1, 5.5, 6, 13.2].map(slotAt)).toEqual([0, 0, 1, 5, 0, 1]);
  });

  it('pauses 1 s at each end and travels 2 s each way', () => {
    expect(moverProgress(0.5)).toBe(0);
    expect(moverProgress(2)).toBeCloseTo(0.5);
    expect(moverProgress(3.5)).toBe(1);
    expect(moverProgress(5)).toBeCloseTo(0.5);
    expect(moverProgress(CYCLE + 0.5)).toBe(0);
  });

  it('moves a platform between its two positions', () => {
    const m = { box: { x: 0, y: 0, w: 2, h: 0.4 }, to: { x: 8, y: 4 } };
    expect(moverBox(m, 2)).toMatchObject({ x: 4, y: 2, w: 2, h: 0.4 });
    expect(moverBox(m, 3.5)).toMatchObject({ x: 8, y: 4 });
  });
});

describe('chat commands (Twitch Chat Platformer rules)', () => {
  it('parses join with and without a skin', () => {
    expect(parseCommand('join')).toEqual({ type: 'join', skin: -1 });
    expect(parseCommand('JOIN 3')).toEqual({ type: 'join', skin: 3 });
    expect(parseCommand('!join 12')).toEqual({ type: 'join', skin: 3 });
  });

  it('parses jumps, timed jumps and chains', () => {
    expect(parseCommand('r 5')).toEqual({ type: 'jumps', jumps: [{ dir: 1, power: 5, time: -1 }] });
    expect(parseCommand('l 3 2')).toEqual({ type: 'jumps', jumps: [{ dir: -1, power: 3, time: 2 }] });
    expect(parseCommand('r 5 l 3 r 2 4')).toEqual({
      type: 'jumps',
      jumps: [
        { dir: 1, power: 5, time: -1 },
        { dir: -1, power: 3, time: -1 },
        { dir: 1, power: 2, time: 4 },
      ],
    });
  });

  it('clamps power to 1-10 and wraps times onto the clock', () => {
    expect(parseCommand('r 99')).toEqual({ type: 'jumps', jumps: [{ dir: 1, power: 10, time: -1 }] });
    expect(parseCommand('l 0 8')).toEqual({ type: 'jumps', jumps: [{ dir: -1, power: 1, time: 2 }] });
  });

  it('ignores normal chat, including messages that only start like a command', () => {
    for (const t of ['hello', 'r', 'r five', 'r 2 d 2 is cool', 'right 5', 'reset please', '']) expect(parseCommand(t)).toBeNull();
    expect(parseCommand('exit')).toEqual({ type: 'exit' });
    expect(parseCommand('!reset')).toEqual({ type: 'reset' });
  });

  it('caps how many jumps one message can queue', () => {
    const cmd = parseCommand(Array(20).fill('r 1').join(' '));
    expect(cmd?.type === 'jumps' && cmd.jumps.length).toBe(MAX_CHAIN);
  });
});

describe('physics', () => {
  it('lands on top of a platform and stays grounded', () => {
    const b = makeBody(0, 2, 0.7, 1.6);
    const solids = [{ x: -5, y: -1, w: 10, h: 1 }];
    for (let i = 0; i < 120; i++) {
      b.vy -= 30 * STEP;
      moveBody(b, STEP, solids);
    }
    expect(b.y).toBe(0);
    expect(b.grounded).toBe(true);
    expect(b.ground).toBe(0);
  });

  it('stops at walls and bumps its head on ceilings', () => {
    const b = makeBody(0, 0, 0.7, 1.6);
    b.vx = 5;
    for (let i = 0; i < 60; i++) moveBody(b, STEP, [{ x: 1, y: 0, w: 1, h: 5 }]);
    expect(b.x).toBeCloseTo(1 - 0.35);
    expect(b.wall).toBe(1);
    const c = makeBody(0, 0, 0.7, 1.6);
    c.vy = 10;
    moveBody(c, 0.1, [{ x: -2, y: 2, w: 4, h: 1 }]);
    expect(c.y).toBeCloseTo(2 - 1.6);
    expect(c.vy).toBe(0);
  });
});

describe('hero', () => {
  it('walks, and runs faster with run held', () => {
    const g = new Game(flat());
    run(g, 0.3);
    run(g, 1, { move: 1 });
    const walked = g.hero.body.x;
    const g2 = new Game(flat());
    run(g2, 0.3);
    run(g2, 1, { move: 1, run: true });
    expect(walked).toBeGreaterThan(2.8);
    expect(g2.hero.body.x).toBeGreaterThan(walked * 1.6);
  });

  it('jumps about 2.2 m when jump is held, lower when tapped', () => {
    const full = peak(new Game(flat()), {}, 0, { jump: true }, 1);
    const tap = peak(new Game(flat()), {}, 0, { jump: true }, 0.05);
    expect(full).toBeGreaterThan(2);
    expect(full).toBeLessThan(2.4);
    expect(tap).toBeLessThan(full * 0.6);
  });

  it('crouching charges a power jump (higher with a longer crouch)', () => {
    const g = new Game(flat());
    const events: GameEvent[] = [];
    run(g, 0.3);
    run(g, HERO.chargeTime, { crouch: true });
    expect(g.hero.chargePower).toBe(10);
    let top = 0;
    for (let i = 0; i < 240; i++) {
      g.step(ctl(i < 2 ? { jump: true } : {}));
      events.push(...g.drainEvents());
      top = Math.max(top, g.hero.body.y);
    }
    expect(events.find((e) => e.type === 'jump')).toMatchObject({ who: HERO_ID, power: 10 });
    expect(top).toBeGreaterThan(4.3);
    const short = peak(new Game(flat()), { crouch: true }, 0.25, { jump: true }, 0.02);
    expect(short).toBeGreaterThan(2.3);
    expect(short).toBeLessThan(top);
  });

  it('keeps the charge briefly after standing up, so touch "hold then release" works', () => {
    const g = new Game(flat());
    run(g, 0.3);
    run(g, 0.5, { crouch: true });
    run(g, 0.1);
    const events = run(g, 0.05, { jump: true });
    expect(events.find((e) => e.type === 'jump')).toMatchObject({ power: expect.any(Number) });
    expect((events.find((e) => e.type === 'jump') as { power: number }).power).toBeGreaterThan(1);
  });

  it('dies on icicles and respawns at the last checkpoint', () => {
    const g = new Game(flat({ spikes: [{ x: 5, y: 0, w: 2, h: 0.5 }], checkpoints: [{ x: 2, y: 0 }] }));
    run(g, 0.3);
    const events: GameEvent[] = [];
    for (let i = 0; i < Math.round(3 / STEP) && !events.some((e) => e.type === 'die'); i++) {
      g.step(ctl({ move: 1 }));
      events.push(...g.drainEvents());
    }
    expect(events.some((e) => e.type === 'checkpoint')).toBe(true);
    expect(events.find((e) => e.type === 'die')).toMatchObject({ who: HERO_ID, cause: 'icicles' });
    run(g, HERO.respawnDelay + 0.1);
    expect(g.hero.alive).toBe(true);
    expect(g.hero.body.x).toBe(2);
    expect(g.hero.deaths).toBe(1);
  });

  it('kicks monsters in front of it', () => {
    const g = new Game(flat({ monsters: [{ kind: 'goblin', x: 1.2, y: 0, range: 0 }] }));
    run(g, 0.1);
    const events = run(g, 0.4, { kick: true });
    expect(events.find((e) => e.type === 'monster-down')).toMatchObject({ how: 'kick', by: HERO_ID });
    expect(g.hero.alive).toBe(true);
  });

  it('stomps monsters by landing on them and bounces', () => {
    const g = new Game(flat({ monsters: [{ kind: 'mushroom', x: 0, y: 0, range: 0 }] }));
    g.hero.body.y = 3;
    const events = run(g, 1);
    expect(events.find((e) => e.type === 'monster-down')).toMatchObject({ how: 'stomp' });
    expect(events.some((e) => e.type === 'die')).toBe(false);
  });

  it('is caught by a monster it walks into, unless it blocks', () => {
    const level = flat({ monsters: [{ kind: 'skeleton', x: 2, y: 0, range: 0 }] });
    const g = new Game(level);
    run(g, 0.3);
    expect(run(g, 2, { move: 1 }).find((e) => e.type === 'die')).toMatchObject({ cause: 'skeleton' });

    const b = new Game(level);
    run(b, 0.3);
    b.hero.body.x = 1.3;
    const events = run(b, 0.5, { block: true });
    expect(events.some((e) => e.type === 'blocked')).toBe(true);
    expect(events.some((e) => e.type === 'die')).toBe(false);
  });

  it('wins at the goal and stops the timer', () => {
    const g = new Game(flat({ goal: { x: 3, y: 0, w: 2, h: 3 } }));
    run(g, 0.3);
    const events = run(g, 2, { move: 1 });
    expect(events.find((e) => e.type === 'win')).toMatchObject({ who: HERO_ID });
    const t = g.runTime;
    run(g, 1);
    expect(g.runTime).toBe(t);
    expect(g.hero.anim()).toBe('win');
  });

  it('rides moving platforms', () => {
    const g = new Game(
      flat({ solids: [{ x: -50, y: -30, w: 1, h: 1 }], movers: [{ box: { x: -1, y: -1, w: 2, h: 1 }, to: { x: 7, y: -1 } }] }),
    );
    run(g, 0.9);
    const x0 = g.hero.body.x;
    run(g, 2.6);
    expect(g.hero.body.grounded).toBe(true);
    expect(g.hero.body.x - x0).toBeGreaterThan(7.5);
  });
});

describe('chat racers and the lobby', () => {
  it('joins, jumps on command and keeps still otherwise', () => {
    const g = new Game(flat());
    expect(g.command('alice', 'join 2')).toBe(true);
    expect(g.racers.get('alice')?.skin).toBe(2);
    run(g, 1);
    const x0 = g.racers.get('alice')!.body.x;
    run(g, 1);
    expect(g.racers.get('alice')!.body.x).toBe(x0);
    g.command('alice', 'r 5');
    const events = run(g, 2);
    expect(events.find((e) => e.type === 'jump')).toMatchObject({ who: 'alice', power: 5 });
    expect(g.racers.get('alice')!.body.x).toBeGreaterThan(x0 + 3);
    expect(g.racers.get('alice')!.jumps).toBe(1);
  });

  it('ignores jump commands from viewers who have not joined, and normal chat', () => {
    const g = new Game(flat());
    expect(g.command('bob', 'r 5')).toBe(false);
    expect(g.command('bob', 'great stream')).toBe(false);
    expect(g.racers.size).toBe(0);
  });

  it('runs timed jumps when the clock reaches their slot', () => {
    const g = new Game(flat());
    g.command('t', 'join');
    run(g, 0.5);
    g.command('t', 'r 3 4');
    const events: { time: number; e: GameEvent }[] = [];
    for (let i = 0; i < Math.round(6 / STEP); i++) {
      g.step();
      for (const e of g.drainEvents()) events.push({ time: g.time, e });
    }
    const jump = events.find((x) => x.e.type === 'jump')!;
    expect(slotAt(jump.time)).toBe(4);
  });

  it('enforces max players, but the streamer can always join', () => {
    const g = new Game(flat(), { maxPlayers: 2 });
    g.command('a', 'join');
    g.command('b', 'join');
    g.command('c', 'join');
    expect(g.drainEvents().find((e) => e.type === 'reject')).toMatchObject({ who: 'c', reason: 'full' });
    g.command('host', 'join', true);
    expect(g.racers.size).toBe(3);
  });

  it('makes a viewer who just died wait, only when the lobby is nearly full', () => {
    const level = flat({ spikes: [{ x: 1, y: 0, w: 3, h: 0.5 }] });
    const busy = new Game(level, { maxPlayers: 3, rejoinCooldown: 10 });
    busy.command('x', 'join');
    busy.command('x', 'r 2');
    run(busy, 2);
    expect(busy.racers.has('x')).toBe(false);
    busy.command('x', 'join');
    expect(busy.drainEvents().find((e) => e.type === 'reject')).toMatchObject({ reason: 'cooldown' });
    run(busy, 10);
    busy.command('x', 'join');
    expect(busy.racers.has('x')).toBe(true);

    const roomy = new Game(level, { maxPlayers: 20, rejoinCooldown: 10 });
    roomy.command('y', 'join');
    roomy.command('y', 'r 2');
    run(roomy, 2);
    roomy.command('y', 'join');
    expect(roomy.racers.has('y')).toBe(true);
  });

  it('ranks winners by fewest jumps and keeps their best', () => {
    const g = new Game(flat({ goal: { x: 4, y: 0, w: 2, h: 3 } }));
    for (const [name, cmd] of [
      ['two', 'r 3 r 4'],
      ['one', 'r 5'],
    ]) {
      g.command(name!, 'join');
      g.racers.get(name!)!.body.x = 0;
      g.command(name!, cmd!);
    }
    run(g, 4);
    expect(g.scoreboard()).toEqual([
      { name: 'one', jumps: 1 },
      { name: 'two', jumps: 2 },
    ]);
  });

  it('reset sends a racer back to the start; exit removes them', () => {
    const g = new Game(flat());
    g.command('z', 'join');
    g.command('z', 'r 5');
    run(g, 2);
    g.command('z', 'reset');
    expect(g.racers.get('z')!.jumps).toBe(0);
    expect(Math.abs(g.racers.get('z')!.body.x)).toBeLessThan(1);
    g.command('z', 'exit');
    expect(g.racers.has('z')).toBe(false);
  });

  it('removes idle racers', () => {
    const g = new Game(flat(), { afkSeconds: 2 });
    g.command('sleepy', 'join');
    const events = run(g, 3);
    expect(events.find((e) => e.type === 'leave')).toMatchObject({ who: 'sleepy', reason: 'afk' });
  });

  it('chat-only mode skips the hero and follows the leading racer', () => {
    const g = new Game(flat());
    g.heroActive = false;
    g.command('lead', 'join');
    g.racers.get('lead')!.body.x = 0;
    g.command('lead', 'r 6');
    run(g, 2);
    expect(g.focus().x).toBe(g.racers.get('lead')!.body.x);
    expect(g.runTime).toBe(0);
  });
});

describe('viewer support (gifts)', () => {
  it('a Snowball shields PIXPAKO from icicles for a few seconds', () => {
    const g = new Game(flat({ spikes: [{ x: 2, y: 0, w: 6, h: 0.5 }] }));
    run(g, 0.3);
    g.support(1, 'ana');
    expect(g.hero.shield).toBe(4);
    const events = run(g, 1.5, { move: 1 });
    expect(events.some((e) => e.type === 'die')).toBe(false);
    // Still standing on the icicles when the shield runs out (4 s after the gift).
    const later = run(g, 3);
    expect(g.hero.shield).toBe(0);
    expect(later.some((e) => e.type === 'die')).toBe(true);
  });

  it('shielded PIXPAKO plows through monsters', () => {
    const g = new Game(flat({ monsters: [{ kind: 'goblin', x: 2, y: 0, range: 0 }] }));
    run(g, 0.3);
    g.support(1, 'ana');
    const events = run(g, 1.5, { move: 1 });
    expect(events.find((e) => e.type === 'monster-down')).toMatchObject({ how: 'shield' });
    expect(events.some((e) => e.type === 'die')).toBe(false);
  });

  it('a Present clears nearby monsters, a Blizzard clears them all', () => {
    const level = flat({ monsters: [{ kind: 'goblin', x: 5, y: 0, range: 0 }, { kind: 'mushroom', x: 60, y: 0, range: 0 }] });
    const near = new Game(level);
    near.support(2, 'bo');
    expect(near.monsters.map((m) => m.alive)).toEqual([false, true]);
    const all = new Game(level);
    all.support(3, 'bo');
    expect(all.monsters.every((m) => !m.alive)).toBe(true);
    expect(all.drainEvents().find((e) => e.type === 'support')).toMatchObject({ tier: 3, user: 'bo', cleared: 2, shield: 12 });
  });

  it("only gives the gifter's chat racer a cosmetic star", () => {
    const g = new Game(flat());
    g.command('cara', 'join');
    const before = { ...g.racers.get('cara')!.body };
    g.support(4, 'Cara');
    const r = g.racers.get('cara')!;
    expect(r.supporter).toBe(true);
    expect(r.body).toEqual(before);
    expect(r.queue).toEqual([]);
  });
});

describe('levels', () => {
  it.each(LEVELS.map((l) => [l.name, l] as const))('%s is well formed', (_name, level) => {
    const onSolid = (p: { x: number; y: number }): boolean =>
      level.solids.some((s) => p.x >= s.x && p.x <= s.x + s.w && Math.abs(boxTop(s) - p.y) < 1e-6);
    expect(onSolid(level.start)).toBe(true);
    for (const c of level.checkpoints) expect(onSolid(c), `checkpoint ${c.x}`).toBe(true);
    expect(level.solids.some((s) => Math.abs(boxTop(s) - level.goal.y) < 1e-6 && s.x <= level.goal.x && s.x + s.w >= level.goal.x + level.goal.w)).toBe(true);
    for (const m of level.monsters) {
      if (!MONSTER_STATS[m.kind].flies) {
        const ends = [m.x, m.x + m.range].map((x) => ({ x, y: m.y }));
        for (const e of ends) expect(onSolid(e), `${m.kind} at ${e.x}`).toBe(true);
      }
      // No monster patrols over a checkpoint (respawning into a monster is unfair).
      for (const c of level.checkpoints) {
        const st = MONSTER_STATS[m.kind];
        const patrol = { x: m.x - st.w / 2 - 0.5, y: m.y, w: m.range + st.w + 1, h: st.h };
        expect(overlaps(patrol, { x: c.x - 0.35, y: c.y, w: 0.7, h: HERO.h }), `${m.kind} over checkpoint ${c.x}`).toBe(false);
      }
    }
  });

  it('every level can be finished (a simple bot runs the main path, without monsters)', () => {
    // The bot runs right, jumps at gaps, walls and icicles, power-jumps at walls taller than a
    // normal jump, and waits (on a lift or at an edge) until something lands within reach.
    // It checks the route isn't blocked; it is not a skill test.
    for (const level of LEVELS) {
      const g = new Game({ ...level, monsters: [] });
      let won = false;
      let charging = 0;
      let runJump = true;
      const deaths: string[] = [];
      for (let i = 0; i < Math.round(300 / STEP) && !won; i++) {
        const b = g.hero.body;
        const feet = { x: b.x + 0.4, y: b.y - 0.3, w: 0.7, h: 0.25 };
        const groundAhead = g.solids.some((s) => overlaps(feet, s));
        const wall = g.solids.find((s) => s.x > b.x && s.x < b.x + 3 && boxTop(s) > b.y + 0.2 && s.y < b.y + 1.5);
        const spike = level.spikes.some((s) => overlaps({ x: b.x + 0.35, y: b.y - 0.5, w: 0.45, h: 1 }, s));
        // Nearest place to land ahead, and how far its near edge is.
        const spiked = (s: { x: number; y: number; w: number; h: number }): boolean =>
          level.spikes.some((k) => k.x <= s.x + 0.1 && k.x + k.w >= s.x + s.w - 0.1 && Math.abs(k.y - boxTop(s)) < 0.01);
        const isLift = (s: object): boolean => g.moverBoxes.includes(s as never);
        const spots = g.solids.filter(
          (s) =>
            s.x + s.w > b.x + 0.8 &&
            s.x < b.x + (isLift(s) ? 1.8 : 4.2) &&
            boxTop(s) <= b.y + 2 &&
            boxTop(s) >= b.y - 12 &&
            !spiked(s) &&
            s !== g.solids[b.ground],
        );
        const landing = spots.length > 0;
        const gap = Math.min(...spots.map((s) => Math.max(0, s.x - b.x)));
        let c: Partial<Controls> = { move: 1, run: true };
        if (charging > 0) {
          charging -= STEP;
          c = charging <= 0 ? { jump: true, move: 1, run: true } : { crouch: true };
        } else if (b.grounded) {
          const tall = wall && boxTop(wall) - b.y > 2;
          const atEdge = !groundAhead || (wall && wall.x - b.x < 1.1) || spike;
          if (tall && (!groundAhead || wall.x - b.x < 1.1)) charging = HERO.chargeTime;
          else if (atEdge && !groundAhead && !landing) c = {};
          else if (atEdge) {
            // Walk-jump onto close, narrow spots (lifts); run-jump across wide gaps.
            runJump = groundAhead || gap > 2;
            c = { move: 1, run: runJump, jump: true };
          }
        } else c = { move: 1, run: runJump, jump: b.vy > 0 };
        g.step(ctl(c));
        for (const e of g.drainEvents()) {
          if (e.type === 'win') won = true;
          if (e.type === 'die' && deaths.length < 3) deaths.push(`${e.cause} at ${e.x.toFixed(1)},${e.y.toFixed(1)}`);
        }
      }
      expect.soft(won, `${level.name}: bot reached x=${g.hero.body.x.toFixed(1)}; died: ${deaths.join(', ')}`).toBe(true);
    }
  });
});
