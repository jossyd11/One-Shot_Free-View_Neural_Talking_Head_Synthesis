import type { Section, TrackAnalysis } from './analysis';

export interface BeatInfo {
  /** Beat number (can be negative before the first detected beat). */
  index: number;
  /** 0 at the beat, approaching 1 just before the next one. */
  phase: number;
  /** Seconds per beat at this point in the song. */
  period: number;
  /** 0..3, 0 = downbeat (bar start). */
  beatInBar: number;
  bar: number;
  /** Relative song energy at this time, 0..1. */
  energy: number;
  section: Section | null;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Where in the music we are: beat, bar, phase and energy at time `t` (seconds). */
export function beatAt(a: TrackAnalysis, t: number): BeatInfo {
  const beats = a.beats;
  const fallback = 60 / (a.bpm > 0 ? a.bpm : 120);
  let index: number;
  let phase: number;
  let period: number;

  if (beats.length < 2) {
    period = fallback;
    const x = t / period;
    index = Math.floor(x);
    phase = x - index;
  } else if (t < beats[0]!) {
    period = beats[1]! - beats[0]!;
    const x = (t - beats[0]!) / period;
    index = Math.floor(x);
    phase = x - index;
  } else if (t >= beats[beats.length - 1]!) {
    const n = beats.length;
    period = beats[n - 1]! - beats[n - 2]!;
    const x = (t - beats[n - 1]!) / period;
    index = n - 1 + Math.floor(x);
    phase = x - Math.floor(x);
  } else {
    // Binary search: last beat <= t.
    let lo = 0;
    let hi = beats.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (beats[mid]! <= t) lo = mid;
      else hi = mid;
    }
    index = lo;
    period = beats[lo + 1]! - beats[lo]!;
    phase = (t - beats[lo]!) / period;
  }

  const rel = index - a.downbeat;
  const curve = a.energyCurve;
  const energy = curve.length ? curve[Math.min(curve.length - 1, Math.max(0, Math.floor(t / a.energyHop)))]! : 0.5;
  const section = a.sections.find((s) => t >= s.start && t < s.end) ?? a.sections[a.sections.length - 1] ?? null;
  return {
    index,
    phase: Math.min(1, Math.max(0, phase)),
    period: period > 0 ? period : fallback,
    beatInBar: mod(rel, 4),
    bar: Math.floor(rel / 4),
    energy,
    section,
  };
}

/** Section (and thus dance tier) for a given beat index. */
export function sectionForBeat(a: TrackAnalysis, index: number): Section | null {
  const t = a.beats.length ? a.beats[Math.max(0, Math.min(a.beats.length - 1, index))]! : index * (60 / (a.bpm || 120));
  return a.sections.find((s) => t >= s.start && t < s.end) ?? a.sections[a.sections.length - 1] ?? null;
}
