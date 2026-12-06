/**
 * Clip-level audio features for Vibes, following MJ-Cat-Core's pipeline:
 *   10 s clips, 50% overlap -> drop silent clips (< -50 dBFS) -> frame embeddings ->
 *   one vector per clip = concat(mean, std, max) over the clip's frames.
 */

export const EMBED_SAMPLE_RATE = 16000;
export const CLIP_SECONDS = 10;
export const CLIP_STEP_SECONDS = 5;
export const SILENCE_DBFS = -50;

export interface ClipWindow {
  /** Seconds from the start of the song. */
  start: number;
  end: number;
  /** Sample range in the 16 kHz buffer. */
  from: number;
  to: number;
}

export function dbfs(samples: ArrayLike<number>, from = 0, to = samples.length): number {
  let s = 0;
  for (let i = from; i < to; i++) s += samples[i]! * samples[i]!;
  const rms = Math.sqrt(s / Math.max(1, to - from));
  return 20 * Math.log10(rms + 1e-12);
}

/** 10 s windows every 5 s; the last partial window is kept (the model pads it). Silent ones are skipped. */
export function clipWindows(samples: ArrayLike<number>, sr = EMBED_SAMPLE_RATE): ClipWindow[] {
  const len = Math.round(CLIP_SECONDS * sr);
  const step = Math.round(CLIP_STEP_SECONDS * sr);
  const out: ClipWindow[] = [];
  for (let from = 0; from < samples.length; from += step) {
    const to = Math.min(samples.length, from + len);
    if (to - from < sr) break; // under 1 s left: nothing meaningful to embed
    if (dbfs(samples, from, to) < SILENCE_DBFS) continue;
    out.push({ start: from / sr, end: to / sr, from, to });
    if (to === samples.length) break;
  }
  return out;
}

/** concat(mean, std, max) over frame embeddings (all the same length). */
export function aggregate(frames: ArrayLike<number>[]): Float32Array {
  const d = frames[0]?.length ?? 0;
  const out = new Float32Array(d * 3);
  if (!d) return out;
  const n = frames.length;
  for (let j = 0; j < d; j++) {
    let sum = 0;
    let max = -Infinity;
    for (const f of frames) {
      sum += f[j]!;
      if (f[j]! > max) max = f[j]!;
    }
    const mean = sum / n;
    let v = 0;
    for (const f of frames) v += (f[j]! - mean) ** 2;
    out[j] = mean;
    out[d + j] = Math.sqrt(v / n);
    out[2 * d + j] = max;
  }
  return out;
}

export interface SongEmbedding {
  trackId: string;
  /** Embedding model id, so stored vectors are recomputed if the model changes. */
  model: string;
  dim: number;
  clips: { start: number; end: number; vector: Float32Array }[];
}
