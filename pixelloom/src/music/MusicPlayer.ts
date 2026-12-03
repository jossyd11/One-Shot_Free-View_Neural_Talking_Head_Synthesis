import type { AudioEngine } from '../audio/AudioEngine';

/**
 * Plays one decoded song through the studio's music bus, using the AudioContext clock (not the
 * wall clock) so dance timing never drifts from what's heard. The robot repo timed moves with
 * time.time() next to pygame playback; that drifts and stutters under load.
 */
export class MusicPlayer {
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private offset = 0;
  private _playing = false;

  constructor(
    private readonly engine: AudioEngine,
    private readonly onEnded: () => void,
  ) {}

  get playing(): boolean {
    return this._playing;
  }

  get loaded(): boolean {
    return this.buffer !== null;
  }

  get duration(): number {
    return this.buffer?.duration ?? 0;
  }

  /** Playback position in seconds. */
  get position(): number {
    const raw = this._playing ? this.engine.ctx.currentTime - this.startedAt : this.offset;
    return Math.min(this.duration, Math.max(0, raw));
  }

  /** What the listener hears right now: compensates the device's output latency. */
  get audiblePosition(): number {
    const ctx = this.engine.ctx;
    const latency = (ctx as AudioContext & { outputLatency?: number }).outputLatency || ctx.baseLatency || 0;
    return this._playing ? Math.max(0, this.position - latency) : this.position;
  }

  setBuffer(buffer: AudioBuffer | null): void {
    this.stopSource();
    this._playing = false;
    this.buffer = buffer;
    this.offset = 0;
  }

  async play(at = this.offset): Promise<void> {
    if (!this.buffer) return;
    await this.engine.resume();
    this.stopSource();
    const src = this.engine.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.engine.musicInput);
    src.onended = () => {
      if (this.source !== src || !this._playing) return;
      this.source = null;
      this._playing = false;
      this.offset = 0;
      this.onEnded();
    };
    const start = Math.min(Math.max(0, at), Math.max(0, this.buffer.duration - 0.05));
    this.startedAt = this.engine.ctx.currentTime - start;
    src.start(0, start);
    this.source = src;
    this._playing = true;
  }

  pause(): void {
    if (!this._playing) return;
    this.offset = this.position;
    this.stopSource();
    this._playing = false;
  }

  seek(t: number): void {
    if (this._playing) void this.play(t);
    else this.offset = Math.min(this.duration, Math.max(0, t));
  }

  stop(): void {
    this.stopSource();
    this._playing = false;
    this.offset = 0;
  }

  private stopSource(): void {
    const src = this.source;
    this.source = null;
    if (!src) return;
    src.onended = null;
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    src.disconnect();
  }
}
