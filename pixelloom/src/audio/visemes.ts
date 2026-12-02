import { VISEME_KEYS, ZERO_VISEMES, type Visemes } from '../tracking/types';

/**
 * Pure DSP helpers for audio-driven lip-sync.
 *
 * Vowels are separated by their first two formants (F1, F2). We approximate them with energy in
 * four bands instead of formant tracking, which is cheap enough to run every frame:
 *   /a/  (aa): high F1 (~800 Hz)            -> mid band dominates
 *   /o/  (oh): low F1+F2 (~500/900 Hz)      -> low + mid
 *   /u/  (ou): very low F1+F2 (~300/800 Hz) -> low dominates
 *   /i/  (ee): low F1, very high F2 (~2300) -> low + high, little mid
 *   /e/  (ih): mid F1, high F2 (~1900)      -> mid + high
 */
export interface Bands {
  low: number; // 150-700 Hz
  mid: number; // 700-1800 Hz
  high: number; // 1800-4000 Hz
  sib: number; // 4000-8000 Hz (sibilants: s, sh, f)
}

const BAND_EDGES: [keyof Bands, number, number][] = [
  ['low', 150, 700],
  ['mid', 700, 1800],
  ['high', 1800, 4000],
  ['sib', 4000, 8000],
];

/** Mean linear magnitude per band from AnalyserNode.getFloatFrequencyData() (dBFS) output. */
export function bandEnergies(freqDb: ArrayLike<number>, sampleRate: number, fftSize: number): Bands {
  const out: Bands = { low: 0, mid: 0, high: 0, sib: 0 };
  const hzPerBin = sampleRate / fftSize;
  for (const [name, lo, hi] of BAND_EDGES) {
    const a = Math.max(0, Math.floor(lo / hzPerBin));
    const b = Math.min(freqDb.length - 1, Math.ceil(hi / hzPerBin));
    let sum = 0;
    let n = 0;
    for (let i = a; i <= b; i++) {
      const db = freqDb[i]!;
      if (Number.isFinite(db)) sum += Math.pow(10, db / 20);
      n++;
    }
    out[name] = n ? sum / n : 0;
  }
  return out;
}

/** Root-mean-square level of a time-domain buffer (-1..1 samples). */
export function rmsLevel(samples: ArrayLike<number>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / samples.length);
}

export interface VisemeOptions {
  /** Loudness multiplier (mic sensitivity). */
  gain: number;
  /** RMS below this is treated as silence (noise gate). */
  gate: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Map band energies + loudness to viseme weights. Sum of weights never exceeds mouth openness. */
export function estimateVisemes(bands: Bands, level: number, opts: VisemeOptions): Visemes {
  // Typical speech RMS is ~0.03-0.2; scale so normal talking reaches ~0.8 openness at gain 1.
  const open = clamp01((level - opts.gate) * opts.gain * 6);
  if (open <= 0) return { ...ZERO_VISEMES };

  const voicedTotal = bands.low + bands.mid + bands.high;
  if (voicedTotal <= 1e-9) return { ...ZERO_VISEMES };
  const rl = bands.low / voicedTotal;
  const rm = bands.mid / voicedTotal;
  const rh = bands.high / voicedTotal;
  // Sibilants ("s", "sh") keep the mouth nearly closed.
  const sibRatio = bands.sib / (voicedTotal + bands.sib);
  const voiced = 1 - clamp01((sibRatio - 0.3) * 2.5);

  const scores: Visemes = {
    aa: rm * rm * 2.2,
    oh: rl * rm * 2.4,
    ou: rl * rl * (1 - rh) * 1.6,
    ee: rl * rh * 2.6,
    ih: rm * rh * 2.4,
  };
  let sum = 0;
  for (const k of VISEME_KEYS) sum += scores[k];
  const out = { ...ZERO_VISEMES };
  if (sum <= 0) return out;
  for (const k of VISEME_KEYS) out[k] = (scores[k] / sum) * open * voiced;
  // A little "ih" for sibilants so the lips still part slightly.
  out.ih = Math.min(1, out.ih + (1 - voiced) * open * 0.25);
  return out;
}

/** Asymmetric smoothing: fast mouth opening (attack), softer closing (release). */
export class VisemeSmoother {
  private state: Visemes = { ...ZERO_VISEMES };

  constructor(
    private readonly attack = 28,
    private readonly release = 14,
  ) {}

  get value(): Readonly<Visemes> {
    return this.state;
  }

  update(target: Readonly<Visemes>, dt: number): Readonly<Visemes> {
    for (const k of VISEME_KEYS) {
      const cur = this.state[k];
      const rate = target[k] > cur ? this.attack : this.release;
      this.state[k] = cur + (target[k] - cur) * (1 - Math.exp(-rate * Math.max(0, dt)));
    }
    return this.state;
  }

  reset(): void {
    this.state = { ...ZERO_VISEMES };
  }
}

/** Element-wise max of viseme sets. */
export function maxVisemes(...sets: Readonly<Visemes>[]): Visemes {
  const out = { ...ZERO_VISEMES };
  for (const s of sets) for (const k of VISEME_KEYS) out[k] = Math.max(out[k], s[k]);
  return out;
}

/** Overall mouth openness implied by a viseme set (0..1). */
export const visemeOpenness = (v: Readonly<Visemes>): number =>
  clamp01(v.aa + v.oh * 0.75 + v.ou * 0.45 + v.ih * 0.45 + v.ee * 0.3);
