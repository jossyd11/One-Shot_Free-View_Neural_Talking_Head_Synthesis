import { serialize, train, validate, type Sample } from './classifier';
import type { Labels } from './library';

export interface TrainSong {
  trackId: string;
  clips: Float32Array[];
}

export interface TrainJob {
  vibeId: string;
  labels: Labels;
}

/** Below this, one song's fingerprint can't be told apart from the vibe (measured: 50% accuracy). */
export const MIN_SONGS_PER_CLASS = 2;

export interface TrainResult {
  vibeId: string;
  yes: number;
  no: number;
  /** null until there are MIN_SONGS_PER_CLASS "yes" and "no" songs with embeddings. */
  model: ReturnType<typeof serialize> | null;
  accuracy: number | null;
}

/**
 * One binary "is it this vibe?" classifier per vibe (MJ-Cat-Core's positive / negative setup).
 * When the user hasn't marked any "no" songs, songs marked "yes" for *other* vibes count as
 * negatives, so two vibes with two songs each are enough to start.
 */
export function trainAll(songs: readonly TrainSong[], jobs: readonly TrainJob[]): TrainResult[] {
  const byId = new Map(songs.map((s) => [s.trackId, s]));
  return jobs.map((job) => {
    let labels: Labels = { ...job.labels };
    const hasNo = Object.values(labels).includes(0);
    if (!hasNo) {
      for (const other of jobs) {
        if (other.vibeId === job.vibeId) continue;
        for (const [t, y] of Object.entries(other.labels)) if (y === 1 && labels[t] === undefined) labels[t] = 0;
      }
    }
    labels = Object.fromEntries(Object.entries(labels).filter(([t]) => byId.get(t)?.clips.length));
    const samples: Sample[] = [];
    for (const [t, y] of Object.entries(labels)) for (const x of byId.get(t)!.clips) samples.push({ x, y, group: t });
    const yes = Object.values(labels).filter((y) => y === 1).length;
    const no = Object.values(labels).length - yes;
    if (yes < MIN_SONGS_PER_CLASS || no < MIN_SONGS_PER_CLASS) return { vibeId: job.vibeId, yes, no, model: null, accuracy: null };
    return { vibeId: job.vibeId, yes, no, model: serialize(train(samples)), accuracy: validate(samples).accuracy };
  });
}
