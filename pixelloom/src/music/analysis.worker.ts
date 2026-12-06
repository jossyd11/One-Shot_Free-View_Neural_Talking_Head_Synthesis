/// <reference lib="webworker" />
import { analyzeTrack } from './analysis';

interface Job {
  id: number;
  samples: Float32Array;
  sampleRate: number;
}

// Analysis takes ~0.2-1 s per song; a worker keeps the studio and the live output smooth.
self.onmessage = (e: MessageEvent<Job>) => {
  const { id, samples, sampleRate } = e.data;
  try {
    (self as unknown as Worker).postMessage({ id, analysis: analyzeTrack(samples, sampleRate) });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
