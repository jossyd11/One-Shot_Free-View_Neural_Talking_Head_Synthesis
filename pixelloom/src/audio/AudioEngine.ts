import { bandEnergies, estimateVisemes, rmsLevel, VisemeSmoother, type VisemeOptions } from './visemes';
import { ZERO_VISEMES, type Visemes } from '../tracking/types';

/** Analyser tap that turns any audio node into smoothed visemes + a level meter. */
export class VoiceAnalyser {
  readonly node: AnalyserNode;
  private readonly freq: Float32Array<ArrayBuffer>;
  private readonly time: Float32Array<ArrayBuffer>;
  private readonly smoother = new VisemeSmoother();
  level = 0;

  constructor(private readonly ctx: AudioContext) {
    this.node = ctx.createAnalyser();
    this.node.fftSize = 1024;
    this.node.smoothingTimeConstant = 0.35;
    this.freq = new Float32Array(this.node.frequencyBinCount);
    this.time = new Float32Array(this.node.fftSize);
  }

  read(opts: VisemeOptions, dt: number): Readonly<Visemes> {
    this.node.getFloatTimeDomainData(this.time);
    this.node.getFloatFrequencyData(this.freq);
    this.level = rmsLevel(this.time);
    const bands = bandEnergies(this.freq, this.ctx.sampleRate, this.node.fftSize);
    return this.smoother.update(estimateVisemes(bands, this.level, opts), dt);
  }

  reset(): void {
    this.smoother.reset();
    this.level = 0;
  }
}

/**
 * Owns the single AudioContext.
 *
 *   mic ──► micAnalyser
 *     └──► micSend (gain 0/1) ──► outputMix ──► recordings / WHIP
 *   speechBus ──► speechAnalyser
 *            ├──► speakers
 *            └──► outputMix
 *   music ──► musicVolume ──► musicDuck ──► speakers
 *                                     └──► outputMix
 */
export class AudioEngine {
  readonly ctx: AudioContext;
  readonly micAnalyser: VoiceAnalyser;
  readonly speechAnalyser: VoiceAnalyser;
  /** Cloud TTS audio connects here. */
  readonly speechBus: GainNode;
  private readonly outputMix: MediaStreamAudioDestinationNode;
  private readonly micSend: GainNode;
  /** Uploaded music connects here. */
  readonly musicInput: GainNode;
  private readonly musicDuck: GainNode;
  private duckTarget = 1;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.micAnalyser = new VoiceAnalyser(this.ctx);
    this.speechAnalyser = new VoiceAnalyser(this.ctx);
    this.outputMix = this.ctx.createMediaStreamDestination();
    this.micSend = this.ctx.createGain();
    this.micSend.connect(this.outputMix);
    this.speechBus = this.ctx.createGain();
    this.speechBus.connect(this.speechAnalyser.node);
    this.speechBus.connect(this.ctx.destination);
    this.speechBus.connect(this.outputMix);
    this.musicInput = this.ctx.createGain();
    this.musicDuck = this.ctx.createGain();
    this.musicInput.connect(this.musicDuck);
    this.musicDuck.connect(this.ctx.destination);
    this.musicDuck.connect(this.outputMix);
  }

  setMusicVolume(v: number): void {
    this.musicInput.gain.setTargetAtTime(Math.max(0, Math.min(1.5, v)), this.ctx.currentTime, 0.03);
  }

  /** Lowers the music under speech: fast attack (80 ms), slow release (~0.5 s). */
  duckMusic(level: number): void {
    const target = Math.max(0, Math.min(1, level));
    if (target === this.duckTarget) return;
    const down = target < this.duckTarget;
    this.duckTarget = target;
    this.musicDuck.gain.setTargetAtTime(target, this.ctx.currentTime, down ? 0.08 : 0.5);
  }

  get micActive(): boolean {
    return this.micStream !== null;
  }

  /** Browsers start AudioContexts suspended until a user gesture. Call from click handlers. */
  async resume(): Promise<void> {
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  async startMic(deviceId?: string): Promise<void> {
    this.stopMic();
    await this.resume();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    this.micStream = stream;
    this.micSource = this.ctx.createMediaStreamSource(stream);
    this.micSource.connect(this.micAnalyser.node);
    this.micSource.connect(this.micSend); // never to ctx.destination: avoids feedback
  }

  stopMic(): void {
    this.micSource?.disconnect();
    this.micSource = null;
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
    this.micAnalyser.reset();
  }

  setMicToOutput(on: boolean): void {
    this.micSend.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.02);
  }

  micVisemes(opts: VisemeOptions, dt: number): Readonly<Visemes> {
    return this.micActive ? this.micAnalyser.read(opts, dt) : ZERO_VISEMES;
  }

  speechVisemes(dt: number): Readonly<Visemes> {
    // TTS output is clean, so a fixed gain and low gate work well.
    return this.speechAnalyser.read({ gain: 1.6, gate: 0.004 }, dt);
  }

  /**
   * Fresh clones of the output audio track. Consumers stop their clones when done, which leaves
   * the shared destination track alive for the next recording or broadcast.
   */
  outputAudioTracks(): MediaStreamTrack[] {
    return this.outputMix.stream.getAudioTracks().map((t) => t.clone());
  }

  async listMics(): Promise<MediaDeviceInfo[]> {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audioinput');
  }
}
