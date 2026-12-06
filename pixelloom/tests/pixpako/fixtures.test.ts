import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MoveName } from '../../src/pixpako/input/motion';
import { countStarts, PoseRecorder, replay, decodeFrame, type PoseRecording } from '../../src/pixpako/input/recording';
import { SetupCheck } from '../../src/pixpako/input/setupCheck';
import { simulate, type SimOptions } from './poseSim';

/** Checks every labelled window of a recording against what the classifier reports. */
function verify(rec: PoseRecording, sensitivity = 1): string[] {
  const readings = replay(rec, sensitivity);
  const problems: string[] = [];
  const ready = readings.filter((x) => x.r.status === 'ready');
  if (!ready.length) return ['never calibrated'];
  for (const l of rec.labels) {
    if (l.expect) {
      const n = countStarts(readings, l.expect, l.from, l.to);
      if (n < (l.times ?? 1)) problems.push(`${l.id}: ${l.expect} seen ${n}x, wanted ${l.times ?? 1}`);
    }
    for (const f of l.forbid ?? []) {
      const n = countStarts(readings, f as MoveName, l.from, l.to);
      if (n) problems.push(`${l.id}: false ${f} x${n}`);
    }
  }
  return problems;
}

const LANDSCAPE = { width: 640, height: 480 };
const PORTRAIT = { width: 480, height: 640 };
const WIDE = { width: 1280, height: 720 };

const cases: [string, SimOptions][] = [
  ['webcam 30 fps', { fps: 30, ...LANDSCAPE, torso: 0.22, noisePx: 1.5 }],
  ['webcam 15 fps (slow laptop)', { fps: 15, ...LANDSCAPE, torso: 0.22, noisePx: 1.5 }],
  ['60 fps', { fps: 60, ...LANDSCAPE, torso: 0.22, noisePx: 1.5 }],
  ['phone portrait 30 fps', { fps: 30, ...PORTRAIT, torso: 0.2, noisePx: 2 }],
  ['phone portrait 24 fps, far away', { fps: 24, ...PORTRAIT, torso: 0.13, noisePx: 2 }],
  ['16:9 close up', { fps: 30, ...WIDE, torso: 0.3, noisePx: 2 }],
  ['noisy (dim room)', { fps: 30, ...LANDSCAPE, torso: 0.2, noisePx: 4, seed: 3 }],
];

describe('camera moves on simulated sessions', () => {
  it.each(cases)('%s', (_name, o) => {
    expect(verify(simulate(o))).toEqual([]);
  });

  it('a portrait phone and a landscape webcam give the same sideways reading', () => {
    // MediaPipe normalises x by width and y by height; without aspect correction a portrait
    // camera would read the same step as 1.8x larger.
    const offsets = [PORTRAIT, LANDSCAPE].map((size) => {
      const rec = simulate({ fps: 30, ...size, torso: 0.2, noisePx: 0 });
      const readings = replay(rec);
      const right = rec.labels.find((l) => l.id === 'right')!;
      return Math.max(...readings.filter((x) => x.t > right.from && x.t < right.to).map((x) => x.r.offset));
    });
    expect(offsets[0]! / offsets[1]!).toBeGreaterThan(0.9);
    expect(offsets[0]! / offsets[1]!).toBeLessThan(1.1);
  });

  it('the dip before a jump is not read as a squat (no accidental power jumps)', () => {
    const rec = simulate({ fps: 30, ...LANDSCAPE, torso: 0.22, noisePx: 1 });
    const jump = rec.labels.find((l) => l.id === 'jump')!;
    expect(countStarts(replay(rec), 'Squat', jump.from, jump.to)).toBe(0);
  });

  it('take-off is detected within 40 ms of leaving the ground', () => {
    for (const fps of [30, 60]) {
      const rec = simulate({ fps, ...LANDSCAPE, torso: 0.22, noisePx: 0 });
      const jump = rec.labels.find((l) => l.id === 'jump')!;
      const first = replay(rec).find((x) => x.t > jump.from && x.r.moves.includes('Jump'))!;
      // The script's first jump: dip from +0.3 s, push 0.25-0.33 s later, feet leave at +0.63 s.
      const takeoff = jump.from + 0.63;
      expect(first.t).toBeGreaterThan(jump.from + 0.5);
      expect(first.t - takeoff).toBeLessThanOrEqual(0.04);
    }
  });

  it('lower sensitivity ignores small moves, higher catches them', () => {
    // A small lean of 0.3 torso lengths; walking starts at 0.35 / sensitivity.
    const lean = simulate({ fps: 30, ...LANDSCAPE, torso: 0.22, noisePx: 1 }, [
      { id: 'warmup', seconds: 1.5, expect: null, body: () => ({ x: 0, y: 0, bend: 0, arms: 'down', knee: false }) },
      { id: 'lean', seconds: 2, expect: 'Right', body: (t) => ({ x: 0.3 * Math.sin((t / 2) * Math.PI), y: 0, bend: 0, arms: 'down', knee: false }) },
    ]);
    const l = lean.labels.find((x) => x.id === 'lean')!;
    expect(countStarts(replay(lean, 1), 'Right', l.from, l.to)).toBe(0);
    expect(countStarts(replay(lean, 1.4), 'Right', l.from, l.to)).toBe(1);
    expect(countStarts(replay(lean, 0.6), 'Right', l.from, l.to)).toBe(0);
  });

  it('holding a knee up kicks once, not repeatedly', () => {
    const rec = simulate({ fps: 30, ...LANDSCAPE, torso: 0.22, noisePx: 1 }, [
      { id: 'warmup', seconds: 1.5, expect: null, body: () => ({ x: 0, y: 0, bend: 0, arms: 'down', knee: false }) },
      { id: 'hold', seconds: 3, expect: 'Kick', body: () => ({ x: 0, y: 0, bend: 0, arms: 'down', knee: true }) },
    ]);
    const h = rec.labels.find((x) => x.id === 'hold')!;
    expect(countStarts(replay(rec), 'Kick', h.from, h.to)).toBe(1);
  });
});

describe('recorded sessions (tests/pixpako/fixtures)', () => {
  const dir = join(__dirname, 'fixtures');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

  it('has at least one recording from the real pose model', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s', (file) => {
    const rec = JSON.parse(readFileSync(join(dir, file), 'utf8')) as PoseRecording;
    expect(rec.version).toBe(1);
    expect(verify(rec)).toEqual([]);
  });
});

describe('setup check and recorder', () => {
  it('walks through the steps, scores them and labels a recording that replays cleanly', () => {
    const sim = simulate({ fps: 30, ...LANDSCAPE, torso: 0.22, noisePx: 1 });
    const readings = replay(sim);
    const check = new SetupCheck('stand');
    const recorder = new PoseRecorder();
    let state = check.update(null, 0);
    // Feed the simulated session as if live (it loops if the check needs longer).
    for (let k = 0; !state.done && k < readings.length * 3; k++) {
      const i = k % readings.length;
      const t = k / 30;
      recorder.add(sim.frames[i]!.p ? decodeFrame(sim.frames[i]!.p!) : null, t);
      state = check.update(readings[i]!.r, t);
    }
    expect(state.done).toBe(true);
    expect(state.results).toHaveLength(check.steps.length);
    const rec = recorder.finish({ profile: 'stand', mirror: true, aspect: 4 / 3 }, check.windows);
    expect(rec.labels.map((l) => l.id)).toEqual(check.steps.map((s) => s.id));
    expect(rec.frames.length).toBeGreaterThan(100);
    expect(rec.frames[0]!.p).toHaveLength(99);
  });
});
