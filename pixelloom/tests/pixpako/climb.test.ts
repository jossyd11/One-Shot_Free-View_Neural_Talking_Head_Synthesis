import { describe, expect, it } from 'vitest';
import { mergeControls, noControls, type Controls } from '../../src/pixpako/core/controls';
import { Game, STEP, type GameEvent } from '../../src/pixpako/core/Game';
import { HERO } from '../../src/pixpako/core/hero';
import { LEVELS } from '../../src/pixpako/core/levels';
import { boxTop, type Box, type LevelDef } from '../../src/pixpako/core/types';
import { KeyboardInput } from '../../src/pixpako/input/keyboard';

/**
 * Hand climbing (spec: PIXPAKO hand climbing, first stage). A flat floor, a 2.5 m ice block from
 * x = 5, and a ladder against its left face (x 4.2 – 5.0).
 */

const LADDER: Box = { x: 4.2, y: 0, w: 0.8, h: 2.5 };
const BLOCK: Box = { x: 5, y: 0, w: 4, h: 2.5 };

const level = (extra: Partial<LevelDef> = {}): LevelDef => ({
  id: 'climb-test',
  name: 'Climb',
  tagline: '',
  start: { x: 4.6, y: 0 },
  goal: { x: 200, y: 0, w: 2, h: 3 },
  solids: [{ x: -50, y: -3, w: 300, h: 3 }, BLOCK],
  spikes: [],
  movers: [],
  checkpoints: [],
  monsters: [],
  climbables: [LADDER],
  par: 10,
  ...extra,
});

const ctl = (c: Partial<Controls> = {}): Controls => ({ ...noControls(), ...c });
/** What the keyboard sends for ↑ / W (up also counts as a jump away from climbables). */
const UP = { up: true, jump: true };
/** Space. */
const SPACE = { jump: true, jumpKey: true };
const DOWN = { crouch: true };

function run(g: Game, seconds: number, c: Partial<Controls> = {}): GameEvent[] {
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += STEP) {
    g.step(ctl(c));
    events.push(...g.drainEvents());
  }
  return events;
}

/** A game with PIXPAKO standing at the foot of the ladder, settled on the floor. */
function atLadder(extra: Partial<LevelDef> = {}): Game {
  const g = new Game(level(extra));
  run(g, 0.3);
  expect(g.hero.body.grounded).toBe(true);
  return g;
}

const hangY = boxTop(LADDER) - HERO.h * HERO.hangGrip;

describe('hand climbing', () => {
  it('pressing up at a ladder grabs it instead of jumping', () => {
    const g = atLadder();
    const events = run(g, 0.05, UP);
    expect(g.hero.climbing).toBe(true);
    expect(events.filter((e) => e.type === 'jump')).toHaveLength(0);
    expect(g.hero.anim()).toBe('climbwall');
  });

  it('climbs up and down at about 2 m/s, with no gravity while holding on', () => {
    const g = atLadder();
    run(g, 0.05, UP);
    const y0 = g.hero.body.y;
    run(g, 0.3, UP); // (the hang at the top is about 1 m up this ladder)
    expect(g.hero.body.y - y0).toBeCloseTo(HERO.climbSpeed * 0.3, 1);
    // Let go of the keys: he stays where he is.
    const y1 = g.hero.body.y;
    run(g, 1);
    expect(g.hero.climbing).toBe(true);
    expect(g.hero.body.y).toBeCloseTo(y1, 5);
    // Down climbs down.
    run(g, 0.25, DOWN);
    expect(y1 - g.hero.body.y).toBeCloseTo(HERO.climbSpeed * 0.25, 1);
  });

  it('hands meet the rungs: he eases onto the ladder centre line', () => {
    const g = atLadder({ start: { x: 4.35, y: 0 } });
    run(g, 0.05, UP);
    run(g, 0.4, UP);
    expect(g.hero.body.x).toBeCloseTo(LADDER.x + LADDER.w / 2, 2);
  });

  it('climbing down onto the floor steps off', () => {
    const g = atLadder();
    run(g, 0.4, UP);
    expect(g.hero.climbing).toBe(true);
    run(g, 1, DOWN);
    expect(g.hero.climbing).toBe(false);
    expect(g.hero.body.grounded).toBe(true);
  });

  it('hangs by the hands at the top edge', () => {
    const g = atLadder();
    run(g, 2, UP); // past the top: stops there
    // Without the pull-over (a free-standing ladder), he just hangs.
    const pole = atLadder({ solids: [{ x: -50, y: -3, w: 300, h: 3 }] });
    run(pole, 2, UP);
    expect(pole.hero.climb?.hang).toBe(true);
    expect(pole.hero.anim()).toBe('hang');
    expect(pole.hero.body.y).toBeCloseTo(hangY, 5);
    expect(pole.hero.body.vy).toBe(0);
  });

  it('up at the top pulls him over onto the ledge (holding up, or a fresh press)', () => {
    // Holding up all the way: a short hang, then the pull-up.
    const held = atLadder();
    run(held, 2.5, UP);
    expect(held.hero.climbing).toBe(false);
    expect(held.hero.mantling).toBe(false);
    expect(held.hero.body.grounded).toBe(true);
    expect(held.hero.body.y).toBeCloseTo(boxTop(BLOCK), 3);
    expect(held.hero.body.x - HERO.w / 2).toBeGreaterThanOrEqual(BLOCK.x - 1e-6);
    // Climb to the top, let go of up (hang), then tap up.
    const tap = atLadder();
    const toTop = (boxTop(LADDER) - HERO.h * HERO.hangGrip) / HERO.climbSpeed + 0.05;
    run(tap, toTop, UP);
    run(tap, 0.5);
    expect(tap.hero.climb?.hang).toBe(true);
    run(tap, 0.02, UP);
    expect(tap.hero.mantling).toBe(true);
    run(tap, 0.6);
    expect(tap.hero.body.y).toBeCloseTo(boxTop(BLOCK), 3);
  });

  it('down at the top lets go', () => {
    const g = atLadder();
    const toTop = (boxTop(LADDER) - HERO.h * HERO.hangGrip) / HERO.climbSpeed + 0.05;
    run(g, toTop, UP);
    run(g, 0.1);
    expect(g.hero.climb?.hang).toBe(true);
    run(g, 0.02, DOWN);
    expect(g.hero.climbing).toBe(false);
    const y = g.hero.body.y;
    run(g, 0.2);
    expect(g.hero.body.y).toBeLessThan(y - 0.1); // falling
  });

  it('a jump leaps off, away from the wall, and he cannot regrab at once', () => {
    const g = atLadder();
    run(g, 0.4, UP);
    const events = run(g, 0.02, { ...UP, ...SPACE }); // Space while holding up
    expect(g.hero.climbing).toBe(false);
    expect(events.filter((e) => e.type === 'jump')).toHaveLength(1);
    expect(g.hero.body.vx).toBeLessThan(0); // the block is on the right: away is left
    expect(g.hero.body.vy).toBeGreaterThan(0);
    run(g, 0.1, UP);
    expect(g.hero.climbing).toBe(false);
  });

  it('getting hit knocks him off', () => {
    const g = atLadder();
    run(g, 0.4, UP);
    g.hero.knockBack(-1);
    expect(g.hero.climbing).toBe(false);
    run(g, 0.2, UP);
    expect(g.hero.climbing).toBe(false); // still stunned / regrab delay
  });

  it('death and respawn clear the climb state', () => {
    const g = atLadder();
    run(g, 0.4, UP);
    expect(g.hero.kill()).toBe(true);
    expect(g.hero.climbing).toBe(false);
    run(g, HERO.respawnDelay + 0.1);
    expect(g.hero.alive).toBe(true);
    expect(g.hero.climbing).toBe(false);
    expect(g.hero.anim()).not.toBe('climbwall');
  });

  it('only marked surfaces can be climbed; elsewhere up still jumps', () => {
    const g = new Game(level({ climbables: [], start: { x: 1, y: 0 } }));
    run(g, 0.3);
    const events = run(g, 0.05, UP);
    expect(events.filter((e) => e.type === 'jump')).toHaveLength(1);
    expect(g.hero.climbing).toBe(false);
    // Space jumps at a ladder too, it never grabs.
    const at = atLadder();
    expect(run(at, 0.05, SPACE).filter((e) => e.type === 'jump')).toHaveLength(1);
    expect(at.hero.climbing).toBe(false);
  });
});

describe('climb controls', () => {
  (globalThis as { document?: unknown }).document ??= { addEventListener() {}, removeEventListener() {} };
  class Keys {
    private l = new Map<string, ((e: unknown) => void)[]>();
    addEventListener(t: string, f: (e: unknown) => void): void {
      this.l.set(t, [...(this.l.get(t) ?? []), f]);
    }
    removeEventListener(): void {}
    fire(t: 'keydown' | 'keyup', code: string): void {
      for (const f of this.l.get(t) ?? []) f({ code, repeat: false, target: null, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
    }
  }

  it('↑ / W send up (and still jump); Space sends a real jump', () => {
    const k = new Keys();
    const kb = new KeyboardInput(k as never);
    const sample = (): Controls => {
      const c = noControls();
      kb.sample(c);
      return c;
    };
    for (const code of ['ArrowUp', 'KeyW']) {
      k.fire('keydown', code);
      expect(sample()).toMatchObject({ up: true, jump: true, jumpKey: false });
      k.fire('keyup', code);
    }
    k.fire('keydown', 'Space');
    expect(sample()).toMatchObject({ up: false, jump: true, jumpKey: true });
  });

  it('inputs without an up direction (touch, camera, gamepad A) always count as a real jump', () => {
    const into = noControls();
    mergeControls(into, { ...noControls(), jump: true });
    expect(into.jumpKey).toBe(true);
    const kb = noControls();
    mergeControls(kb, { ...noControls(), jump: true, up: true });
    expect(kb.jumpKey).toBe(false);
  });
});

describe('the first-snow ladder', () => {
  const first = LEVELS.find((l) => l.id === 'first-snow')!;

  it('has one short ladder that leads onto a ledge, as a safe tutorial', () => {
    expect(first.climbables).toHaveLength(1);
    const ladder = first.climbables![0]!;
    expect(ladder.h).toBeLessThanOrEqual(2.5);
    // A fall from the top is harmless: it stands on the floor, no icicles below.
    expect(first.spikes.some((s) => s.x < ladder.x + ladder.w && s.x + s.w > ladder.x)).toBe(false);
    // Its top is level with a solid beside it, which the pull-up lands on.
    expect(first.solids.some((s) => Math.abs(boxTop(s) - boxTop(ladder)) < 0.01 && Math.abs(s.x - (ladder.x + ladder.w)) < 0.01)).toBe(true);
  });

  it('can be climbed from the floor and pulled over', () => {
    const ladder = first.climbables![0]!;
    const g = new Game({ ...first, monsters: [], start: { x: ladder.x + ladder.w / 2, y: 0 } });
    run(g, 0.3);
    run(g, 2.5, UP);
    expect(g.hero.climbing).toBe(false);
    expect(g.hero.body.grounded).toBe(true);
    expect(g.hero.body.y).toBeCloseTo(boxTop(ladder), 3);
  });
});
