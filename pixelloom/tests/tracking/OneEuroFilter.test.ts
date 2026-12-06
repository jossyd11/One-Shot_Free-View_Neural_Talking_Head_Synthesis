import { describe, expect, it } from 'vitest';
import { OneEuroFilter } from '../../src/tracking/OneEuroFilter';

describe('OneEuroFilter', () => {
  it('passes the first sample through unchanged', () => {
    const f = new OneEuroFilter();
    expect(f.filter(0.42, 0)).toBe(0.42);
  });

  it('converges to a constant signal', () => {
    const f = new OneEuroFilter(1, 0);
    f.filter(0, 0);
    let y = 0;
    for (let i = 1; i <= 120; i++) y = f.filter(1, i / 60);
    expect(y).toBeCloseTo(1, 3);
  });

  it('moves part-way towards a step (low-pass behaviour)', () => {
    const f = new OneEuroFilter(1, 0);
    f.filter(0, 0);
    const y = f.filter(1, 1 / 60);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(0.5);
  });

  it('reduces jitter on a noisy stationary signal', () => {
    const f = new OneEuroFilter(1, 0.01);
    const raw: number[] = [];
    const out: number[] = [];
    let seed = 7;
    const rand = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    for (let i = 0; i < 300; i++) {
      const x = 0.5 + rand() * 0.2;
      raw.push(x);
      out.push(f.filter(x, i / 60));
    }
    const variance = (a: number[]): number => {
      const tail = a.slice(60);
      const m = tail.reduce((s, v) => s + v, 0) / tail.length;
      return tail.reduce((s, v) => s + (v - m) ** 2, 0) / tail.length;
    };
    expect(variance(out)).toBeLessThan(variance(raw) * 0.25);
  });

  it('a higher beta lags less during fast motion', () => {
    const slow = new OneEuroFilter(1, 0);
    const fast = new OneEuroFilter(1, 5);
    let ys = 0;
    let yf = 0;
    for (let i = 0; i <= 30; i++) {
      const t = i / 60;
      ys = slow.filter(t * 10, t);
      yf = fast.filter(t * 10, t);
    }
    const target = 5; // ramp value at t = 0.5 s
    expect(Math.abs(target - yf)).toBeLessThan(Math.abs(target - ys));
  });

  it('guards against zero or negative dt', () => {
    const f = new OneEuroFilter();
    f.filter(0, 1);
    const y = f.filter(1, 1); // same timestamp
    expect(Number.isFinite(y)).toBe(true);
  });

  it('reset forgets history', () => {
    const f = new OneEuroFilter();
    f.filter(10, 0);
    f.filter(10, 0.1);
    f.reset();
    expect(f.filter(-3, 0.2)).toBe(-3);
  });
});
