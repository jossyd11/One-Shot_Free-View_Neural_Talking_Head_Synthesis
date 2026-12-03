/**
 * Turns per-clip probabilities into a stable "which vibe is active now" signal.
 * Hysteresis (enter at 0.6, leave below 0.4) stops reactions flickering on borderline clips.
 */

export interface VibeTrack {
  vibeId: string;
  /** Probability per clip, aligned with `starts` (seconds). */
  probs: number[];
}

export interface ClipTimes {
  starts: number[];
  ends: number[];
}

export const ENTER = 0.6;
export const LEAVE = 0.4;

/** Probability of a vibe at time t: interpolates between overlapping clip centres. */
export function probAt(times: ClipTimes, probs: readonly number[], t: number): number {
  const n = probs.length;
  if (!n) return 0;
  const centre = (i: number): number => (times.starts[i]! + times.ends[i]!) / 2;
  if (t <= centre(0)) return probs[0]!;
  if (t >= centre(n - 1)) return probs[n - 1]!;
  let i = 0;
  while (i < n - 1 && centre(i + 1) < t) i++;
  const a = centre(i);
  const b = centre(i + 1);
  const f = b > a ? (t - a) / (b - a) : 0;
  return probs[i]! * (1 - f) + probs[i + 1]! * f;
}

/**
 * Picks the active vibe with hysteresis. `current` is the previously active vibe (or null).
 * In song mode, pass song-level probabilities as single-clip tracks.
 */
export function activeVibe(probs: ReadonlyMap<string, number>, current: string | null): string | null {
  if (current !== null && (probs.get(current) ?? 0) >= LEAVE) {
    // Stay unless another vibe is clearly stronger.
    let best = current;
    for (const [id, p] of probs) if (id !== current && p >= ENTER && p > (probs.get(best) ?? 0) + 0.15) best = id;
    return best;
  }
  let best: string | null = null;
  let bestP = ENTER;
  for (const [id, p] of probs) {
    if (p >= bestP) {
      best = id;
      bestP = p;
    }
  }
  return best;
}
