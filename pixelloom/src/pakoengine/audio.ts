import type { Tone } from './bible';
import type { Script, Sting } from './planner';

/**
 * PAKOENGINE's soundtrack: original music beds synthesised per vibe (no samples, so no licence
 * questions), or the user's own track; stings on scene changes; voice-over lines placed on their
 * scenes with the music ducked underneath. Everything is rendered offline into one AudioBuffer,
 * which then plays to the speakers and into the video recorder in sync.
 */

export type MusicChoice = 'auto' | Tone | 'christmas' | 'upload' | 'none';

export interface SoundPlan {
  music: MusicChoice;
  /** 0..1 */
  musicLevel: number;
  sfx: boolean;
  /** The user's own track (with rights confirmed), for music 'upload'. */
  upload?: AudioBuffer | null;
  /** Voice-over per scene index. */
  voices: ReadonlyMap<number, AudioBuffer>;
}

export interface Soundtrack {
  buffer: AudioBuffer;
  /** When each scene's voice line actually plays (for caption timing). */
  voice: Map<number, { start: number; dur: number }>;
}

export const MUSIC_LABEL: Record<MusicChoice, string> = {
  auto: 'Match the vibe',
  dry_comedy: 'Pizzicato (dry comedy)',
  mystery: 'Hum and music box (mystery)',
  action: 'Drive (action)',
  heartfelt: 'Soft keys (heartfelt)',
  christmas: 'Sleigh bells (Christmas)',
  upload: 'My own track',
  none: 'No music',
};

/** Short posts get full-rate audio; long compilations a lower rate, so the offline buffer stays small. */
const rateFor = (dur: number): number => (dur > 90 ? 32000 : 44100);
const midi = (n: number): number => 440 * 2 ** ((n - 69) / 12);

/** Small deterministic random, so the same script always gets the same music. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

const hash = (text: string): number => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

let noiseCache: AudioBuffer | null = null;
function noise(ctx: BaseAudioContext): AudioBuffer {
  if (noiseCache && noiseCache.sampleRate === ctx.sampleRate) return noiseCache;
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = b.getChannelData(0);
  const r = rng(99);
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
  noiseCache = b;
  return b;
}

interface Voice {
  type?: OscillatorType;
  gain: number;
  attack?: number;
  release: number;
  detune?: number;
  filter?: { type: BiquadFilterType; freq: number; q?: number };
}

/** One synthesised note with an attack / exponential release envelope. */
function tone(ctx: BaseAudioContext, dest: AudioNode, freq: number, t: number, v: Voice, len = 0): void {
  const o = ctx.createOscillator();
  o.type = v.type ?? 'sine';
  o.frequency.value = freq;
  if (v.detune) o.detune.value = v.detune;
  const g = ctx.createGain();
  const a = v.attack ?? 0.005;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(v.gain, t + a);
  if (len > 0) g.gain.setValueAtTime(v.gain, t + a + len);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + len + v.release);
  let out: AudioNode = g;
  if (v.filter) {
    const f = ctx.createBiquadFilter();
    f.type = v.filter.type;
    f.frequency.value = v.filter.freq;
    f.Q.value = v.filter.q ?? 0.7;
    g.connect(f);
    out = f;
  }
  o.connect(g);
  out.connect(dest);
  o.start(t);
  o.stop(t + a + len + v.release + 0.05);
}

function burst(ctx: BaseAudioContext, dest: AudioNode, t: number, len: number, gain: number, filter: BiquadFilterType, freq: number, toFreq?: number): void {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, t);
  if (toFreq) f.frequency.exponentialRampToValueAtTime(toFreq, t + len);
  f.Q.value = filter === 'bandpass' ? 1.4 : 0.7;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.02, len / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g).connect(dest);
  s.start(t, (t * 0.37) % 1);
  s.stop(t + len + 0.05);
}

function kick(ctx: BaseAudioContext, dest: AudioNode, t: number, gain: number): void {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + 0.32);
}

// Chord roots and qualities per bar (MIDI notes of the triad).
const PROGRESSIONS: Record<Tone, number[][]> = {
  dry_comedy: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
  mystery: [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]],
  action: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
  heartfelt: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
};
const BPM: Record<Tone, number> = { dry_comedy: 100, mystery: 70, action: 128, heartfelt: 80 };

/** An original bed for a vibe, scheduled from 0 to `dur`. */
function scheduleBed(ctx: BaseAudioContext, dest: AudioNode, mood: Tone, dur: number, christmas: boolean, seed: number): void {
  const beat = 60 / BPM[mood];
  const bar = beat * 4;
  const prog = PROGRESSIONS[mood];
  const r = rng(seed);
  for (let b = 0; b * bar < dur; b++) {
    const t0 = b * bar;
    const chord = prog[b % prog.length]!;
    const root = chord[0]!;
    if (mood === 'dry_comedy') {
      for (let k = 0; k < 4; k++) {
        const t = t0 + k * beat;
        if (t >= dur) break;
        if (k % 2 === 0) tone(ctx, dest, midi(root - 24), t, { type: 'triangle', gain: 0.32, release: 0.28 });
        // Off-beat pizzicato chord tones.
        const n = chord[(k + b) % 3]!;
        tone(ctx, dest, midi(n + 12), t + beat / 2, { type: 'triangle', gain: 0.11, release: 0.12 });
        if (r() > 0.6) tone(ctx, dest, midi(chord[(k + 1) % 3]! + 12), t + beat * 0.75, { type: 'triangle', gain: 0.07, release: 0.1 });
        if (k % 2 === 1) burst(ctx, dest, t, 0.05, 0.05, 'bandpass', 1800);
      }
    } else if (mood === 'mystery') {
      for (const n of chord) for (const d of [-7, 7]) tone(ctx, dest, midi(n), t0, { type: 'sawtooth', gain: 0.022, attack: bar * 0.4, release: bar * 0.5, detune: d, filter: { type: 'lowpass', freq: 800 } }, bar * 0.3);
      // The hum: a low drone that swells with each bar.
      tone(ctx, dest, 55, t0, { type: 'sine', gain: 0.12, attack: bar * 0.5, release: bar * 0.45 }, 0);
      const pent = [69, 72, 74, 76, 79, 81];
      for (let k = 0; k < 4; k += 2) {
        if (r() > 0.35) {
          const f = midi(pent[Math.floor(r() * pent.length)]! + 12);
          tone(ctx, dest, f, t0 + k * beat, { type: 'sine', gain: 0.07, release: 1.4 });
          tone(ctx, dest, f, t0 + k * beat + beat * 0.75, { type: 'sine', gain: 0.025, release: 1.2 });
        }
      }
    } else if (mood === 'action') {
      for (let k = 0; k < 4; k++) {
        const t = t0 + k * beat;
        if (t >= dur) break;
        kick(ctx, dest, t, 0.55);
        burst(ctx, dest, t + beat / 2, 0.04, 0.06, 'highpass', 8000);
        if (k % 2 === 1) burst(ctx, dest, t, 0.14, 0.1, 'bandpass', 1600);
        for (let s = 0; s < 4; s++) tone(ctx, dest, midi(root - 24), t + (s * beat) / 4, { type: 'sawtooth', gain: 0.07, release: beat / 5, filter: { type: 'lowpass', freq: 700 } });
      }
      for (const n of chord) tone(ctx, dest, midi(n), t0, { type: 'square', gain: 0.03, release: 0.25, filter: { type: 'lowpass', freq: 2400 } });
    } else {
      // Heartfelt: soft keys arpeggio and a warm pad.
      const arp = [chord[0]!, chord[1]!, chord[2]!, chord[0]! + 12, chord[2]!, chord[1]!, chord[0]! + 12, chord[2]!];
      arp.forEach((n, k) => {
        const t = t0 + (k * beat) / 2;
        if (t >= dur) return;
        tone(ctx, dest, midi(n), t, { type: 'sine', gain: 0.1, release: 1.3 });
        tone(ctx, dest, midi(n + 12), t, { type: 'triangle', gain: 0.025, release: 0.6 });
      });
      tone(ctx, dest, midi(root - 12), t0, { type: 'sine', gain: 0.1, attack: 0.4, release: bar * 0.5 }, bar * 0.4);
    }
    if (christmas) {
      for (let k = 0; k < 8; k++) burst(ctx, dest, t0 + (k * beat) / 2, 0.07, k % 2 ? 0.025 : 0.04, 'highpass', 6500);
      const n = chord[b % 3]! + 24;
      tone(ctx, dest, midi(n), t0, { type: 'sine', gain: 0.05, release: 1.6 });
      tone(ctx, dest, midi(n + 7), t0 + beat * 2, { type: 'sine', gain: 0.035, release: 1.4 });
    }
  }
}

function scheduleSting(ctx: BaseAudioContext, dest: AudioNode, sting: Sting, t: number, len: number): void {
  switch (sting) {
    case 'whoosh':
      burst(ctx, dest, Math.max(0, t - 0.25), 0.45, 0.22, 'bandpass', 300, 3200);
      break;
    case 'hit':
      tone(ctx, dest, 58, t, { type: 'sine', gain: 0.5, release: 0.7 });
      burst(ctx, dest, t, 0.25, 0.18, 'lowpass', 900);
      break;
    case 'tick':
      for (let k = 0; k < Math.min(4, Math.floor(len)); k++) burst(ctx, dest, t + k, 0.05, 0.25, 'bandpass', 2400);
      break;
    case 'freeze':
      for (const f of [2093, 2637, 3136, 4186]) tone(ctx, dest, f, t, { type: 'sine', gain: 0.045, release: 1.1 });
      burst(ctx, dest, t, 0.9, 0.08, 'highpass', 9000, 3000);
      break;
    case 'bell':
      tone(ctx, dest, 1318.5, t, { type: 'sine', gain: 0.12, release: 1.4 });
      tone(ctx, dest, 2637, t, { type: 'sine', gain: 0.04, release: 0.9 });
      break;
    case 'hum':
      tone(ctx, dest, 55, t, { type: 'sine', gain: 0.3, attack: 0.6, release: 1.2 }, 0.4);
      tone(ctx, dest, 110, t, { type: 'triangle', gain: 0.08, attack: 0.6, release: 1 }, 0.4);
      break;
    case 'button':
      tone(ctx, dest, 392, t, { type: 'triangle', gain: 0.16, release: 0.1 });
      tone(ctx, dest, 262, t + 0.14, { type: 'triangle', gain: 0.16, release: 0.25 });
      break;
    case 'none':
      break;
  }
}

/** Which bed a script gets. */
export function bedFor(script: Script, choice: MusicChoice): { mood: Tone; christmas: boolean } | null {
  if (choice === 'none' || choice === 'upload') return null;
  const christmasy = script.series === 'countdown' || script.scenes.some((s) => s.set === 'christmas');
  if (choice === 'christmas') return { mood: 'heartfelt', christmas: true };
  if (choice === 'auto') return { mood: script.tone, christmas: christmasy };
  return { mood: choice, christmas: false };
}

/** Renders the full soundtrack of a script into one buffer. */
export async function renderSoundtrack(script: Script, plan: SoundPlan): Promise<Soundtrack> {
  const dur = script.duration_sec + 0.3;
  const sr = rateFor(script.duration_sec);
  const ctx = new OfflineAudioContext(2, Math.ceil(sr * dur), sr);
  const master = ctx.createDynamicsCompressor();
  master.threshold.value = -14;
  master.ratio.value = 3;
  master.connect(ctx.destination);
  const music = ctx.createGain();
  music.gain.value = plan.musicLevel;
  music.connect(master);
  const sfx = ctx.createGain();
  sfx.gain.value = 0.8;
  sfx.connect(master);
  const voiceBus = ctx.createGain();
  voiceBus.gain.value = 1;
  voiceBus.connect(master);

  // Voice lines start just after their scene does, and are cut (with a short fade) before the next
  // line starts, so two lines never overlap and captions stay on the right words.
  const voice = new Map<number, { start: number; dur: number }>();
  const lineStarts = script.scenes.map((s, i) => (plan.voices.get(i) && s.line ? s.start + 0.12 : Infinity));
  script.scenes.forEach((s, i) => {
    const b = plan.voices.get(i);
    if (!b || !s.line) return;
    const start = s.start + 0.12;
    const hum = s.line.who === 'THE HUM';
    const rate = hum ? 0.9 : 1;
    const nextLine = Math.min(...lineStarts.slice(i + 1), script.duration_sec);
    const len = Math.max(0.2, Math.min(b.duration / rate, nextLine - start - 0.05));
    const cut = b.duration / rate > len + 0.01;
    voice.set(i, { start, dur: len });
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    let node: AudioNode = src;
    if (hum) {
      // The hum speaks in PAKO's voice, as if through the machine.
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      f.Q.value = 0.8;
      const d = ctx.createDelay(1);
      d.delayTime.value = 0.5; // half a second late, like the footsteps
      const dg = ctx.createGain();
      dg.gain.value = 0.35;
      src.connect(f);
      f.connect(d).connect(dg).connect(voiceBus);
      node = f;
    }
    const env = ctx.createGain();
    if (cut) {
      env.gain.setValueAtTime(1, Math.max(start, start + len - 0.12));
      env.gain.linearRampToValueAtTime(0, start + len);
    }
    node.connect(env).connect(voiceBus);
    src.start(start);
    src.stop(start + len + 0.05);
  });

  // Ducking: music dips under every voice line.
  const duck = music.gain;
  const level = plan.musicLevel;
  const fadeAt = Math.max(0, script.duration_sec - 0.9);
  for (const v of [...voice.values()].sort((a, b) => a.start - b.start)) {
    duck.setTargetAtTime(level * 0.32, Math.max(0, v.start - 0.08), 0.05);
    // No "back up" after the final fade has started: the ending stays quiet.
    if (v.start + v.dur + 0.1 < fadeAt) duck.setTargetAtTime(level, v.start + v.dur + 0.1, 0.2);
  }
  duck.setTargetAtTime(0, fadeAt, 0.3);

  const bed = bedFor(script, plan.music);
  if (bed) scheduleBed(ctx, music, bed.mood, script.duration_sec, bed.christmas, hash(script.title));
  else if (plan.music === 'upload' && plan.upload) {
    const src = ctx.createBufferSource();
    src.buffer = plan.upload;
    src.loop = plan.upload.duration < script.duration_sec;
    const fade = ctx.createGain();
    fade.gain.setValueAtTime(0, 0);
    fade.gain.linearRampToValueAtTime(1, 0.6);
    src.connect(fade).connect(music);
    src.start(0);
  }
  if (plan.sfx) for (const s of script.scenes) scheduleSting(ctx, sfx, s.sting, s.start, s.end - s.start);

  const buffer = await ctx.startRendering();
  return { buffer, voice };
}

/** Plays a rendered soundtrack to the speakers and to a stream (for the recorder). */
export class Player {
  readonly ctx = new AudioContext();
  readonly stream: MediaStreamAudioDestinationNode;
  private src: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private offset = 0;
  private playing = false;
  private readonly out = this.ctx.createGain();
  onEnd: (() => void) | null = null;

  constructor() {
    this.stream = this.ctx.createMediaStreamDestination();
    this.out.connect(this.ctx.destination);
    this.out.connect(this.stream);
  }

  private token = 0;

  async play(buffer: AudioBuffer | null, from = 0): Promise<void> {
    this.stop();
    const token = ++this.token;
    await this.ctx.resume();
    // Another play() or stop() happened while the context was waking up: that one wins.
    if (token !== this.token) return;
    this.offset = from;
    this.startedAt = this.ctx.currentTime + 0.05;
    this.playing = true;
    if (!buffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.out);
    src.onended = () => {
      if (this.src === src) {
        // Stay at the end (not back at the start offset), so callers polling `time` see it finish.
        this.offset = from + buffer.duration;
        this.playing = false;
        this.src = null;
        this.onEnd?.();
      }
    };
    src.start(this.startedAt, from);
    this.src = src;
  }

  stop(): void {
    this.token++;
    if (this.playing) this.offset = this.time;
    if (this.src) {
      this.src.onended = null;
      try {
        this.src.stop();
      } catch {
        /* already stopped */
      }
      this.src.disconnect();
      this.src = null;
    }
    this.playing = false;
  }

  /** Seconds into the script (follows the audio clock, so picture and sound stay in sync). */
  get time(): number {
    return this.playing ? Math.max(0, this.ctx.currentTime - this.startedAt) + this.offset : this.offset;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Decodes an audio file (voice-over or the user's own music). */
  decode(data: ArrayBuffer): Promise<AudioBuffer> {
    return this.ctx.decodeAudioData(data);
  }
}
