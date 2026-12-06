import { Spectrum } from './fft';

/**
 * Offline song analysis: everything Dance Studio needs, computed once per uploaded file.
 *
 * The approach follows the classic MIR pipeline that librosa (and the FineDance / robot repos)
 * use, implemented from scratch so it runs in a browser worker:
 *   STFT -> spectral-flux onset envelope -> tempo by autocorrelation with a 120 BPM prior ->
 *   dynamic-programming beat tracking (Ellis 2007) -> downbeats from low-frequency accents ->
 *   energy curve -> sections -> key/mode (Krumhansl profiles) -> danceability & mood scores.
 */

// v2: percussiveness gate (ambient pads were rated danceable). Older analyses are redone.
export const ANALYSIS_VERSION = 2;
export const ANALYSIS_SAMPLE_RATE = 22050;
const FRAME = 1024;
const HOP = 512;
const ENERGY_HOP = 0.25; // seconds per energy-curve sample

export type Tier = 'low' | 'mid' | 'high';
export type Mood = 'Upbeat' | 'Intense' | 'Chill' | 'Moody';

export interface Section {
  start: number;
  end: number;
  /** Mean relative energy 0..1. */
  energy: number;
  tier: Tier;
}

export interface TrackAnalysis {
  version: number;
  duration: number;
  bpm: number;
  /** 0..1: how clearly the music has a steady pulse. */
  tempoConfidence: number;
  /** Beat times in seconds. */
  beats: number[];
  /** Index into `beats` of the first downbeat (bar start), 0..3. */
  downbeat: number;
  /** Relative (within-song) energy, one value per ENERGY_HOP seconds, 0..1. */
  energyCurve: number[];
  energyHop: number;
  sections: Section[];
  /** Absolute energy of the whole song, 0..1 (loudness + rhythmic density). */
  energy: number;
  danceability: number;
  valence: number;
  key: string;
  mode: 'major' | 'minor';
  mood: Mood;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);
const mean = (a: ArrayLike<number>, from = 0, to = a.length): number => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i]!;
  return to > from ? s / (to - from) : 0;
};
const percentile = (values: number[], p: number): number => {
  if (!values.length) return 0;
  const s = [...values].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))]!;
};

// ------------------------------------------------------------------ frame features

export interface FrameFeatures {
  fps: number;
  /** Time of frame i: i / fps + offset. */
  offset: number;
  onset: Float32Array;
  rms: Float32Array;
  /** Low-frequency (< 120 Hz) flux, used for downbeats (kick drums). */
  lowOnset: Float32Array;
  centroid: number;
  /**
   * Raw spectral flux per frame relative to the spectrum's level (scale-invariant but NOT
   * normalised away): high for drums and plucks, near zero for sustained pads and drones.
   */
  percussiveness: number;
}

export function frameFeatures(samples: Float32Array, sr: number): FrameFeatures {
  const spec = new Spectrum(FRAME);
  const n = Math.max(0, Math.floor((samples.length - FRAME) / HOP) + 1);
  const mag = new Float32Array(spec.bins);
  let prev = new Float32Array(spec.bins);
  let cur = new Float32Array(spec.bins);
  const flux = new Float32Array(n);
  const low = new Float32Array(n);
  const rms = new Float32Array(n);
  const hzPerBin = sr / FRAME;
  const maxBin = Math.min(spec.bins - 1, Math.floor(8000 / hzPerBin));
  const lowBin = Math.max(1, Math.floor(120 / hzPerBin));
  let centroidNum = 0;
  let centroidDen = 0;
  let prevLow = 0;
  let fluxSum = 0;
  let levelSum = 0;

  for (let i = 0; i < n; i++) {
    const off = i * HOP;
    let e = 0;
    for (let j = 0; j < FRAME; j++) e += samples[off + j]! * samples[off + j]!;
    rms[i] = Math.sqrt(e / FRAME);
    spec.magnitudes(samples, off, mag);
    let f = 0;
    let lowE = 0;
    for (let k = 1; k <= maxBin; k++) {
      cur[k] = Math.log1p(100 * mag[k]!);
      const d = cur[k]! - prev[k]!;
      if (d > 0) f += d;
      if (k <= lowBin) lowE += mag[k]! * mag[k]!;
      const p = mag[k]! * mag[k]!;
      centroidNum += k * hzPerBin * p;
      centroidDen += p;
    }
    flux[i] = i === 0 ? 0 : f;
    if (i > 0) {
      fluxSum += f;
      let lv = 0;
      for (let k = 1; k <= maxBin; k++) lv += cur[k]!;
      levelSum += lv;
    }
    // Raw (not log) low-band energy rise: kicks are loud there, noise bursts are not.
    low[i] = i === 0 ? 0 : Math.max(0, Math.sqrt(lowE) - prevLow);
    prevLow = Math.sqrt(lowE);
    [prev, cur] = [cur, prev];
  }

  const fps = sr / HOP;
  const broad = normalizeOnset(flux, fps);
  const lowOnset = normalizeOnset(low, fps);
  // Kicks barely register in log-flux; give the low band its own weight (as a mel-scaled onset
  // detector effectively does), then renormalise.
  const onset = new Float32Array(n);
  let ss = 0;
  for (let i = 0; i < n; i++) {
    onset[i] = broad[i]! + 0.7 * lowOnset[i]!;
    ss += onset[i]! * onset[i]!;
  }
  const std = Math.sqrt(ss / Math.max(1, n));
  if (std > 1e-9) for (let i = 0; i < n; i++) onset[i] = onset[i]! / std;
  return {
    fps,
    offset: FRAME / 2 / sr,
    onset,
    lowOnset,
    rms,
    centroid: centroidDen > 0 ? centroidNum / centroidDen : 0,
    percussiveness: levelSum > 1e-9 ? fluxSum / levelSum : 0,
  };
}

/** Removes the local average (adaptive threshold), rectifies, and scales to unit std. */
function normalizeOnset(flux: Float32Array, fps: number): Float32Array {
  const n = flux.length;
  const out = new Float32Array(n);
  const w = Math.max(1, Math.round(fps * 0.2));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + flux[i]!;
  for (let i = 0; i < n; i++) {
    // Centred moving average over [i-w, i+w].
    const a = Math.max(0, i - w);
    const b = Math.min(n, i + w + 1);
    out[i] = Math.max(0, flux[i]! - (prefix[b]! - prefix[a]!) / (b - a));
  }
  let ss = 0;
  for (let i = 0; i < n; i++) ss += out[i]! * out[i]!;
  const std = Math.sqrt(ss / Math.max(1, n));
  if (std > 1e-9) for (let i = 0; i < n; i++) out[i] = out[i]! / std;
  return out;
}

// ------------------------------------------------------------------ tempo

export interface TempoEstimate {
  bpm: number;
  /** Normalised autocorrelation at the beat period (0..1). */
  clarity: number;
}

export function estimateTempo(onset: Float32Array, fps: number, minBpm = 60, maxBpm = 200): TempoEstimate {
  const n = onset.length;
  // Gaussian smoothing (sigma 1.5 frames) so spikes still line up when the beat period isn't a
  // whole number of frames (e.g. 120 BPM = 21.5 frames); otherwise 2-beat lags win.
  const g = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((d) => Math.exp(-(d * d) / (2 * 1.5 * 1.5)));
  const gs = g.reduce((a, b) => a + b, 0);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let d = -4; d <= 4; d++) v += (onset[i + d] ?? 0) * g[d + 4]!;
    x[i] = v / gs;
  }
  const m = mean(x);
  for (let i = 0; i < n; i++) x[i] = x[i]! - m;
  const ac = (lag: number): number => {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += x[i]! * x[i + lag]!;
    return s / (n - lag);
  };
  const r0 = ac(0);
  if (n < 8 || r0 <= 1e-12) return { bpm: 120, clarity: 0 };

  const minLag = Math.max(2, Math.floor((60 * fps) / maxBpm));
  const maxLag = Math.min(n - 2, Math.ceil((60 * fps) / minBpm));
  const r: number[] = [];
  for (let lag = 0; lag <= maxLag + 1; lag++) r[lag] = lag < minLag - 1 ? 0 : ac(lag) / r0;

  // r at fractional lags (linear interpolation), for multiples of the candidate period.
  const rAt = (l: number): number => {
    if (l > n - 2) return 0;
    const i = Math.floor(l);
    const f = l - i;
    const a = i <= maxLag + 1 ? r[i]! : ac(i) / r0;
    const b = i + 1 <= maxLag + 1 ? r[i + 1]! : ac(i + 1) / r0;
    return a * (1 - f) + b * f;
  };
  let best = -1;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fps) / lag;
    // Log-normal prior around 120 BPM (one octave std), as in librosa's tempo estimator.
    const prior = Math.exp(-0.5 * Math.log2(bpm / 120) ** 2);
    // Comb: a true beat period also repeats at 2x and 3x. Without this, kick-to-kick
    // (2 beats) often beats the real period on fast songs.
    const comb = Math.max(0, r[lag]!) + 0.5 * Math.max(0, rAt(2 * lag)) + 0.25 * Math.max(0, rAt(3 * lag));
    const score = comb * prior;
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  if (best < 0) return { bpm: 120, clarity: 0 };
  // Metrical level: alternating kick/snare makes the 2-beat lag correlate best. Prefer the faster
  // level when it still has clear periodicity and stays in a danceable range (<= 165 BPM).
  for (;;) {
    const half = Math.round(best / 2);
    if (half < minLag || (60 * fps) / (best / 2) > 165) break;
    const rHalf = Math.max(r[half] ?? 0, rAt(best / 2));
    if (rHalf < 0.55 * r[best]!) break;
    best = half;
  }
  // Parabolic interpolation for sub-frame period precision.
  const a = r[best - 1] ?? r[best]!;
  const b = r[best]!;
  const c = r[best + 1] ?? r[best]!;
  const denom = a - 2 * b + c;
  const shift = Math.abs(denom) > 1e-12 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
  return { bpm: (60 * fps) / (best + shift), clarity: clamp01(b) };
}

// ------------------------------------------------------------------ beat tracking

/** Ellis (2007) dynamic-programming beat tracker. Returns beat frame positions (fractional). */
export function trackBeats(onset: Float32Array, period: number, tightness = 100): number[] {
  const n = onset.length;
  if (n === 0 || !(period > 1)) return [];
  const score = new Float32Array(n);
  const back = new Int32Array(n).fill(-1);
  const lo = Math.round(period / 2);
  const hi = Math.round(period * 2);
  for (let t = 0; t < n; t++) {
    let best = -Infinity;
    let arg = -1;
    for (let tau = t - hi; tau <= t - lo; tau++) {
      if (tau < 0) continue;
      const v = score[tau]! - tightness * Math.log((t - tau) / period) ** 2;
      if (v > best) {
        best = v;
        arg = tau;
      }
    }
    score[t] = onset[t]! + (arg >= 0 && best > 0 ? best : 0);
    back[t] = arg >= 0 && best > 0 ? arg : -1;
  }
  // Start from the best-scoring frame within the last period.
  let end = n - 1;
  for (let t = Math.max(0, n - Math.ceil(period)); t < n; t++) if (score[t]! > score[end]!) end = t;
  const beats: number[] = [];
  for (let t = end; t >= 0; t = back[t]!) {
    beats.push(t);
    if (back[t]! < 0) break;
  }
  beats.reverse();

  // Sub-frame refinement: parabolic peak around each beat frame. (Edge trimming happens in
  // analyzeTrack, based on silence rather than loudness, so quiet intros keep their beats.)
  return beats.map((b) => {
    const a = onset[b - 1] ?? 0;
    const c = onset[b + 1] ?? 0;
    const m = onset[b]!;
    const d = a - 2 * m + c;
    return d < 0 ? b + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : b;
  });
}

/** Downbeat = the beat phase (0..3) with the strongest low-frequency accents. */
export function findDownbeat(beatFrames: number[], lowOnset: Float32Array, onset: Float32Array): number {
  let best = 0;
  let bestV = -Infinity;
  for (let k = 0; k < 4; k++) {
    let s = 0;
    let c = 0;
    for (let i = k; i < beatFrames.length; i += 4) {
      const f = Math.round(beatFrames[i]!);
      // Kick drums mark bar starts; broadband onsets (snares) would point at beats 2 and 4.
      s += Math.max(lowOnset[f] ?? 0, lowOnset[f - 1] ?? 0, lowOnset[f + 1] ?? 0) + 0.01 * (onset[f] ?? 0);
      c++;
    }
    const v = c ? s / c : 0;
    if (v > bestV + 1e-9) {
      bestV = v;
      best = k;
    }
  }
  return best;
}

/** BPM from a least-squares fit of beat time vs index (averages out frame quantisation). */
export function bpmFromBeats(beats: number[], fallback: number): number {
  const n = beats.length;
  if (n < 4) return fallback;
  const mx = (n - 1) / 2;
  const my = mean(beats);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mx) * (beats[i]! - my);
    den += (i - mx) ** 2;
  }
  const ibi = num / den;
  return ibi > 0 ? 60 / ibi : fallback;
}

/**
 * How concentrated onsets are on the beat grid (max phase bin / mean), folded in windows of 16
 * beats so slow tempo drift doesn't smear it. ~1 for noise, 3+ for a clear groove. Using a fitted
 * grid instead of the tracked beats avoids the tracker's own peak-picking bias.
 */
export function pulseSalience(onset: Float32Array, fps: number, offset: number, beats: number[], bins = 12): number {
  if (beats.length < 8) return 1;
  const ratios: number[] = [];
  for (let w = 0; w + 8 <= beats.length; w += 16) {
    const win = beats.slice(w, w + 16);
    const ibi = 60 / bpmFromBeats(win, 0);
    if (!(ibi > 0)) continue;
    const t0 = mean(win) - ((win.length - 1) / 2) * ibi;
    const hist = new Float64Array(bins);
    const cnt = new Float64Array(bins);
    const f0 = Math.max(0, Math.floor((win[0]! - ibi / 2 - offset) * fps));
    const f1 = Math.min(onset.length, Math.ceil((win.at(-1)! + ibi / 2 - offset) * fps));
    for (let f = f0; f < f1; f++) {
      const ph = ((((f / fps + offset - t0) / ibi) % 1) + 1.5) % 1; // beat at phase 0.5
      const b = Math.min(bins - 1, Math.floor(ph * bins));
      hist[b]! += onset[f]!;
      cnt[b]!++;
    }
    const means = Array.from(hist, (v, i) => (cnt[i]! ? v / cnt[i]! : 0));
    const avg = mean(means);
    if (avg > 1e-9) ratios.push(Math.max(...means) / avg);
  }
  return ratios.length ? percentile(ratios, 0.5) : 1;
}

// ------------------------------------------------------------------ energy & sections

export function energyCurve(rms: Float32Array, fps: number, duration: number): { curve: number[]; absolute: number } {
  // Power per ENERGY_HOP block, placed by exact time (not a rounded frame count, which drifts).
  const want = Math.max(1, Math.ceil(duration / ENERGY_HOP));
  const pow: number[] = [];
  for (let i = 0; i < want; i++) {
    const a = Math.min(rms.length, Math.round(i * ENERGY_HOP * fps));
    const b = Math.min(rms.length, Math.max(a + 1, Math.round((i + 1) * ENERGY_HOP * fps)));
    let s = 0;
    for (let f = a; f < b; f++) s += rms[f]! * rms[f]!;
    pow.push(b > a && a < rms.length ? s / (b - a) : (pow[i - 1] ?? 0));
  }
  // Average *power* over ~2.25 s, then convert to dB. Averaging dB of short blocks aliases with
  // the beat (a block either contains a hit or a gap) and invents fake dynamics.
  const db = pow.map((_, i) => 10 * Math.log10(mean(pow, Math.max(0, i - 4), Math.min(pow.length, i + 5)) + 1e-12));
  const audible = db.filter((v) => v > -60);
  const lo = percentile(audible.length ? audible : db, 0.1);
  const hi = percentile(audible.length ? audible : db, 0.95);
  const span = Math.max(6, hi - lo); // < 6 dB of dynamics: treat the song as flat, not as drama
  const curve = db.map((v) => clamp01((v - lo) / span));
  // Absolute loudness: -40 dBFS -> 0, -8 dBFS -> 1 (typical mastered pop sits around -14..-9).
  const absolute = clamp01((percentile(db, 0.75) + 40) / 32);
  return { curve, absolute };
}

export const tierOf = (e: number): Tier => (e < 0.35 ? 'low' : e < 0.7 ? 'mid' : 'high');

/** Splits the song where 4-bar average energy jumps; boundaries land on bar lines. */
export function findSections(beats: number[], downbeat: number, curve: number[], duration: number): Section[] {
  const at = (t: number): number => curve[Math.min(curve.length - 1, Math.max(0, Math.floor(t / ENERGY_HOP)))] ?? 0;
  const avg = (a: number, b: number): number => {
    const vals: number[] = [];
    for (let t = a; t < b; t += ENERGY_HOP) vals.push(at(t));
    return vals.length ? mean(vals) : at(a);
  };
  const bars: number[] = [];
  for (let i = downbeat; i < beats.length; i += 4) bars.push(beats[i]!);
  if (bars.length < 8) {
    const e = avg(0, duration);
    return [{ start: 0, end: duration, energy: e, tier: tierOf(e) }];
  }
  const blocks: number[] = [0];
  for (let i = 4; i < bars.length; i += 4) blocks.push(bars[i]!);
  const raw: Section[] = [];
  let start = 0;
  let acc: number[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const a = blocks[i]!;
    const b = blocks[i + 1] ?? duration;
    const e = avg(a, b);
    const current = acc.length ? mean(acc) : e;
    if (acc.length && Math.abs(e - current) > 0.2) {
      raw.push({ start, end: a, energy: current, tier: tierOf(current) });
      start = a;
      acc = [];
    }
    acc.push(e);
  }
  const last = mean(acc);
  raw.push({ start, end: duration, energy: last, tier: tierOf(last) });
  return raw;
}

// ------------------------------------------------------------------ key / mode

const KEYS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
// Krumhansl–Kessler key profiles.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export function chroma(samples: Float32Array, sr: number): number[] {
  const size = 4096;
  const spec = new Spectrum(size);
  const mag = new Float32Array(spec.bins);
  const out = new Array<number>(12).fill(0);
  const hz = sr / size;
  const lo = Math.ceil(100 / hz);
  const hi = Math.min(spec.bins - 1, Math.floor(5000 / hz));
  const pcs = new Int8Array(spec.bins);
  for (let k = lo; k <= hi; k++) pcs[k] = (((Math.round(12 * Math.log2((k * hz) / 440) + 69) % 12) + 12) % 12) as number;
  // Non-overlapping frames are plenty for a song-level key estimate.
  for (let off = 0; off + size <= samples.length; off += size) {
    spec.magnitudes(samples, off, mag);
    for (let k = lo; k <= hi; k++) out[pcs[k]!]! += mag[k]! * mag[k]!;
  }
  const total = out.reduce((a, b) => a + b, 0);
  return total > 0 ? out.map((v) => v / total) : out;
}

function correlate(x: number[], p: number[], shift: number): number {
  const mx = mean(x);
  const mp = mean(p);
  let num = 0;
  let dx = 0;
  let dp = 0;
  for (let i = 0; i < 12; i++) {
    const a = x[(i + shift) % 12]! - mx;
    const b = p[i]! - mp;
    num += a * b;
    dx += a * a;
    dp += b * b;
  }
  return dx > 0 && dp > 0 ? num / Math.sqrt(dx * dp) : 0;
}

export function estimateKey(c: number[]): { key: string; mode: 'major' | 'minor'; majorness: number } {
  let best = { key: 'C', mode: 'major' as 'major' | 'minor', r: -Infinity };
  let bestMajor = -Infinity;
  let bestMinor = -Infinity;
  for (let k = 0; k < 12; k++) {
    const rM = correlate(c, MAJOR, k);
    const rm = correlate(c, MINOR, k);
    bestMajor = Math.max(bestMajor, rM);
    bestMinor = Math.max(bestMinor, rm);
    if (rM > best.r) best = { key: KEYS[k]!, mode: 'major', r: rM };
    if (rm > best.r) best = { key: KEYS[k]!, mode: 'minor', r: rm };
  }
  return { key: best.key, mode: best.mode, majorness: clamp01(0.5 + (bestMajor - bestMinor) * 2) };
}

// ------------------------------------------------------------------ scores

export interface ScoreInput {
  bpm: number;
  clarity: number;
  beatStrength: number;
  energy: number;
  /** FrameFeatures.percussiveness; omitted = assume percussive. */
  percussiveness?: number;
}

/**
 * 0 for sustained sound (pads, drones: ~0.01-0.025), 1 for drums (~0.27-0.36 on test grooves).
 * The onset envelope is normalised to unit variance, so without this gate the tiny regular
 * ripples of beating partials in an ambient pad looked like a perfect beat.
 */
export const percussiveGate = (p: number): number => clamp01((p - 0.03) / 0.09);

/**
 * Danceability in the spirit of Spotify's definition (tempo, rhythm stability, beat strength,
 * regularity), measured from the audio. Tempo only counts when there is a pulse to dance to.
 */
export function danceabilityScore({ bpm, clarity, beatStrength, energy, percussiveness = 1 }: ScoreInput): number {
  const pulse = clamp01((clarity - 0.05) / 0.45);
  const strength = clamp01((beatStrength - 1) / 2);
  const tempoFit = Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.45) ** 2);
  const gate = percussiveGate(percussiveness);
  return clamp01(gate * (0.4 * pulse + 0.35 * strength + 0.15 * tempoFit * Math.min(1, pulse * 2) + 0.1 * energy));
}

export function moodOf(energy: number, valence: number): Mood {
  if (energy >= 0.55) return valence >= 0.5 ? 'Upbeat' : 'Intense';
  return valence >= 0.5 ? 'Chill' : 'Moody';
}

// ------------------------------------------------------------------ entry point

/** Analyses mono samples (ideally resampled to ANALYSIS_SAMPLE_RATE). */
export function analyzeTrack(samples: Float32Array, sr: number): TrackAnalysis {
  const duration = samples.length / sr;
  const ff = frameFeatures(samples, sr);
  const tempo = estimateTempo(ff.onset, ff.fps);
  const period = (60 * ff.fps) / tempo.bpm;
  // Drop beats in leading/trailing silence (more than 45 dB below the loud parts).
  const db = Array.from(ff.rms, (v) => 20 * Math.log10(v + 1e-9));
  const floor = Math.max(-70, percentile(db, 0.95) - 45);
  const loudAround = (f: number): boolean => {
    for (let d = -3; d <= 3; d++) if ((db[Math.round(f) + d] ?? -200) > floor) return true;
    return false;
  };
  const tracked = trackBeats(ff.onset, period);
  let first = 0;
  let last = tracked.length - 1;
  while (first <= last && !loudAround(tracked[first]!)) first++;
  while (last >= first && !loudAround(tracked[last]!)) last--;
  const beatFrames = tracked.slice(first, last + 1);
  const beats = beatFrames.map((f) => f / ff.fps + ff.offset).filter((t) => t >= 0 && t <= duration);
  const downbeat = findDownbeat(beatFrames, ff.lowOnset, ff.onset);
  const bpm = bpmFromBeats(beats, tempo.bpm);

  const { curve, absolute } = energyCurve(ff.rms, ff.fps, duration);
  const sections = findSections(beats, downbeat, curve, duration);

  const beatStrength = pulseSalience(ff.onset, ff.fps, ff.offset, beats);
  // Rhythmic density: onsets per second, 1/s -> 0, 8/s -> 1.
  let peaks = 0;
  for (let i = 1; i < ff.onset.length - 1; i++) {
    if (ff.onset[i]! > 1 && ff.onset[i]! >= ff.onset[i - 1]! && ff.onset[i]! > ff.onset[i + 1]!) peaks++;
  }
  const density = clamp01((peaks / Math.max(1, duration) - 1) / 7) * percussiveGate(ff.percussiveness);
  const energy = clamp01(0.6 * absolute + 0.4 * density);

  const k = estimateKey(chroma(samples, sr));
  const brightness = clamp01((ff.centroid - 800) / 2200);
  const valence = clamp01(0.45 * k.majorness + 0.3 * brightness + 0.25 * clamp01((bpm - 70) / 90));

  return {
    version: ANALYSIS_VERSION,
    duration,
    bpm: Math.round(bpm * 10) / 10,
    tempoConfidence: tempo.clarity,
    beats: beats.map((t) => Math.round(t * 1000) / 1000),
    downbeat,
    energyCurve: curve.map((v) => Math.round(v * 1000) / 1000),
    energyHop: ENERGY_HOP,
    sections,
    energy,
    danceability: danceabilityScore({ bpm, clarity: tempo.clarity, beatStrength, energy, percussiveness: ff.percussiveness }),
    valence,
    key: k.key,
    mode: k.mode,
    mood: moodOf(energy, valence),
  };
}
