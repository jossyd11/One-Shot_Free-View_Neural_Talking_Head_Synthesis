/// <reference lib="webworker" />
/**
 * Kokoro text to speech, fully in the browser (no server, no key, no cost), in a worker so the page
 * stays smooth while it speaks.
 *
 * The library is loaded at runtime from a pinned CDN build instead of being bundled: kokoro-js
 * (Apache-2.0) bundles phonemizer.js, which compiles eSpeak NG (GPL-3.0) to WebAssembly. Keeping it
 * out of PIXELLOOM's own build means PIXELLOOM's files don't contain GPL code; see THIRD_PARTY.md.
 * The model (Kokoro-82M, Apache-2.0, ~92 MB at q8) downloads once from Hugging Face and is then
 * cached by the browser.
 */

import { KOKORO_LIB, KOKORO_MODEL, type KokoroReply, type KokoroRequest } from './kokoro';

interface KokoroAudio {
  audio: Float32Array;
  sampling_rate: number;
}
interface KokoroTTS {
  generate(text: string, opts: { voice: string; speed?: number }): Promise<KokoroAudio>;
}
interface Progress {
  status: string;
  file?: string;
  loaded?: number;
  total?: number;
}
interface KokoroModule {
  KokoroTTS: { from_pretrained(id: string, opts: { dtype: string; device: string; progress_callback?: (p: Progress) => void }): Promise<KokoroTTS> };
}

const scope = self as unknown as DedicatedWorkerGlobalScope;
let model: Promise<KokoroTTS> | null = null;
// Download progress per file (model, tokenizer, voices...), summed for one progress bar.
const files = new Map<string, { loaded: number; total: number }>();

function load(): Promise<KokoroTTS> {
  model ??= (async () => {
    const mod = (await import(/* @vite-ignore */ KOKORO_LIB)) as KokoroModule;
    return mod.KokoroTTS.from_pretrained(KOKORO_MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p) => {
        if (p.status !== 'progress' || !p.file || !p.total) return;
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) {
          loaded += f.loaded;
          total += f.total;
        }
        scope.postMessage({ type: 'progress', loaded, total } satisfies KokoroReply);
      },
    });
  })();
  model.catch(() => (model = null));
  return model;
}

// One line at a time: the model isn't re-entrant, and order keeps the queue fair.
let queue: Promise<unknown> = Promise.resolve();

scope.onmessage = (e: MessageEvent<KokoroRequest>) => {
  const msg = e.data;
  if (msg.type === 'load') {
    load().then(
      () => scope.postMessage({ type: 'ready' } satisfies KokoroReply),
      (err: unknown) => scope.postMessage({ type: 'error', message: errorText(err) } satisfies KokoroReply),
    );
    return;
  }
  queue = queue.then(async () => {
    try {
      const tts = await load();
      const out = await tts.generate(msg.text, { voice: msg.voice, speed: msg.speed });
      const audio = new Float32Array(out.audio);
      scope.postMessage({ type: 'audio', id: msg.id, audio, sampleRate: out.sampling_rate } satisfies KokoroReply, [audio.buffer]);
    } catch (err) {
      scope.postMessage({ type: 'error', id: msg.id, message: errorText(err) } satisfies KokoroReply);
    }
  });
};

function errorText(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  if (/fetch|network|Failed to load|import/i.test(m)) return `Could not download the free in-browser voice (${m}). Check the connection; after the first download it works offline.`;
  return m;
}
