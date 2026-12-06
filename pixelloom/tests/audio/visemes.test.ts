import { describe, expect, it } from 'vitest';
import {
  bandEnergies,
  estimateVisemes,
  maxVisemes,
  rmsLevel,
  VisemeSmoother,
  visemeOpenness,
  type Bands,
} from '../../src/audio/visemes';
import { VISEME_KEYS, ZERO_VISEMES, type Visemes } from '../../src/tracking/types';

const OPTS = { gain: 1, gate: 0.01 };
const top = (v: Visemes): keyof Visemes => VISEME_KEYS.reduce((a, b) => (v[b] > v[a] ? b : a));
const sum = (v: Visemes): number => VISEME_KEYS.reduce((s, k) => s + v[k], 0);
const bands = (low: number, mid: number, high: number, sib = 0): Bands => ({ low, mid, high, sib });

describe('rmsLevel', () => {
  it('is 0 for silence and empty input', () => {
    expect(rmsLevel(new Float32Array(128))).toBe(0);
    expect(rmsLevel([])).toBe(0);
  });
  it('matches the analytic RMS of a sine (1/sqrt 2)', () => {
    const s = Float32Array.from({ length: 4800 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / 48000));
    expect(rmsLevel(s)).toBeCloseTo(Math.SQRT1_2, 2);
  });
});

describe('bandEnergies', () => {
  it('puts a single tone in the right band', () => {
    const fft = 1024;
    const sr = 48000;
    const db = new Float32Array(fft / 2).fill(-120);
    db[Math.round(1000 / (sr / fft))] = 0; // 1 kHz -> mid band
    const b = bandEnergies(db, sr, fft);
    expect(b.mid).toBeGreaterThan(b.low * 100);
    expect(b.mid).toBeGreaterThan(b.high * 100);
  });
  it('treats -Infinity bins (digital silence) as zero', () => {
    const b = bandEnergies(new Float32Array(512).fill(-Infinity), 48000, 1024);
    expect(b).toEqual({ low: 0, mid: 0, high: 0, sib: 0 });
  });
});

describe('estimateVisemes', () => {
  it('stays closed below the noise gate', () => {
    expect(estimateVisemes(bands(1, 1, 1), 0.005, OPTS)).toEqual(ZERO_VISEMES);
  });
  it('stays closed with no spectral energy', () => {
    expect(estimateVisemes(bands(0, 0, 0), 0.2, OPTS)).toEqual(ZERO_VISEMES);
  });
  it('mid-band energy reads as "aa"', () => {
    expect(top(estimateVisemes(bands(0.1, 1, 0.1), 0.15, OPTS))).toBe('aa');
  });
  it('low-band energy reads as a rounded vowel (ou)', () => {
    expect(top(estimateVisemes(bands(1, 0.1, 0.02), 0.15, OPTS))).toBe('ou');
  });
  it('low + high with little mid reads as "ee"', () => {
    expect(top(estimateVisemes(bands(1, 0.1, 1), 0.15, OPTS))).toBe('ee');
  });
  it('mid + high reads as "ih"', () => {
    expect(top(estimateVisemes(bands(0.1, 1, 1), 0.15, OPTS))).toBe('ih');
  });
  it('louder speech opens the mouth more, capped at 1', () => {
    const quiet = sum(estimateVisemes(bands(0.2, 1, 0.2), 0.04, OPTS));
    const loud = sum(estimateVisemes(bands(0.2, 1, 0.2), 0.12, OPTS));
    const huge = sum(estimateVisemes(bands(0.2, 1, 0.2), 5, OPTS));
    expect(loud).toBeGreaterThan(quiet);
    expect(huge).toBeLessThanOrEqual(1 + 1e-9);
  });
  it('sibilants keep the mouth mostly closed', () => {
    const vowel = sum(estimateVisemes(bands(0.3, 1, 0.3, 0), 0.15, OPTS));
    const hiss = sum(estimateVisemes(bands(0.03, 0.05, 0.1, 2), 0.15, OPTS));
    expect(hiss).toBeLessThan(vowel * 0.5);
  });
  it('gain raises sensitivity', () => {
    const lo = sum(estimateVisemes(bands(0.2, 1, 0.2), 0.05, { gain: 1, gate: 0.01 }));
    const hi = sum(estimateVisemes(bands(0.2, 1, 0.2), 0.05, { gain: 3, gate: 0.01 }));
    expect(hi).toBeGreaterThan(lo);
  });
});

describe('VisemeSmoother', () => {
  it('opens faster than it closes', () => {
    const s = new VisemeSmoother(28, 14);
    const opened = s.update({ ...ZERO_VISEMES, aa: 1 }, 1 / 60).aa;
    const s2 = new VisemeSmoother(28, 14);
    for (let i = 0; i < 200; i++) s2.update({ ...ZERO_VISEMES, aa: 1 }, 1 / 60);
    const closedBy = 1 - s2.update(ZERO_VISEMES, 1 / 60).aa;
    expect(opened).toBeGreaterThan(closedBy);
  });
  it('converges and resets', () => {
    const s = new VisemeSmoother();
    for (let i = 0; i < 120; i++) s.update({ ...ZERO_VISEMES, oh: 0.5 }, 1 / 60);
    expect(s.value.oh).toBeCloseTo(0.5, 3);
    s.reset();
    expect(s.value).toEqual(ZERO_VISEMES);
  });
  it('ignores negative dt', () => {
    const s = new VisemeSmoother();
    expect(s.update({ ...ZERO_VISEMES, aa: 1 }, -1).aa).toBe(0);
  });
});

describe('helpers', () => {
  it('maxVisemes is element-wise', () => {
    expect(maxVisemes({ ...ZERO_VISEMES, aa: 0.2, ou: 0.9 }, { ...ZERO_VISEMES, aa: 0.5 })).toEqual({ ...ZERO_VISEMES, aa: 0.5, ou: 0.9 });
  });
  it('visemeOpenness is 0 for rest and clamps at 1', () => {
    expect(visemeOpenness(ZERO_VISEMES)).toBe(0);
    expect(visemeOpenness({ aa: 1, ih: 1, ou: 1, ee: 1, oh: 1 })).toBe(1);
  });
});
