import { TextLipSync } from './textVisemes';
import { VisemeSmoother } from './visemes';
import type { AudioEngine } from './AudioEngine';
import { ZERO_VISEMES, type Visemes } from '../tracking/types';

export interface PreparedSpeech {
  play(signal: AbortSignal): Promise<void>;
}

export interface SpeechEngine {
  /** Fetch/synthesize ahead of time so consecutive sentences play without gaps. */
  prepare(text: string, signal: AbortSignal): Promise<PreparedSpeech>;
  /** Mouth shapes for whatever this engine is currently saying. */
  visemes(dt: number): Readonly<Visemes>;
  cancel(): void;
}

const nowSec = (): number => performance.now() / 1000;

const abortError = (): DOMException => new DOMException('Aborted', 'AbortError');

/** Web Speech API voice. Free and offline-capable, but its audio can't be captured or analysed. */
export class BrowserSpeech implements SpeechEngine {
  private readonly lipSync = new TextLipSync();
  private readonly smoother = new VisemeSmoother(30, 16);
  private current: SpeechSynthesisUtterance | null = null; // strong ref: Chrome GCs utterances mid-speech

  constructor(private readonly options: () => { voiceURI: string; rate: number; pitch: number }) {}

  static get supported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  static voices(): SpeechSynthesisVoice[] {
    return BrowserSpeech.supported ? speechSynthesis.getVoices() : [];
  }

  async prepare(text: string): Promise<PreparedSpeech> {
    return { play: (signal) => this.speak(text, signal) };
  }

  private speak(text: string, signal: AbortSignal): Promise<void> {
    if (!BrowserSpeech.supported) return Promise.reject(new Error('Speech synthesis is not supported in this browser.'));
    if (signal.aborted) return Promise.reject(abortError());
    const { voiceURI, rate, pitch } = this.options();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = BrowserSpeech.voices().find((v) => v.voiceURI === voiceURI) ?? null;
    u.rate = rate;
    u.pitch = pitch;
    this.current = u;

    return new Promise<void>((resolve, reject) => {
      // Some engines never fire "end"; fall back to a generous estimate.
      const fallback = setTimeout(finish, (text.length / (12 * rate)) * 1000 * 2 + 4000);
      function onAbort(): void {
        speechSynthesis.cancel();
        cleanup();
        reject(abortError());
      }
      const self = this;
      function cleanup(): void {
        clearTimeout(fallback);
        signal.removeEventListener('abort', onAbort);
        self.lipSync.stop();
        if (self.current === u) self.current = null;
      }
      function finish(): void {
        cleanup();
        resolve();
      }
      u.onstart = () => this.lipSync.start(text, nowSec(), rate);
      u.onboundary = (e) => this.lipSync.sync(e.charIndex, nowSec());
      u.onend = finish;
      u.onerror = (e) => {
        cleanup();
        if (e.error === 'interrupted' || e.error === 'canceled') reject(abortError());
        else reject(new Error(`Speech failed: ${e.error}`));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      speechSynthesis.speak(u);
    });
  }

  visemes(dt: number): Readonly<Visemes> {
    return this.smoother.update(this.lipSync.sample(nowSec()), dt);
  }

  cancel(): void {
    if (BrowserSpeech.supported) speechSynthesis.cancel();
    this.lipSync.stop();
  }
}

export interface CloudSpeechRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/**
 * OpenAI-compatible `/audio/speech` voice. Audio is routed through the AudioEngine so it drives
 * lip-sync from the real waveform and is included in recordings and broadcasts.
 */
export class CloudSpeech implements SpeechEngine {
  private source: AudioBufferSourceNode | null = null;

  constructor(
    private readonly audio: AudioEngine,
    private readonly request: (text: string) => CloudSpeechRequest,
  ) {}

  async prepare(text: string, signal: AbortSignal): Promise<PreparedSpeech> {
    const { url, headers, body } = this.request(text);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error(`Cloud voice failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    const buffer = await this.audio.ctx.decodeAudioData(await res.arrayBuffer());
    return { play: (s) => this.playBuffer(buffer, s) };
  }

  private async playBuffer(buffer: AudioBuffer, signal: AbortSignal): Promise<void> {
    if (signal.aborted) throw abortError();
    await this.audio.resume();
    const src = this.audio.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.audio.speechBus);
    this.source = src;
    await new Promise<void>((resolve, reject) => {
      const onAbort = (): void => {
        src.onended = null;
        src.stop();
        reject(abortError());
      };
      src.onended = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      src.start();
    }).finally(() => {
      src.disconnect();
      if (this.source === src) this.source = null;
    });
  }

  visemes(dt: number): Readonly<Visemes> {
    return this.source ? this.audio.speechVisemes(dt) : ZERO_VISEMES;
  }

  cancel(): void {
    try {
      this.source?.stop();
    } catch {
      /* already stopped */
    }
  }
}

export interface SpeakerEvents {
  /** Fired when a sentence starts playing (text) and when the queue drains (null). */
  onSentence?: (text: string | null) => void;
  onError?: (err: unknown) => void;
}

interface QueueItem {
  text: string;
  prepared: Promise<PreparedSpeech> | null;
}

/** Sequential speech queue with one-ahead prefetching. */
export class Speaker {
  private queue: QueueItem[] = [];
  private readonly captionSync = new TextLipSync();
  private readonly captionSmoother = new VisemeSmoother(30, 16);
  private captioning = false;
  private controller = new AbortController();
  private running = false;
  private active: SpeechEngine | null = null;
  private readonly idleWaiters: (() => void)[] = [];

  constructor(
    private readonly engine: () => SpeechEngine | null,
    private readonly events: SpeakerEvents = {},
  ) {}

  get speaking(): boolean {
    return this.running;
  }

  enqueue(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    this.queue.push({ text: clean, prepared: null });
    if (!this.running) void this.run();
  }

  /** Resolves when everything queued so far has been spoken (or cancelled). */
  whenIdle(): Promise<void> {
    return this.running ? new Promise((r) => this.idleWaiters.push(r)) : Promise.resolve();
  }

  cancel(): void {
    this.queue = [];
    this.controller.abort();
    this.controller = new AbortController();
    this.active?.cancel();
  }

  visemes(dt: number): Readonly<Visemes> {
    if (this.captioning) return this.captionSmoother.update(this.captionSync.sample(nowSec()), dt);
    return this.active?.visemes(dt) ?? ZERO_VISEMES;
  }

  /** No voice available: show the line as a caption and mouth it in time with the text. */
  private async captionOnly(text: string, signal: AbortSignal): Promise<void> {
    this.events.onSentence?.(text);
    const ms = captionMs(text);
    // Finish mouthing at ~85% of the caption time so the line ends on a closed mouth.
    this.captionSync.start(text, nowSec(), text.length / ((ms / 1000) * 0.85) / 14);
    this.captioning = true;
    try {
      await sleep(ms, signal);
    } finally {
      this.captioning = false;
      this.captionSync.stop();
      this.captionSmoother.reset();
    }
  }

  private prepare(item: QueueItem, engine: SpeechEngine, signal: AbortSignal): Promise<PreparedSpeech> {
    item.prepared ??= engine.prepare(item.text, signal);
    return item.prepared;
  }

  private async run(): Promise<void> {
    this.running = true;
    try {
      while (this.queue.length) {
        const engine = this.engine();
        const signal = this.controller.signal;
        const item = this.queue[0]!;
        if (!engine) {
          // Voice is off: still show captions for a readable duration.
          this.queue.shift();
          await this.captionOnly(item.text, signal);
          continue;
        }
        try {
          const prepared = await this.prepare(item, engine, signal);
          this.queue.shift();
          const next = this.queue[0];
          if (next) this.prepare(next, engine, signal).catch(() => undefined);
          this.active = engine;
          this.events.onSentence?.(item.text);
          await prepared.play(signal);
        } catch (err) {
          if (isAbort(err)) continue; // cancel() already cleared the queue
          this.queue.shift();
          this.events.onError?.(err);
          // Voice unavailable: keep the show going with a caption-only line.
          this.active = null;
          await this.captionOnly(item.text, signal).catch(() => undefined);
        }
      }
    } finally {
      this.active = null;
      this.running = false;
      this.events.onSentence?.(null);
      this.idleWaiters.splice(0).forEach((r) => r());
    }
  }
}

/** How long a caption-only line stays up: long enough to read, capped at 6 s. */
export const captionMs = (text: string): number => Math.min(6000, 900 + text.length * 55);

export const isAbort = (err: unknown): boolean => err instanceof DOMException && err.name === 'AbortError';

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const id = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(id), reject(abortError())), { once: true });
  });
}
