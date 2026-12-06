import { describe, expect, it } from 'vitest';
import { noControls } from '../../src/pixpako/core/controls';
import { BTN, GamepadInput, padToControls, stick, type PadLike } from '../../src/pixpako/input/gamepad';
import { KeyboardInput } from '../../src/pixpako/input/keyboard';
import { Hero, HERO } from '../../src/pixpako/core/hero';
import { moveBody } from '../../src/pixpako/core/physics';
import type { Controls } from '../../src/pixpako/core/controls';
import { AdaptiveQuality, initialTier, useLiteCharacter } from '../../src/pixpako/render/quality';

function pad(o: { axes?: number[]; down?: number[]; index?: number; id?: string } = {}): PadLike {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: !!o.down?.includes(i), value: o.down?.includes(i) ? 1 : 0 }));
  return { id: o.id ?? 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: o.index ?? 0, connected: true, mapping: 'standard', axes: o.axes ?? [0, 0, 0, 0], buttons };
}

describe('game controllers', () => {
  it('ignores stick drift inside the dead zone', () => {
    expect(stick(0.1, -0.15)).toEqual({ x: 0, y: 0 });
    const c = noControls();
    padToControls(pad({ axes: [0.2, 0.1] }), c);
    expect(c.move).toBe(0);
  });

  it('walks with the stick or D-pad, runs at full tilt or with X / RT', () => {
    // Analog: a half push creeps, most of the way is a full walk.
    const creep = noControls();
    padToControls(pad({ axes: [0.5, 0] }), creep);
    expect(creep.run).toBe(false);
    expect(creep.move).toBeGreaterThan(0.6);
    expect(creep.move).toBeLessThan(0.8);
    const walk = noControls();
    padToControls(pad({ axes: [0.8, 0] }), walk);
    expect(walk).toMatchObject({ move: 1, run: false });
    const edge = noControls();
    padToControls(pad({ axes: [0.27, 0] }), edge);
    expect(edge.move).toBe(0); // inside 0.05 of the dead zone edge: still nothing
    const justOut = noControls();
    padToControls(pad({ axes: [0.32, 0] }), justOut);
    expect(justOut.move).toBeGreaterThanOrEqual(0.45);
    const tilt = noControls();
    padToControls(pad({ axes: [-0.95, 0] }), tilt);
    expect(tilt).toMatchObject({ move: -1, run: true });
    const dpad = noControls();
    padToControls(pad({ down: [BTN.RIGHT, BTN.X] }), dpad);
    expect(dpad).toMatchObject({ move: 1, run: true });
  });

  it('maps the face buttons, shoulders and stick-down', () => {
    const c = noControls();
    padToControls(pad({ down: [BTN.A, BTN.B, BTN.RB, BTN.Y] }), c);
    expect(c).toMatchObject({ jump: true, kick: true, block: true, dance: true });
    const crouch = noControls();
    padToControls(pad({ axes: [0, 0.8] }), crouch);
    expect(crouch.crouch).toBe(true);
  });

  it('reports menu actions once per press, from buttons and stick pushes', () => {
    let pads: PadLike[] = [pad({ down: [BTN.A] })];
    const g = new GamepadInput(() => pads);
    expect(g.sample(noControls())).toEqual(['confirm']);
    expect(g.sample(noControls())).toEqual([]);
    pads = [pad({ down: [BTN.START], axes: [0.9, 0] })];
    expect(g.sample(noControls()).sort()).toEqual(['pause', 'right']);
    expect(g.sample(noControls())).toEqual([]);
    pads = [pad()];
    g.sample(noControls());
    pads = [pad({ axes: [-0.9, 0] })];
    expect(g.sample(noControls())).toEqual(['left']);
    expect(g.connected).toEqual(['Xbox Wireless Controller (STANDARD GAMEPAD)']);
  });

  it('merges several controllers', () => {
    const g = new GamepadInput(() => [pad({ index: 0, down: [BTN.A] }), pad({ index: 1, axes: [-0.9, 0] }), null]);
    const c = noControls();
    g.sample(c);
    expect(c).toMatchObject({ jump: true, move: -1, run: true });
    expect(g.connected).toHaveLength(2);
  });

  it('survives a browser without the Gamepad API', () => {
    const g = new GamepadInput(() => {
      throw new Error('not supported');
    });
    expect(g.sample(noControls())).toEqual([]);
  });
});

/** A tiny event target standing in for window. */
class Keys {
  private l = new Map<string, ((e: unknown) => void)[]>();
  addEventListener(t: string, f: (e: unknown) => void): void {
    this.l.set(t, [...(this.l.get(t) ?? []), f]);
  }
  removeEventListener(): void {}
  fire(t: 'keydown' | 'keyup', code: string, repeat = false): void {
    for (const f of this.l.get(t) ?? []) f({ code, repeat, target: null, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
  }
}

describe('keyboard', () => {
  (globalThis as { document?: unknown }).document ??= { addEventListener() {}, removeEventListener() {} };

  it('the last direction pressed wins when left and right are both held', () => {
    const k = new Keys();
    const kb = new KeyboardInput(k as never);
    const move = (): number => {
      const c = noControls();
      kb.sample(c);
      return c.move;
    };
    k.fire('keydown', 'ArrowLeft');
    expect(move()).toBe(-1);
    k.fire('keydown', 'ArrowRight');
    expect(move()).toBe(1);
    k.fire('keydown', 'ArrowLeft', true); // auto-repeat doesn't steal the direction back
    expect(move()).toBe(1);
    k.fire('keyup', 'ArrowRight');
    expect(move()).toBe(-1);
  });

  it('two keys for the same button: letting go of one keeps it held', () => {
    const k = new Keys();
    const kb = new KeyboardInput(k as never);
    k.fire('keydown', 'KeyA');
    k.fire('keydown', 'ArrowLeft');
    k.fire('keyup', 'KeyA');
    const c = noControls();
    kb.sample(c);
    expect(c.move).toBe(-1);
  });
});

describe('hero feel', () => {
  const floor = [{ x: -50, y: -1, w: 100, h: 1 }];
  const step = (h: Hero, c: Partial<Controls>, dt = 1 / 120): void => {
    h.control({ ...noControls(), ...c }, dt, []);
    moveBody(h.body, dt, floor);
    h.afterMove([]);
  };

  it('a jump held through a knock-back does not fire by itself when the stun ends', () => {
    const h = new Hero(0, 0);
    for (let i = 0; i < 30; i++) step(h, {});
    h.knockBack(1);
    for (let i = 0; i < 240; i++) step(h, { jump: true });
    expect(h.jumps).toBe(0);
    // Releasing and pressing again jumps as normal.
    step(h, {});
    step(h, { jump: true });
    expect(h.jumps).toBe(1);
  });

  it('a kick pressed just before the last one ends still comes out', () => {
    const h = new Hero(0, 0);
    const kicks: string[] = [];
    const run = (c: Partial<Controls>, n: number): void => {
      for (let i = 0; i < n; i++) {
        const ev: { type: string }[] = [];
        h.control({ ...noControls(), ...c }, 1 / 120, ev as never);
        moveBody(h.body, 1 / 120, floor);
        kicks.push(...ev.filter((e) => e.type === 'kick').map((e) => e.type));
      }
    };
    run({}, 20);
    run({ kick: true }, 2);
    run({}, Math.round((HERO.kickTime - 0.08) * 120));
    run({ kick: true }, 2); // 0.08 s early
    run({}, 40);
    expect(kicks).toHaveLength(2);
  });

  it('turning around on the ground is snappier than starting from a stop', () => {
    const turn = new Hero(0, 0);
    for (let i = 0; i < 120; i++) step(turn, { move: 1 });
    let t = 0;
    while (turn.body.vx > -HERO.walk + 0.01 && t < 2) {
      step(turn, { move: -1 });
      t += 1 / 120;
    }
    const start = new Hero(0, 0);
    for (let i = 0; i < 30; i++) step(start, {});
    let t2 = 0;
    while (start.body.vx > -HERO.walk + 0.01 && t2 < 2) {
      step(start, { move: -1 });
      t2 += 1 / 120;
    }
    // Reversing covers twice the speed change, in well under twice the time.
    expect(t).toBeLessThan(t2 * 1.5);
  });
});

describe('ledge assist and corner correction', () => {
  type Solid = { x: number; y: number; w: number; h: number };
  const sim = (solids: Solid[], start: [number, number], input: (t: number) => Partial<Controls>, seconds: number) => {
    const h = new Hero(start[0], start[1]);
    const anims = new Set<string>();
    for (let t = 0; t < seconds; t += 1 / 120) {
      h.control({ ...noControls(), ...input(t) }, 1 / 120, []);
      if (!h.mantling) moveBody(h.body, 1 / 120, solids, HERO.cornerNudge);
      h.ledgeAssist(solids);
      h.afterMove([]);
      anims.add(h.anim());
    }
    return { h, anims };
  };
  const floor: Solid = { x: -20, y: -1, w: 40, h: 1 };

  it('a jump that ends just short of a ledge pulls PIXPAKO up onto it', () => {
    // A 2.6 m wall: a full jump (~2.2 m) falls 0.4 m short of the top.
    const wall: Solid = { x: 2, y: 0, w: 12, h: 2.6 };
    const { h, anims } = sim([floor, wall], [0, 0], (t) => ({ move: 1, jump: t > 0.2 && t < 0.6 }), 2);
    expect(h.body.y).toBeCloseTo(2.6, 2);
    expect(h.body.x).toBeGreaterThan(2.3);
    expect(anims.has('climb')).toBe(true);
  });

  it('does not reach ledges a power jump is meant for', () => {
    // Icicle Steps: the 2.9 m wall at x = 57 still needs crouch-then-jump.
    const wall: Solid = { x: 2, y: 0, w: 12, h: 2.9 };
    const { h } = sim([floor, wall], [0, 0], (t) => ({ move: 1, jump: t > 0.2 && t < 0.6 }), 2);
    expect(h.body.y).toBeLessThan(0.1);
  });

  it('only climbs when the player pushes towards the ledge, and steps up low lips', () => {
    const wall: Solid = { x: 2, y: 0, w: 12, h: 2.6 };
    // Jumps straight up next to the wall without pushing into it: no climb.
    const still = sim([floor, wall], [1.6, 0], (t) => ({ jump: t > 0.2 && t < 0.6 }), 2);
    expect(still.h.body.y).toBeLessThan(0.1);
    const lip: Solid = { x: 2, y: 0, w: 4, h: 0.3 };
    const step = sim([floor, lip], [0, 0], () => ({ move: 1 }), 1.5);
    expect(step.h.body.y).toBeCloseTo(0.3, 2);
    expect(step.h.body.x).toBeGreaterThan(3);
  });

  it('a head that clips a ledge corner slides past it instead of stopping the jump', () => {
    // A ceiling block whose right edge overlaps PIXPAKO's head by 0.12 m.
    const ceiling: Solid = { x: -3, y: 1.9, w: 3 - 0.35 + 0.12, h: 0.5 };
    const nudged = sim([floor, ceiling], [0, 0], (t) => ({ jump: t < 0.5 }), 0.45);
    expect(nudged.h.body.y).toBeGreaterThan(1.9);
    // A solid hit (more than the nudge) still stops the jump.
    const roof: Solid = { x: -3, y: 1.9, w: 3.3, h: 0.5 };
    const bonk = sim([floor, roof], [0, 0], (t) => ({ jump: t < 0.5 }), 0.45);
    expect(bonk.h.body.y).toBeLessThan(0.4);
  });
});

describe('graphics quality', () => {
  it('picks a starting tier from device hints', () => {
    expect(initialTier({ coarse: false, memoryGb: 8, cores: 8 })).toBe(2);
    expect(initialTier({ coarse: false })).toBe(2);
    expect(initialTier({ coarse: true, memoryGb: 8, cores: 8 })).toBe(1);
    expect(initialTier({ coarse: true })).toBe(1); // iOS reports no memory
    expect(initialTier({ coarse: true, memoryGb: 2, cores: 8 })).toBe(0);
    expect(initialTier({ coarse: false, memoryGb: 4, cores: 4 })).toBe(1);
    expect(useLiteCharacter({ coarse: true }, 1)).toBe(true);
    expect(useLiteCharacter({ coarse: false }, 2)).toBe(false);
  });

  it('steps down when frames are slow, back up (to the cap) when fast, without flickering', () => {
    const q = new AdaptiveQuality(2);
    const run = (ms: number, seconds: number): number[] => {
      const changes: number[] = [];
      for (let t = 0; t < seconds; t += ms / 1000) {
        const c = q.sample(ms);
        if (c !== null) changes.push(c);
      }
      return changes;
    };
    expect(run(16.7, 10)).toEqual([]);
    expect(run(30, 4)).toEqual([1]);
    // Still slow after the cooldown: down again.
    expect(run(30, 8)).toEqual([0]);
    expect(run(8, 30)).toEqual([1, 2]);
    expect(run(8, 30)).toEqual([]);
    expect(q.tier).toBe(2);
  });

  it('ignores stalls such as tab switches', () => {
    const q = new AdaptiveQuality(2);
    for (let i = 0; i < 50; i++) expect(q.sample(500)).toBeNull();
    expect(q.tier).toBe(2);
  });

  // Feeds `ms` frames for `seconds`; returns tier changes.
  const feed = (q: AdaptiveQuality, ms: number, seconds: number): number[] => {
    const changes: number[] = [];
    for (let t = 0; t < seconds; t += ms / 1000) {
      const c = q.sample(ms);
      if (c !== null) changes.push(c);
    }
    return changes;
  };

  it('recovers on a 60 Hz screen once the game holds 60 fps again', () => {
    const q = new AdaptiveQuality(2);
    feed(q, 16.7, 5);
    expect(q.refreshMs).toBeCloseTo(16.67, 1);
    expect(feed(q, 30, 4)).toEqual([1]); // a slowdown
    expect(feed(q, 16.7, 20)).toEqual([2]); // back to full speed: back up
    expect(q.tier).toBe(2);
  });

  it('recovers on a 120 Hz screen, and treats 60 fps there as healthy, not as headroom', () => {
    const q = new AdaptiveQuality(2);
    feed(q, 8.33, 5);
    expect(q.refreshMs).toBeCloseTo(8.33, 1);
    expect(feed(q, 30, 4)).toEqual([1]);
    expect(feed(q, 16.7, 20)).toEqual([]); // 60 fps: no step down, but not "fast" either
    expect(feed(q, 8.33, 20)).toEqual([2]);
  });

  it('never mistakes a device stuck at 30 fps for a 30 Hz screen', () => {
    const q = new AdaptiveQuality(1, 2);
    expect(feed(q, 33.4, 60)).toEqual([0]);
    expect(q.refreshMs).toBeCloseTo(16.67, 1);
    expect(feed(q, 33.4, 60)).toEqual([]);
  });

  it('ignores a stall in the middle of steady play', () => {
    const q = new AdaptiveQuality(2);
    feed(q, 16.7, 3);
    // An uncapped 900 ms hitch (tab switch) followed by normal frames changes nothing.
    expect(q.sample(900)).toBeNull();
    expect(feed(q, 16.7, 10)).toEqual([]);
    expect(q.tier).toBe(2);
  });

  it('backs off when stepping up keeps failing', () => {
    const q = new AdaptiveQuality(1, 2);
    const upAt = (): number => {
      let t = 0;
      for (; t < 400; t += 0.0167) if (q.sample(16.7) !== null) return t;
      return Infinity;
    };
    const first = upAt();
    expect(first).toBeLessThan(15);
    // The higher tier was too much (slow for longer than the 4 s cooldown after a change).
    expect(feed(q, 30, 8)).toEqual([1]);
    const second = upAt();
    expect(second).toBeGreaterThan(first * 1.8); // waited about twice as long
    expect(feed(q, 30, 8)).toEqual([1]);
    expect(upAt()).toBeGreaterThan(second * 1.8);
  });
});
