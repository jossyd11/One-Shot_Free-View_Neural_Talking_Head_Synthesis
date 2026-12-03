import { ANALYSIS_SAMPLE_RATE, analyzeTrack, type TrackAnalysis } from './analysis';

export const MAX_MUSIC_BYTES = 80 * 1024 * 1024;
export const MAX_MUSIC_SECONDS = 20 * 60;

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (a: TrackAnalysis) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker || typeof Worker === 'undefined') return worker;
  try {
    worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; analysis?: TrackAnalysis; error?: string }>) => {
      const job = pending.get(e.data.id);
      if (!job) return;
      pending.delete(e.data.id);
      if (e.data.analysis) job.resolve(e.data.analysis);
      else job.reject(new Error(e.data.error ?? 'Analysis failed'));
    };
    worker.onerror = (e) => {
      for (const job of pending.values()) job.reject(new Error(e.message || 'Analysis worker crashed'));
      pending.clear();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** Mono, 22.05 kHz copy for analysis (the browser does the downmix and resampling). */
async function toAnalysisRate(buffer: AudioBuffer): Promise<Float32Array> {
  const length = Math.max(1, Math.ceil(buffer.duration * ANALYSIS_SAMPLE_RATE));
  const ctx = new OfflineAudioContext(1, length, ANALYSIS_SAMPLE_RATE);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0).slice();
}

/** Decodes an audio file. Throws a friendly error for unsupported or oversized files. */
export async function decodeAudio(ctx: BaseAudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(bytes.slice(0));
  } catch {
    throw new Error("This browser can't decode that file. Try MP3, WAV, OGG or M4A.");
  }
  if (buffer.duration > MAX_MUSIC_SECONDS) throw new Error('Songs longer than 20 minutes are not supported.');
  return buffer;
}

/** Full analysis of a decoded song, off the main thread when workers are available. */
export async function analyzeBuffer(buffer: AudioBuffer): Promise<TrackAnalysis> {
  const samples = await toAnalysisRate(buffer);
  const w = getWorker();
  if (!w) return analyzeTrack(samples, ANALYSIS_SAMPLE_RATE);
  const id = ++seq;
  return new Promise<TrackAnalysis>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, samples, sampleRate: ANALYSIS_SAMPLE_RATE }, [samples.buffer]);
  });
}
