import { describe, expect, it } from 'vitest';
import { aggregate, clipWindows, dbfs, EMBED_SAMPLE_RATE } from '../../src/vibes/features';
import { deserialize, predict, predictSong, serialize, train, validate, type Sample } from '../../src/vibes/classifier';
import { trainAll, type TrainSong } from '../../src/vibes/training';
import { activeVibe, probAt } from '../../src/vibes/timeline';
import { VibeLibrary, PRESETS, sanitizeReaction } from '../../src/vibes/library';
import { stepFor } from '../../src/dance/choreographer';
import { STYLE_POOLS, ACCENTS } from '../../src/dance/moves';
import { rng } from '../music/synth';

const SR = EMBED_SAMPLE_RATE;
const D = 3072;

/**
 * Synthetic "songs": clips cluster around a per-song centre; vibe songs share a direction.
 * Default regime is hard: the signal lives in 40 of 3072 dims and per-song variation is as
 * large as the signal itself.
 */
function songs(count: number, vibe: boolean, seed: number, clipsPer = 8, sigDims = 40, shift = 0.9, songNoise = 1.5): TrainSong[] {
  const r = rng(seed);
  const dir = Float32Array.from({ length: D }, (_, j) => (j < sigDims ? shift / 0.9 : 0));
  return Array.from({ length: count }, (_, s) => {
    const centre = Float32Array.from({ length: D }, () => r() * songNoise);
    return {
      trackId: `${vibe ? 'yes' : 'no'}-${seed}-${s}`,
      clips: Array.from({ length: clipsPer }, () =>
        Float32Array.from({ length: D }, (_, j) => centre[j]! + r() * 0.8 + (vibe ? 0.9 : -0.9) * dir[j]!),
      ),
    };
  });
}
const toSamples = (list: TrainSong[], y: 0 | 1): Sample[] => list.flatMap((s) => s.clips.map((x) => ({ x, y, group: s.trackId })));

describe('clip windows (MJ-Cat-Core: 10 s, 50% overlap, skip silence)', () => {
  it('cuts 10 s windows every 5 s and keeps the tail', () => {
    const x = Float32Array.from({ length: SR * 23 }, (_, i) => 0.3 * Math.sin(i / 10));
    const w = clipWindows(x);
    expect(w.map((c) => [c.start, c.end])).toEqual([[0, 10], [5, 15], [10, 20], [15, 23]]);
  });
  it('skips silent windows and ignores sub-second tails', () => {
    const x = new Float32Array(SR * 30);
    for (let i = SR * 20; i < SR * 30; i++) x[i] = 0.2 * Math.sin(i / 7);
    const starts = clipWindows(x).map((c) => c.start);
    expect(starts).not.toContain(0);
    expect(starts).toContain(20);
    expect(clipWindows(new Float32Array(SR / 2))).toEqual([]);
    expect(dbfs(new Float32Array(100))).toBeLessThan(-200);
  });
  it('aggregates frames as mean, std and max', () => {
    expect(Array.from(aggregate([[1, 4], [3, 0]]))).toEqual([2, 2, 1, 2, 3, 4]);
    expect(aggregate([])).toHaveLength(0);
  });
});

describe('classifier', () => {
  const yes = songs(6, true, 11);
  const no = songs(6, false, 12);

  it('learns a vibe from a few songs and generalises to unseen songs', () => {
    const t0 = performance.now();
    const m = train([...toSamples(yes, 1), ...toSamples(no, 0)]);
    const ms = performance.now() - t0;
    const fresh = [...songs(4, true, 21), ...songs(4, false, 22)];
    const correct = fresh.filter((s) => (predictSong(m, s.clips) >= 0.5) === s.trackId.startsWith('yes')).length;
    expect(correct).toBe(fresh.length);
    expect(ms).toBeLessThan(5000);
  });

  it('balances classes and songs (2 short yes songs vs 8 long no songs)', () => {
    const m = train([...toSamples(songs(2, true, 31, 3, 300, 0.5, 1), 1), ...toSamples(songs(8, false, 32, 14, 300, 0.5, 1), 0)]);
    for (const [i, s] of [...songs(3, true, 33, 8, 300, 0.5, 1), ...songs(3, false, 34, 8, 300, 0.5, 1)].entries()) {
      expect(predictSong(m, s.clips) >= 0.5).toBe(i < 3);
    }
  });

  it('validates by leaving one whole song out', () => {
    const v = validate([...toSamples(yes, 1), ...toSamples(no, 0)]);
    expect(v.songs).toBe(12);
    expect(v.accuracy).toBeGreaterThanOrEqual(0.9);
    expect(validate([...toSamples(yes.slice(0, 1), 1), ...toSamples(no, 0)]).accuracy).toBeNull();
  });

  it('round-trips through serialize and ignores constant features', () => {
    const m = train([...toSamples(yes, 1), ...toSamples(no, 0)]);
    const m2 = deserialize(JSON.parse(JSON.stringify(serialize(m))));
    const x = yes[0]!.clips[0]!;
    expect(predict(m2, x)).toBeCloseTo(predict(m, x), 5);
    const flat = train([{ x: new Float32Array([1, 2]), y: 1, group: 'a' }, { x: new Float32Array([1, 3]), y: 0, group: 'b' }]);
    expect(flat.w[0]).toBe(0); // no weight on a constant feature
    expect(train([]).w).toHaveLength(0);
  });
});

describe('trainAll', () => {
  const all = [...songs(3, true, 41, 8, 300, 0.5, 1), ...songs(3, false, 42, 8, 300, 0.5, 1)];
  const yesIds = all.slice(0, 3).map((s) => s.trackId);
  const noIds = all.slice(3).map((s) => s.trackId);

  it('uses other vibes\u2019 songs as negatives when no "no" songs are marked', () => {
    const [a, b] = trainAll(all, [
      { vibeId: 'hype', labels: Object.fromEntries(yesIds.map((t) => [t, 1])) },
      { vibeId: 'chill', labels: Object.fromEntries(noIds.map((t) => [t, 1])) },
    ]);
    expect(a).toMatchObject({ yes: 3, no: 3 });
    expect(a!.model).not.toBeNull();
    expect(b).toMatchObject({ yes: 3, no: 3 });
    expect(a!.accuracy).toBeGreaterThanOrEqual(0.8);
  });

  it('needs 2 yes and 2 no songs (1 song alone measured at chance), skipping songs without embeddings', () => {
    const [r] = trainAll(all, [{ vibeId: 'x', labels: { [yesIds[0]!]: 1, [noIds[0]!]: 0, [noIds[1]!]: 0, missing: 0 } }]);
    expect(r).toMatchObject({ yes: 1, no: 2, model: null, accuracy: null });
    const [ok] = trainAll(all, [{ vibeId: 'x', labels: { [yesIds[0]!]: 1, [yesIds[1]!]: 1, [noIds[0]!]: 0, [noIds[1]!]: 0 } }]);
    expect(ok!.model).not.toBeNull();
  });
});

describe('vibe timeline', () => {
  const times = { starts: [0, 5, 10], ends: [10, 15, 20] };
  it('interpolates between clip centres', () => {
    expect(probAt(times, [0, 1, 0], 7.5)).toBeCloseTo(0.5);
    expect(probAt(times, [0.2, 0.4, 0.9], 1)).toBe(0.2);
    expect(probAt(times, [0.2, 0.4, 0.9], 99)).toBe(0.9);
    expect(probAt(times, [], 3)).toBe(0);
  });
  it('enters at 0.6, holds until below 0.4, and switches only for a clearly stronger vibe', () => {
    const m = (o: Record<string, number>) => new Map(Object.entries(o));
    expect(activeVibe(m({ a: 0.55 }), null)).toBeNull();
    expect(activeVibe(m({ a: 0.65 }), null)).toBe('a');
    expect(activeVibe(m({ a: 0.45 }), 'a')).toBe('a');
    expect(activeVibe(m({ a: 0.35 }), 'a')).toBeNull();
    expect(activeVibe(m({ a: 0.6, b: 0.7 }), 'a')).toBe('a');
    expect(activeVibe(m({ a: 0.5, b: 0.8 }), 'a')).toBe('b');
  });
});

describe('VibeLibrary', () => {
  const mem = (): Storage => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as unknown as Storage;
  };
  it('adds vibes, labels songs, persists, and forgets deleted songs', () => {
    const s = mem();
    const lib = new VibeLibrary(s, 'k');
    const v = lib.add(PRESETS[0]!.name, PRESETS[0]!.reaction)!;
    lib.label(v.id, 't1', 1);
    lib.label(v.id, 't2', 0);
    lib.label(v.id, 't2', null);
    const again = new VibeLibrary(s, 'k');
    expect(again.list()).toHaveLength(1);
    expect(again.labelsFor(v.id)).toEqual({ t1: 1 });
    again.forgetTrack('t1');
    expect(new VibeLibrary(s, 'k').labelsFor(v.id)).toEqual({});
    again.update(v.id, { name: '  ', reaction: { intensity: 9 } });
    expect(again.get(v.id)!.name).toBe('My jam');
    expect(again.get(v.id)!.reaction.intensity).toBe(1.5);
  });
  it('caps the number of vibes and sanitises tampered storage', () => {
    const lib = new VibeLibrary(mem(), 'k');
    for (let i = 0; i < 10; i++) lib.add(`v${i}`);
    expect(lib.list()).toHaveLength(8);
    const s = mem();
    s.setItem('k', JSON.stringify({ vibes: [{ id: 'a', name: 'x'.repeat(99), reaction: { style: 'evil', gesture: 'x', line: 5 } }], labels: { a: { t: 7, u: 1 } } }));
    const t = new VibeLibrary(s, 'k');
    expect(t.get('a')!.name).toHaveLength(32);
    expect(t.get('a')!.reaction).toEqual(sanitizeReaction({}));
    expect(t.labelsFor('a')).toEqual({ u: 1 });
  });
});

describe('dance styles', () => {
  it('a vibe style replaces the energy pools', () => {
    for (const style of ['hype', 'groove', 'chill', 'disco'] as const) {
      const allowed = new Set([...STYLE_POOLS[style], ...ACCENTS.high, ...ACCENTS.mid, ...ACCENTS.low]);
      for (let i = 0; i < 96; i++) expect(allowed.has(stepFor(i, 0, 'mid', 5, style).move)).toBe(true);
    }
    // chill holds moves for 4 beats (low-tier phrasing) even in a loud section
    const chill = Array.from({ length: 8 }, (_, i) => stepFor(i, 0, 'high', 5, 'chill').move);
    expect(new Set(chill.slice(0, 4)).size).toBe(1);
  });
});
