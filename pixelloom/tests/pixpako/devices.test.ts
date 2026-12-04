import { describe, expect, it } from 'vitest';
import { noControls } from '../../src/pixpako/core/controls';
import { BTN, GamepadInput, padToControls, stick, type PadLike } from '../../src/pixpako/input/gamepad';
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
    const walk = noControls();
    padToControls(pad({ axes: [0.5, 0] }), walk);
    expect(walk).toMatchObject({ move: 1, run: false });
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
    const g = new GamepadInput(() => [pad({ index: 0, down: [BTN.A] }), pad({ index: 1, axes: [-0.6, 0] }), null]);
    const c = noControls();
    g.sample(c);
    expect(c).toMatchObject({ jump: true, move: -1 });
    expect(g.connected).toHaveLength(2);
  });

  it('survives a browser without the Gamepad API', () => {
    const g = new GamepadInput(() => {
      throw new Error('not supported');
    });
    expect(g.sample(noControls())).toEqual([]);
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
});
