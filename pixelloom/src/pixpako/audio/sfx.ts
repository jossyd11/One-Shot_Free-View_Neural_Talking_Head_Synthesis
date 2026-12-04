/**
 * Tiny synthesized sound effects (no audio files to download). Created on the first user
 * gesture, because browsers only allow audio to start from one.
 */
export type Sfx =
  | 'jump' | 'power' | 'land' | 'kick' | 'stomp' | 'block' | 'die' | 'checkpoint' | 'win' | 'join' | 'tick'
  | 'shoot' | 'hit' | 'crit' | 'boss' | 'combo' | 'miss' | 'perfect' | 'pop' | 'build' | 'coin' | 'whoosh';

export class SoundFx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  enabled = true;

  /** Call from a click / key / touch handler. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.35;
    this.master.connect(this.ctx.destination);
  }

  private tone(freq: number, to: number, dur: number, type: OscillatorType, vol = 0.5, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, freq: number, vol = 0.4): void {
    const ctx = this.ctx!;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master!);
    src.start();
  }

  play(name: Sfx): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    switch (name) {
      case 'jump':
        return this.tone(300, 620, 0.16, 'square', 0.18);
      case 'power':
        return this.tone(180, 900, 0.35, 'sawtooth', 0.16);
      case 'land':
        return this.noise(0.08, 300, 0.25);
      case 'kick':
        return this.noise(0.14, 1400, 0.3);
      case 'stomp':
        this.tone(520, 160, 0.14, 'square', 0.22);
        return this.noise(0.1, 500, 0.2);
      case 'block':
        return this.tone(900, 700, 0.09, 'triangle', 0.3);
      case 'die':
        return this.tone(500, 90, 0.5, 'sawtooth', 0.2);
      case 'checkpoint':
        this.tone(660, 660, 0.12, 'triangle', 0.3);
        return this.tone(990, 990, 0.2, 'triangle', 0.3, 0.1);
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.22, 'triangle', 0.3, i * 0.11));
        return;
      case 'join':
        return this.tone(700, 1100, 0.1, 'sine', 0.2);
      case 'tick':
        return this.tone(1800, 1800, 0.03, 'sine', 0.06);
      case 'shoot':
        this.tone(900, 300, 0.08, 'square', 0.12);
        return this.noise(0.05, 2500, 0.12);
      case 'hit':
        this.tone(220, 110, 0.09, 'triangle', 0.3);
        return this.noise(0.06, 900, 0.2);
      case 'crit':
        this.tone(1200, 400, 0.18, 'sawtooth', 0.18);
        return this.noise(0.12, 600, 0.3);
      case 'boss':
        return this.tone(90, 45, 0.7, 'sawtooth', 0.25);
      case 'combo':
        [660, 880, 1100, 1320].forEach((f, i) => this.tone(f, f, 0.1, 'square', 0.12, i * 0.05));
        return;
      case 'miss':
        return this.tone(180, 120, 0.16, 'square', 0.12);
      case 'perfect':
        this.tone(1320, 1320, 0.08, 'triangle', 0.22);
        return this.tone(1760, 1760, 0.12, 'triangle', 0.2, 0.05);
      case 'pop':
        return this.tone(500, 1200, 0.06, 'sine', 0.25);
      case 'build':
        this.tone(330, 330, 0.06, 'square', 0.15);
        return this.tone(495, 495, 0.08, 'square', 0.15, 0.06);
      case 'coin':
        this.tone(988, 988, 0.07, 'square', 0.14);
        return this.tone(1319, 1319, 0.18, 'square', 0.14, 0.07);
      case 'whoosh':
        return this.noise(0.25, 700, 0.22);
    }
  }
}
