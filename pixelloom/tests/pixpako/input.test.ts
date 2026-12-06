import { describe, expect, it } from 'vitest';
import { noControls, type Controls } from '../../src/pixpako/core/controls';
import { GESTURES, GestureRecognizer } from '../../src/pixpako/input/gestures';
import { MOTION, MotionClassifier, type ImagePoint } from '../../src/pixpako/input/motion';
import { formatTime, isBetterRun, parsePrefs, PREF_DEFAULTS } from '../../src/pixpako/prefs';

const W = 1000;

function sample(rec: GestureRecognizer, t: number): Controls {
  rec.update(t);
  const c = noControls();
  rec.sample(c, t);
  return c;
}

/** Moves a finger in a straight line over `ms`, in 16 ms steps. */
function drag(rec: GestureRecognizer, id: number, x0: number, y0: number, x1: number, y1: number, t0: number, ms: number): number {
  for (let t = 16; t <= ms; t += 16) rec.move(id, x0 + ((x1 - x0) * t) / ms, y0 + ((y1 - y0) * t) / ms, t0 + t);
  return t0 + ms;
}

describe('touch gestures', () => {
  it('tap kicks', () => {
    const r = new GestureRecognizer(() => W);
    r.down(1, 500, 400, 0);
    r.up(1, 502, 401, 90);
    expect(sample(r, 100).kick).toBe(true);
    expect(sample(r, 400).kick).toBe(false);
    expect(r.last?.name).toBe('tap-kick');
  });

  it('holding the left or right side walks that way; dragging further runs', () => {
    const r = new GestureRecognizer(() => W);
    r.down(1, 100, 500, 0);
    expect(sample(r, 100).move).toBe(0);
    expect(sample(r, GESTURES.holdMs + 10)).toMatchObject({ move: -1, run: false });
    r.down(2, 900, 500, 1000);
    r.up(1, 100, 500, 1000);
    sample(r, 1000 + GESTURES.holdMs + 10);
    drag(r, 2, 900, 500, 990, 500, 1200, 300);
    expect(sample(r, 1500)).toMatchObject({ move: 1, run: true });
    r.up(2, 990, 500, 1600);
    expect(sample(r, 1700).move).toBe(0);
  });

  it('swipe up jumps; diagonal swipes steer the jump', () => {
    const r = new GestureRecognizer(() => W);
    r.down(1, 500, 600, 0);
    const t = drag(r, 1, 500, 600, 500, 480, 0, 120);
    expect(sample(r, t).jump).toBe(true);
    expect(r.last?.name).toBe('swipe-jump');
    r.up(1, 500, 480, t + 20);

    const d = new GestureRecognizer(() => W);
    d.down(1, 500, 600, 0);
    const t2 = drag(d, 1, 500, 600, 580, 500, 0, 120);
    expect(sample(d, t2)).toMatchObject({ jump: true, move: 1 });
    expect(d.last?.name).toBe('swipe-jump-right');
  });

  it('walk with one thumb and swipe up with the other for a running jump', () => {
    const r = new GestureRecognizer(() => W);
    r.down(1, 950, 500, 0);
    sample(r, GESTURES.holdMs + 10);
    r.down(2, 500, 600, 400);
    const t = drag(r, 2, 500, 600, 505, 470, 400, 120);
    expect(sample(r, t)).toMatchObject({ move: 1, jump: true });
  });

  it('holding the middle charges, releasing does a power jump', () => {
    const r = new GestureRecognizer(() => W);
    r.down(1, 500, 500, 0);
    expect(sample(r, 300).crouch).toBe(true);
    r.up(1, 500, 500, 900);
    expect(sample(r, 910)).toMatchObject({ crouch: false, jump: true });
    expect(r.last?.name).toBe('release-power-jump');
  });

  it('swipe left/right runs, swipe down blocks while held', () => {
    const r = new GestureRecognizer(() => W);
    r.down(1, 500, 400, 0);
    const t = drag(r, 1, 500, 400, 400, 405, 0, 100);
    expect(sample(r, t)).toMatchObject({ move: -1, run: true });
    r.up(1, 400, 405, t + 10);
    r.down(2, 500, 300, 1000);
    const t2 = drag(r, 2, 500, 300, 505, 380, 1000, 100);
    expect(sample(r, t2).block).toBe(true);
    r.up(2, 505, 380, t2 + 500);
    expect(sample(r, t2 + 510).block).toBe(false);
  });

  it('a two-finger tap dances (and does not kick)', () => {
    const r = new GestureRecognizer(() => W);
    r.down(1, 400, 400, 0);
    r.down(2, 600, 400, 40);
    r.up(1, 400, 400, 120);
    expect(sample(r, 125).kick).toBe(false);
    r.up(2, 600, 400, 140);
    const c = sample(r, 150);
    expect(c.dance).toBe(true);
    expect(c.kick).toBe(false);
  });
});

/** A standing person: hips at (cx, hipY), torso 0.25 of the frame tall. */
function person(o: { cx?: number; hipY?: number; lift?: number; wrists?: 'down' | 'up' | 'guard' | 'one' | 'punch'; knee?: boolean } = {}): ImagePoint[] {
  const cx = o.cx ?? 0.5;
  const hy = (o.hipY ?? 0.6) - (o.lift ?? 0);
  const T = 0.25;
  const sy = hy - T;
  const p: ImagePoint[] = Array.from({ length: 33 }, () => ({ x: cx, y: hy, visibility: 0.99 }));
  const set = (i: number, x: number, y: number): void => void (p[i] = { x, y, visibility: 0.99 });
  set(0, cx, sy - 0.12);
  set(11, cx + 0.07, sy);
  set(12, cx - 0.07, sy);
  set(23, cx + 0.05, hy);
  set(24, cx - 0.05, hy);
  set(25, cx + 0.05, o.knee ? hy + 0.05 : hy + 0.2);
  set(26, cx - 0.05, hy + 0.2);
  set(27, cx + 0.05, hy + 0.4);
  set(28, cx - 0.05, hy + 0.4);
  const w = o.wrists ?? 'down';
  const wr: Record<string, [number, number, number, number]> = {
    down: [cx + 0.1, hy - 0.02, cx - 0.1, hy - 0.02],
    up: [cx + 0.08, sy - 0.25, cx - 0.08, sy - 0.25],
    guard: [cx + 0.03, sy - 0.05, cx - 0.03, sy - 0.05],
    one: [cx + 0.1, hy - 0.02, cx - 0.08, sy - 0.25],
    punch: [cx + 0.35, sy + 0.01, cx - 0.1, hy - 0.02],
  };
  const [lx, ly, rx, ry] = wr[w]!;
  set(15, lx, ly);
  set(16, rx, ry);
  return p;
}

function calibrated(profile: 'stand' | 'seat' = 'stand'): { m: MotionClassifier; t: number } {
  const m = new MotionClassifier(profile);
  let t = 0;
  for (; t < MOTION.calibrateSeconds + 0.2; t += 1 / 30) m.update(person(), t);
  expect(m.calibrated).toBe(true);
  return { m, t };
}

describe('camera body control', () => {
  it('waits for the person to stand still before calibrating', () => {
    const m = new MotionClassifier();
    expect(m.update(null, 0).status).toBe('no-person');
    let t = 0;
    for (; t < 1; t += 1 / 30) expect(m.update(person({ cx: 0.5 + Math.sin(t * 40) * 0.05 }), t).status).toBe('calibrating');
    for (let k = 0; k < 40; k++, t += 1 / 30) m.update(person(), t);
    expect(m.calibrated).toBe(true);
  });

  it('asks the player to step back when the hips are not visible', () => {
    const m = new MotionClassifier();
    const p = person();
    p[23]!.visibility = 0.1;
    p[24]!.visibility = 0.1;
    expect(m.update(p, 0).status).toBe('step-back');
  });

  it('stepping sideways walks, further runs, and mirroring flips the direction', () => {
    const { m, t } = calibrated();
    let r = m.update(person({ cx: 0.5 }), t);
    for (let k = 1; k < 10; k++) r = m.update(person({ cx: 0.4 }), t + k / 30);
    // Mirrored selfie view: moving to image-left is the player's right.
    expect(r.controls).toMatchObject({ move: 1, run: false });
    for (let k = 10; k < 20; k++) r = m.update(person({ cx: 0.25 }), t + k / 30);
    expect(r.controls).toMatchObject({ move: 1, run: true });
    m.mirror = false;
    r = m.update(person({ cx: 0.25 }), t + 1);
    expect(r.controls.move).toBe(-1);
  });

  it('jumping up holds jump; squatting crouches', () => {
    const { m, t } = calibrated();
    let r = m.update(person(), t);
    for (let k = 1; k < 6; k++) r = m.update(person({ lift: 0.07 }), t + k / 30);
    expect(r.controls.jump).toBe(true);
    for (let k = 6; k < 14; k++) r = m.update(person(), t + k / 30);
    expect(r.controls.jump).toBe(false);
    // A squat has to be held briefly (the dip before a jump is not a squat).
    for (let k = 14; k < 32; k++) r = m.update(person({ lift: -0.08 }), t + k / 30);
    expect(r.controls).toMatchObject({ crouch: true, jump: false, kick: false });
  });

  it('a raised knee or a sideways punch kicks (with a cooldown)', () => {
    const { m, t } = calibrated();
    const knee = m.update(person({ knee: true }), t);
    for (let k = 1; k < 4 && !knee.controls.kick; k++) Object.assign(knee, m.update(person({ knee: true }), t + k / 30));
    expect(knee.controls.kick).toBe(true);
    expect(m.update(person({ knee: true }), t + 0.2).controls.kick).toBe(false);
    // Kicks re-arm once the leg is back down.
    for (let k = 0; k < 10; k++) m.update(person(), t + 0.4 + k / 30);
    let r = m.update(person({ wrists: 'punch' }), t + 1);
    for (let k = 1; k < 4 && !r.controls.kick; k++) r = m.update(person({ wrists: 'punch' }), t + 1 + k / 30);
    expect(r.moves).toContain('Punch');
  });

  it('hands before the face block; both hands up (held) dance once', () => {
    const { m, t } = calibrated();
    let r = m.update(person({ wrists: 'guard' }), t);
    for (let k = 1; k < 4; k++) r = m.update(person({ wrists: 'guard' }), t + k / 30);
    expect(r.controls.block).toBe(true);
    let danced = 0;
    for (let k = 0; k < 40; k++) danced += m.update(person({ wrists: 'up' }), t + 1 + k / 30).controls.dance ? 1 : 0;
    expect(danced).toBe(1);
  });

  it('seated: leaning walks and raising one hand jumps', () => {
    const { m, t } = calibrated('seat');
    let r = m.update(person(), t);
    for (let k = 1; k < 8; k++) r = m.update(person({ wrists: 'one' }), t + k / 30);
    expect(r.controls.jump).toBe(true);
    for (let k = 8; k < 18; k++) r = m.update(person({ cx: 0.6 }), t + k / 30);
    expect(r.controls.move).toBe(-1);
  });
});

describe('prefs', () => {
  it('keeps valid values and drops tampered ones', () => {
    const p = parsePrefs({
      level: 'frost-peak',
      sound: false,
      profile: 'seat',
      maxPlayers: 500,
      rejoinCooldown: -4,
      unlocked: 99,
      best: { 'first-snow': { time: 12.3, deaths: 1, jumps: 9 }, nope: { time: 1, deaths: 0, jumps: 0 }, 'icicle-steps': { time: 'x' } },
      chatPlay: 'yes',
    });
    expect(p).toMatchObject({ level: 'frost-peak', sound: false, profile: 'seat', maxPlayers: 50, rejoinCooldown: 0, unlocked: 3, chatPlay: true });
    expect(Object.keys(p.best)).toEqual(['first-snow']);
    expect(parsePrefs('garbage')).toEqual({ ...PREF_DEFAULTS, best: {} });
    expect(parsePrefs({ level: 'unknown' }).level).toBe(PREF_DEFAULTS.level);
  });

  it('compares runs and formats times', () => {
    expect(isBetterRun({ time: 10, deaths: 3, jumps: 1 }, undefined)).toBe(true);
    expect(isBetterRun({ time: 10, deaths: 3, jumps: 1 }, { time: 11, deaths: 0, jumps: 0 })).toBe(true);
    expect(isBetterRun({ time: 10, deaths: 1, jumps: 1 }, { time: 10, deaths: 2, jumps: 0 })).toBe(true);
    expect(isBetterRun({ time: 12, deaths: 0, jumps: 1 }, { time: 11, deaths: 5, jumps: 0 })).toBe(false);
    expect(formatTime(83.44)).toBe('1:23.4');
    expect(formatTime(5)).toBe('0:05.0');
  });
});
