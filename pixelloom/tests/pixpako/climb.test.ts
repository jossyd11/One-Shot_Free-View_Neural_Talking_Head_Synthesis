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

// ---- Stage 2: other inputs, chat racers -----------------------------------------------------

import { padToControls, BTN, type PadLike } from '../../src/pixpako/input/gamepad';
import { GestureRecognizer } from '../../src/pixpako/input/gestures';
import { MotionClassifier } from '../../src/pixpako/input/motion';
import { decodeFrame } from '../../src/pixpako/input/recording';
import { parseCommand, MAX_CLIMB } from '../../src/pixpako/core/commands';
import { simulate, type Segment } from './poseSim';

describe('climbing with a gamepad', () => {
  const pad = (o: { axes?: number[]; down?: number[] } = {}): PadLike => ({
    id: 'Xbox', index: 0, connected: true, mapping: 'standard', axes: o.axes ?? [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!o.down?.includes(i), value: o.down?.includes(i) ? 1 : 0 })),
  });
  const read = (p: PadLike): Controls => {
    const c = noControls();
    padToControls(p, c);
    return c;
  };

  it('stick or D-pad up is up (not a jump); A is a real jump', () => {
    expect(read(pad({ down: [BTN.UP] }))).toMatchObject({ up: true, jump: false });
    expect(read(pad({ axes: [0, -0.9] }))).toMatchObject({ up: true, jump: false });
    expect(read(pad({ axes: [0.9, -0.9] })).up).toBe(false); // diagonal: walking
    expect(read(pad({ down: [BTN.A] }))).toMatchObject({ jump: true, jumpKey: true });
    // A while holding up still leaps off (merged through mergeControls).
    const merged = mergeControls(noControls(), read(pad({ down: [BTN.A, BTN.UP] })));
    expect(merged.jumpKey).toBe(true);
  });

  it('climbs the ladder and leaps off with A', () => {
    const g = atLadder();
    const up = read(pad({ down: [BTN.UP] }));
    run(g, 0.4, up);
    expect(g.hero.climbing).toBe(true);
    run(g, 0.02, { ...up, ...read(pad({ down: [BTN.A, BTN.UP] })) });
    expect(g.hero.climbing).toBe(false);
  });
});

describe('climbing by touch', () => {
  const W = 400;
  const rec = (): GestureRecognizer => new GestureRecognizer(() => W);
  const sample = (r: GestureRecognizer, t: number): Controls => {
    const c = noControls();
    r.sample(c, t);
    return mergeControls(noControls(), c);
  };

  it('a straight swipe up that stays down holds up (climbs); a jump is not a real jump there', () => {
    const r = rec();
    r.down(1, 200, 400, 0);
    r.move(1, 200, 330, 80);
    expect(sample(r, 100)).toMatchObject({ up: true, jump: true, jumpKey: false });
    expect(sample(r, 1000)).toMatchObject({ up: true, jump: false }); // still holding: still up
    r.up(1, 200, 330, 1100);
    expect(sample(r, 1200).up).toBe(false);
  });

  it('a diagonal swipe up is a real jump (leaps off a ladder)', () => {
    const r = rec();
    r.down(1, 200, 400, 0);
    r.move(1, 250, 340, 80);
    expect(sample(r, 100)).toMatchObject({ jump: true, jumpKey: true, up: false });
  });

  it('swipe down and hold climbs down (and still blocks on the ground)', () => {
    const r = rec();
    r.down(1, 200, 300, 0);
    r.move(1, 200, 370, 80);
    expect(sample(r, 400)).toMatchObject({ block: true, crouch: true });
    const g = atLadder();
    run(g, 0.5, UP);
    const y = g.hero.body.y;
    run(g, 0.2, { block: true, crouch: true });
    expect(g.hero.body.y).toBeLessThan(y - 0.2);
  });

  it('elsewhere a straight swipe up still jumps', () => {
    const g = new Game(level({ climbables: [], start: { x: 1, y: 0 } }));
    run(g, 0.3);
    const r = rec();
    r.down(1, 200, 400, 0);
    r.move(1, 200, 330, 80);
    expect(run(g, 0.05, sample(r, 100)).filter((e) => e.type === 'jump')).toHaveLength(1);
  });
});

describe('climbing with the camera', () => {
  const rest = { x: 0, y: 0, bend: 0, knee: false } as const;
  const seg = (id: string, seconds: number, arms: 'down' | 'one' | 'oneL' | 'up'): Segment => ({ id, seconds, expect: null, body: () => ({ ...rest, arms }) });
  const script = (arms: ('down' | 'one' | 'oneL' | 'up')[]): Segment[] => [seg('warmup', 1.5, 'down'), ...arms.map((a, i) => seg(`s${i}`, 0.6, a))];
  /** Total climb steps the classifier emits for a script, in climb context. */
  const steps = (arms: ('down' | 'one' | 'oneL' | 'up')[], profile: 'stand' | 'seat' = 'stand', context = true): { steps: number; jumped: boolean; danced: boolean } => {
    const recording = simulate({ fps: 30, width: 640, height: 480, torso: 0.22, noisePx: 1 }, script(arms));
    const c = new MotionClassifier(profile);
    c.climbContext = context;
    let n = 0;
    let jumped = false;
    let danced = false;
    for (const f of recording.frames) {
      const r = c.update(f.p ? decodeFrame(f.p) : null, f.t, recording.aspect);
      n += r.controls.climbSteps;
      jumped ||= r.controls.jump;
      danced ||= r.controls.dance;
    }
    return { steps: n, jumped, danced };
  };

  it('alternate hand raises climb one step each', () => {
    expect(steps(['oneL', 'down', 'one', 'down', 'oneL', 'down', 'one']).steps).toBe(4);
  });

  it('the same hand twice in a row climbs once; both hands up never climbs', () => {
    expect(steps(['one', 'down', 'one', 'down', 'one']).steps).toBe(1);
    expect(steps(['up', 'down', 'up']).steps).toBe(0);
  });

  it('seated, a raised hand at a ladder is a climb, never a jump', () => {
    const at = steps(['oneL', 'down', 'one'], 'seat', true);
    expect(at.steps).toBe(2);
    expect(at.jumped).toBe(false);
    // Away from ladders the seated one-hand jump still works, and nothing climbs.
    const away = steps(['oneL', 'down', 'one'], 'seat', false);
    expect(away.steps).toBe(0);
    expect(away.jumped).toBe(true);
  });

  it('each step climbs half a metre; a step at the top pulls over', () => {
    const g = atLadder();
    // A pulse: one physics step carries the steps, as main.ts does.
    const pulse = (n: number): void => g.step(ctl({ climbSteps: n }));
    pulse(1);
    expect(g.hero.climbing).toBe(true);
    run(g, 0.6);
    expect(g.hero.body.y).toBeCloseTo(HERO.climbStep, 1);
    pulse(1);
    run(g, 0.6);
    expect(g.hero.body.y).toBeCloseTo(2 * HERO.climbStep, 1);
    expect(g.hero.climbing).toBe(true); // just below the hang (1.03 m on this ladder)
    // The next step reaches the top; what is left of it pulls him over.
    pulse(1);
    run(g, 0.8);
    expect(g.hero.climbing).toBe(false);
    expect(g.hero.body.y).toBeCloseTo(boxTop(BLOCK), 3);
  });
});

describe('chat climbing', () => {
  it('parses c N (up), c -N (down), chains, and caps it', () => {
    expect(parseCommand('c 3')).toEqual({ type: 'jumps', jumps: [{ dir: 1, power: 0, time: -1, climb: 3 }] });
    expect(parseCommand('!c -2')).toEqual({ type: 'jumps', jumps: [{ dir: 1, power: 0, time: -1, climb: -2 }] });
    const chain = parseCommand('c 3 r 5');
    expect(chain?.type === 'jumps' && chain.jumps.map((j) => j.climb ?? `r${j.power}`)).toEqual([3, 'r5']);
    expect(parseCommand('c 99')).toEqual({ type: 'jumps', jumps: [{ dir: 1, power: 0, time: -1, climb: MAX_CLIMB }] });
    expect(parseCommand('c 0')).toBeNull();
    expect(parseCommand('c is cool')).toBeNull();
  });

  const withRacer = (extra: Partial<LevelDef> = {}): Game => {
    const g = new Game(level({ start: { x: 4.6, y: 0 }, ...extra }));
    g.command('viewer', 'join');
    run(g, 0.4);
    return g;
  };

  it('a racer at the ladder climbs it, pulls over and stands on the ledge', () => {
    const g = withRacer();
    const r = g.racers.get('viewer')!;
    expect(r.body.grounded).toBe(true);
    g.command('viewer', 'c 4'); // 2 m to the hang on this 2.5 m ladder, then over
    run(g, 2.5);
    expect(r.climb).toBeNull();
    expect(r.body.grounded).toBe(true);
    expect(r.body.y).toBeCloseTo(boxTop(BLOCK), 3);
  });

  it('a racer can stop half way, keep holding on, then leap off with a jump', () => {
    const g = withRacer();
    const r = g.racers.get('viewer')!;
    g.command('viewer', 'c 1');
    run(g, 1);
    expect(r.climb).not.toBeNull();
    const y = r.body.y;
    run(g, 1);
    expect(r.body.y).toBeCloseTo(y, 5); // holding on, no gravity
    g.command('viewer', 'l 3');
    run(g, 0.1);
    expect(r.climb).toBeNull();
    expect(r.body.vx).toBeLessThan(0);
  });

  it('a climb away from any ladder is skipped, so the racer never gets stuck', () => {
    const g = withRacer({ start: { x: 0, y: 0 } });
    const r = g.racers.get('viewer')!;
    g.command('viewer', 'c 3 r 2');
    run(g, 0.5);
    expect(r.climb).toBeNull();
    expect(r.queue).toHaveLength(0);
    expect(r.jumps).toBe(1);
  });

  it('down climbs down and steps off at the floor', () => {
    const g = withRacer();
    const r = g.racers.get('viewer')!;
    g.command('viewer', 'c 1');
    run(g, 0.8);
    g.command('viewer', 'c -3');
    run(g, 1.5);
    expect(r.climb).toBeNull();
    expect(r.body.grounded).toBe(true);
    expect(r.body.y).toBeCloseTo(0, 3);
  });
});

describe('hands on the rungs', () => {
  it('the reach solver brings a two-bone arm to a reachable point', async () => {
    const { Bone, Vector3 } = await import('three');
    const { reach } = await import('../../src/pixpako/render/grip');
    const shoulder = new Bone();
    const elbow = new Bone();
    const hand = new Bone();
    elbow.position.set(0, -0.18, 0);
    hand.position.set(0, -0.14, 0);
    shoulder.add(elbow);
    elbow.add(hand);
    shoulder.updateMatrixWorld(true);
    const target = new Vector3(0.1, 0.12, -0.2);
    expect(reach([shoulder, elbow], hand, target, 12)).toBeLessThan(0.01);
  });

  it('grip points sit on rungs, swap hands as he climbs, and hold the top edge when hanging', async () => {
    const { gripPoints, RUNG } = await import('../../src/pixpako/render/grip');
    const box = LADDER;
    const onRung = (y: number): boolean => {
      const k = (y - box.y - RUNG.first) / RUNG.spacing;
      return Math.abs(k - Math.round(k)) < 1e-6 || Math.abs(y - (boxTop(box) - 0.05)) < 1e-6;
    };
    const a = gripPoints(box, 0.2, HERO.h, false);
    const b = gripPoints(box, 0.2 + RUNG.spacing, HERO.h, false);
    for (const p of [a.left, a.right, b.left, b.right]) expect(onRung(p.y), String(p.y)).toBe(true);
    // One rung higher: the hand that was low is now high (hand over hand).
    expect(a.left.y === b.left.y || a.right.y === b.right.y).toBe(true);
    expect(Math.max(b.left.y, b.right.y)).toBeGreaterThan(Math.max(a.left.y, a.right.y));
    expect(a.left.x).toBeLessThan(a.right.x);
    const h = gripPoints(box, 1, HERO.h, true);
    expect(h.left.y).toBe(boxTop(box));
    expect(h.right.y).toBe(boxTop(box));
  });
});

describe('climbing routes in the levels', () => {
  it.each(LEVELS.filter((l) => l.climbables?.length).map((l) => [l.id, l] as const))('%s: every ladder leads onto a ledge and is not inside a solid', (_id, l) => {
    for (const c of l.climbables!) {
      expect(l.solids.some((s) => Math.abs(boxTop(s) - boxTop(c)) < 0.01 && (Math.abs(s.x - (c.x + c.w)) < 0.01 || Math.abs(s.x + s.w - c.x) < 0.01)), `${c.x}`).toBe(true);
      const inside = l.solids.some((s) => c.x + 0.01 < s.x + s.w && c.x + c.w - 0.01 > s.x && c.y + 0.01 < s.y + s.h && c.y + c.h - 0.01 > s.y);
      expect(inside, `${c.x}`).toBe(false);
    }
  });

  it('icicle-steps: a leap from the high platform grabs the wall ladder and climbs onto the wall', () => {
    const l = LEVELS.find((x) => x.id === 'icicle-steps')!;
    const g = new Game({ ...l, monsters: [], start: { x: 54.4, y: 7.1 } });
    run(g, 0.3);
    run(g, 0.45, { move: 1, run: true, ...SPACE, up: true });
    expect(g.hero.climbing).toBe(true);
    run(g, 4, UP);
    expect(g.hero.climbing).toBe(false);
    expect(g.hero.body.grounded).toBe(true);
    expect(g.hero.body.y).toBeCloseTo(10, 2);
    expect(g.hero.alive).toBe(true);
  });

  it('frost-peak: grabbing the peak ladder mid-air climbs onto the peak wall', () => {
    const l = LEVELS.find((x) => x.id === 'frost-peak')!;
    const g = new Game({ ...l, monsters: [], start: { x: 46.6, y: 5 } });
    run(g, 0.05, UP);
    expect(g.hero.climbing).toBe(true);
    run(g, 3, UP);
    expect(g.hero.body.grounded).toBe(true);
    expect(g.hero.body.y).toBeCloseTo(8.4, 2);
  });
});
