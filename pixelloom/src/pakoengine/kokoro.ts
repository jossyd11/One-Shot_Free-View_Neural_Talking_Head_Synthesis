/**
 * Main-thread side of the free in-browser voice (Kokoro). The model runs in kokoro.worker.ts.
 */

export const KOKORO_LIB = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';
export const KOKORO_MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
/** Rough first-download size (q8 model + voices), for the UI. */
export const KOKORO_DOWNLOAD_MB = 95;

export type KokoroRequest = { type: 'load' } | { type: 'speak'; id: number; text: string; voice: string; speed: number };
export type KokoroReply =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'audio'; id: number; audio: Float32Array; sampleRate: number }
  | { type: 'error'; id?: number; message: string };

/** Kokoro's speed range is about 0.5–2; we keep delivery changes gentle. */
export const kokoroSpeed = (ratePercent = 0): number => Math.max(0.7, Math.min(1.4, 1 + ratePercent / 100));

/** 16-bit mono WAV from float samples (how Kokoro lines are saved in the browser cache). */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string): void => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return buf;
}

export class KokoroVoice {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (a: { audio: Float32Array; sampleRate: number }) => void; reject: (e: Error) => void }>();
  private progressFn: ((loaded: number, total: number) => void) | null = null;
  private loadReject: ((e: Error) => void) | null = null;

  /** True once the model is loaded in this tab. */
  loaded = false;

  private spawn(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<KokoroReply>) => {
      const m = e.data;
      if (m.type === 'progress') this.progressFn?.(m.loaded, m.total);
      else if (m.type === 'audio') {
        this.pending.get(m.id)?.resolve({ audio: m.audio, sampleRate: m.sampleRate });
        this.pending.delete(m.id);
      } else if (m.type === 'error') {
        const err = new Error(m.message);
        if (m.id !== undefined) {
          this.pending.get(m.id)?.reject(err);
          this.pending.delete(m.id);
        } else this.loadReject?.(err);
      }
    };
    w.onerror = (e) => {
      const err = new Error(e.message || 'The in-browser voice stopped.');
      this.loadReject?.(err);
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
      this.reset();
    };
    this.worker = w;
    return w;
  }

  private reset(): void {
    this.worker?.terminate();
    this.worker = null;
    this.ready = null;
    this.loaded = false;
  }

  /** Loads the model (downloads it the first time). Safe to call repeatedly. */
  load(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    if (onProgress) this.progressFn = onProgress;
    this.ready ??= new Promise<void>((resolve, reject) => {
      const w = this.spawn();
      this.loadReject = reject;
      const onReady = (e: MessageEvent<KokoroReply>): void => {
        if (e.data.type !== 'ready') return;
        w.removeEventListener('message', onReady);
        this.loaded = true;
        resolve();
      };
      w.addEventListener('message', onReady);
      w.postMessage({ type: 'load' } satisfies KokoroRequest);
    });
    this.ready.catch(() => this.reset());
    return this.ready;
  }

  async speak(text: string, voice: string, speed: number, onProgress?: (loaded: number, total: number) => void): Promise<{ audio: Float32Array; sampleRate: number }> {
    await this.load(onProgress);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker!.postMessage({ type: 'speak', id, text, voice, speed } satisfies KokoroRequest);
    });
  }
}
