import { describe, expect, it } from 'vitest';
import { Spectrum } from '../../src/music/fft';
import {
  analyzeTrack,
  bpmFromBeats,
  chroma,
  danceabilityScore,
  estimateKey,
  estimateTempo,
  frameFeatures,
  moodOf,
  tierOf,
} from '../../src/music/analysis';
import { SR, groove, tones, whiteNoise } from './synth';

/** Max distance (s) from each true beat to the nearest detected beat, over the middle of the song. */
function beatError(found: number[], truth: number[]): number {
  const mid = truth.filter((t) => t > 2 && t < truth[truth.length - 1]! - 1);
  return Math.max(...mid.map((t) => Math.min(...found.map((f) => Math.abs(f - t)))));
}

describe('Spectrum (FFT)', () => {
  it('puts a pure tone in the right bin', () => {
    const fft = new Spectrum(1024);
    const hz = (40 * SR) / 1024; // exactly bin 40
    const x = Float32Array.from({ length: 1024 }, (_, i) => Math.sin((2 * Math.PI * hz * i) / SR));
    const m = fft.magnitudes(x, 0, new Float32Array(fft.bins));
    const peak = m.indexOf(Math.max(...m));
    expect(peak).toBe(40);
    expect(m[40]).toBeCloseTo(256, -1); // Hann window: N/4
  });
  it('rejects non power-of-two sizes and zero-pads past the end', () => {
    expect(() => new Spectrum(1000)).toThrow();
    const fft = new Spectrum(8);
    expect(Array.from(fft.magnitudes([1, 1], 4, new Float32Array(5)))).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('tempo and beats', () => {
  it.each([96, 120, 128, 150])('finds %i BPM and its beats', (bpm) => {
    const { samples, beats } = groove({ bpm, seconds: 30, hats: true, noise: 0.01 });
    const a = analyzeTrack(samples, SR);
    expect(Math.abs(a.bpm - bpm) / bpm).toBeLessThan(0.02);
    expect(beatError(a.beats, beats)).toBeLessThan(0.04);
  });

  it('finds the downbeat (bar start) from the accented kick', () => {
    const { samples, beats } = groove({ bpm: 120, seconds: 30, start: 0.75 });
    const a = analyzeTrack(samples, SR);
    // Downbeats in the synth are every 4th true beat starting at index 0.
    const firstDown = a.beats[a.downbeat]!;
    const k = beats.findIndex((t) => Math.abs(t - firstDown) < 0.05);
    expect(k).toBeGreaterThanOrEqual(0);
    expect(k % 4).toBe(0);
  });

  it('prefers the 60-180 BPM octave instead of half or double time', () => {
    const ff = frameFeatures(groove({ bpm: 124, seconds: 20, hats: true }).samples, SR);
    const t = estimateTempo(ff.onset, ff.fps);
    expect(t.bpm).toBeGreaterThan(110);
    expect(t.bpm).toBeLessThan(140);
    expect(t.clarity).toBeGreaterThan(0.3);
  });

  it('bpmFromBeats averages out jitter and falls back when there are too few beats', () => {
    const beats = Array.from({ length: 40 }, (_, i) => i * 0.5 + (i % 2 ? 0.01 : -0.01));
    expect(bpmFromBeats(beats, 0)).toBeCloseTo(120, 0);
    expect(bpmFromBeats([0, 1], 99)).toBe(99);
  });
});

describe('danceability, energy, sections, mood', () => {
  it('rates a steady groove far more danceable than noise', () => {
    const g = analyzeTrack(groove({ bpm: 122, seconds: 25, hats: true }).samples, SR);
    const n = analyzeTrack(whiteNoise(25), SR);
    expect(g.danceability).toBeGreaterThan(0.65);
    expect(n.danceability).toBeLessThan(0.4);
    expect(g.tempoConfidence).toBeGreaterThan(n.tempoConfidence);
  });

  it('does not rate sustained pads as danceable (no drums, just beating partials)', () => {
    const n = SR * 20;
    const pad = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const env = 0.6 + 0.4 * Math.sin(2 * Math.PI * 0.08 * t);
      for (const f of [261.6, 329.6, 392]) pad[i]! += env * (0.2 * Math.sin(2 * Math.PI * f * t) + 0.05 * Math.sin(4 * Math.PI * f * t));
    }
    const a = analyzeTrack(pad, SR);
    expect(a.danceability).toBeLessThan(0.15);
    expect(a.mood === 'Chill' || a.mood === 'Moody').toBe(true);
    const quietGroove = analyzeTrack(groove({ bpm: 120, seconds: 20, gain: () => 0.1 }).samples, SR);
    expect(quietGroove.danceability).toBeGreaterThan(0.6); // percussiveness is level-independent
  });

  it('tracks a quiet intro into a loud drop as two sections', () => {
    const { samples } = groove({ bpm: 120, seconds: 48, hats: true, gain: (t) => (t < 24 ? 0.12 : 1) });
    const a = analyzeTrack(samples, SR);
    const at = (t: number): number => a.energyCurve[Math.floor(t / a.energyHop)]!;
    expect(at(10)).toBeLessThan(0.35);
    expect(at(36)).toBeGreaterThan(0.7);
    expect(a.sections.length).toBeGreaterThanOrEqual(2);
    const drop = a.sections.find((s) => s.tier === 'high')!;
    expect(Math.abs(drop.start - 24)).toBeLessThan(2.1); // on a bar line near the change
    expect(a.sections[0]!.start).toBe(0);
    expect(a.sections.at(-1)!.end).toBeCloseTo(48, 1);
  });

  it('handles silence and very short input without NaN', () => {
    for (const x of [new Float32Array(SR * 5), new Float32Array(100)]) {
      const a = analyzeTrack(x, SR);
      expect(Number.isFinite(a.bpm)).toBe(true);
      expect(a.danceability).toBeGreaterThanOrEqual(0);
      expect(a.danceability).toBeLessThan(0.2);
      expect(a.sections.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('scores and labels', () => {
    expect(danceabilityScore({ bpm: 120, clarity: 0.6, beatStrength: 3, energy: 0.8 })).toBeGreaterThan(0.85);
    expect(danceabilityScore({ bpm: 120, clarity: 0, beatStrength: 1, energy: 1 })).toBeCloseTo(0.1);
    expect(danceabilityScore({ bpm: 120, clarity: 0.6, beatStrength: 3, energy: 0.8, percussiveness: 0.01 })).toBe(0);
    expect(moodOf(0.8, 0.7)).toBe('Upbeat');
    expect(moodOf(0.8, 0.2)).toBe('Intense');
    expect(moodOf(0.2, 0.7)).toBe('Chill');
    expect(moodOf(0.2, 0.2)).toBe('Moody');
    expect([tierOf(0.1), tierOf(0.5), tierOf(0.9)]).toEqual(['low', 'mid', 'high']);
  });
});

describe('key and mode', () => {
  const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
  it('C major centred on C', () => {
    const c = chroma(tones(4, [hz(60), hz(64), hz(67)], [3, 1, 1]), SR);
    expect(estimateKey(c)).toMatchObject({ key: 'C', mode: 'major' });
  });
  it('A minor centred on A', () => {
    const c = chroma(tones(4, [hz(57), hz(60), hz(64)], [3, 1, 1]), SR);
    expect(estimateKey(c)).toMatchObject({ key: 'A', mode: 'minor' });
  });
});
