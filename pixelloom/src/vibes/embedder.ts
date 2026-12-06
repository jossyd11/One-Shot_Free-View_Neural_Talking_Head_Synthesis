import { AudioEmbedder, FilesetResolver } from '@mediapipe/tasks-audio';
import { aggregate, clipWindows, EMBED_SAMPLE_RATE, type SongEmbedding } from './features';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@0.10.21/wasm';
// YAMNet (AudioSet) embedder: 1024-d embedding per ~0.96 s of 16 kHz audio. ~13 MB, cached by the browser.
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/audio_embedder/yamnet/float32/1/yamnet.tflite';
export const EMBED_MODEL_ID = 'yamnet-f32-1';

let embedder: Promise<AudioEmbedder> | null = null;

/** Loads MediaPipe's audio embedder once (lazy: only when Vibes is turned on). */
export function loadEmbedder(): Promise<AudioEmbedder> {
  embedder ??= (async () => {
    const fileset = await FilesetResolver.forAudioTasks(WASM_URL);
    return AudioEmbedder.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL },
      l2Normalize: true,
      quantize: false,
    });
  })().catch((err: unknown) => {
    embedder = null; // allow a retry after a network error
    throw err;
  });
  return embedder;
}

async function to16k(buffer: AudioBuffer): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(buffer.duration * EMBED_SAMPLE_RATE)), EMBED_SAMPLE_RATE);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0).slice();
}

const yieldToUi = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** Embeds every non-silent 10 s clip of a song (MJ-Cat-Core's windowing). */
export async function embedSong(
  buffer: AudioBuffer,
  trackId: string,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<SongEmbedding> {
  const model = await loadEmbedder();
  const samples = await to16k(buffer);
  const windows = clipWindows(samples);
  const clips: SongEmbedding['clips'] = [];
  let dim = 0;
  for (const [i, w] of windows.entries()) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const frames = model
      .embed(samples.subarray(w.from, w.to), EMBED_SAMPLE_RATE)
      .map((r) => r.embeddings[0]?.floatEmbedding)
      .filter((f): f is number[] => !!f && f.length > 0);
    if (frames.length) {
      const vector = aggregate(frames);
      dim = vector.length;
      clips.push({ start: w.start, end: w.end, vector });
    }
    onProgress?.(i + 1, windows.length);
    await yieldToUi(); // embedding runs on the main thread; keep the studio responsive
  }
  return { trackId, model: EMBED_MODEL_ID, dim, clips };
}
