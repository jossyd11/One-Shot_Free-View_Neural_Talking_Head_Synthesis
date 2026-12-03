/// <reference lib="webworker" />
import { trainAll, type TrainJob, type TrainSong } from './training';

// Training + leave-one-song-out validation can take a second or two; keep it off the UI thread.
self.onmessage = (e: MessageEvent<{ id: number; songs: TrainSong[]; jobs: TrainJob[] }>) => {
  const { id, songs, jobs } = e.data;
  try {
    (self as unknown as Worker).postMessage({ id, results: trainAll(songs, jobs) });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
