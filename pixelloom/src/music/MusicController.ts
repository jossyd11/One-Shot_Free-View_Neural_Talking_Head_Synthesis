import type { AudioEngine } from '../audio/AudioEngine';
import type { Emitter, StudioEvents } from '../app/events';
import type { SettingsStore } from '../app/settings';
import { danceAt, hash, IDLE_POSE, type DancePose, type DanceState } from '../dance/choreographer';
import { analyzeBuffer, decodeAudio, MAX_MUSIC_BYTES } from './analyzeAudio';
import { MusicPlayer } from './MusicPlayer';
import { MusicStore, type TrackMeta } from './MusicStore';
import { cleanName, duckLevel, isAudioFile, nextIndex, shouldDance, sortTracks } from './playlist';
import type { DanceStyle, VibeDance } from '../vibes/library';
import { tr } from '../i18n';

/** What the active vibe asks of the dance (set by the Vibes controller). */
export interface DanceReaction {
  style: DanceStyle;
  intensity: number;
  dance: VibeDance;
}

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `t-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const seedOf = (id: string): number => hash(...Array.from(id, (c) => c.charCodeAt(0)));

/**
 * Dance Studio's music side: a playlist of uploaded songs (stored in this browser), an analysis
 * queue, playback, ducking under the AI voice, and the beat-synced dance pose for each frame.
 */
export class MusicController {
  readonly player: MusicPlayer;
  private readonly db = new MusicStore();
  private tracks: TrackMeta[] = [];
  private currentId: string | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private queue: Promise<void> = Promise.resolve();
  private weight = 0;
  private lastPose: DancePose = IDLE_POSE;
  private lastBeat = Number.NaN;
  private override: boolean | null = null; // chat / dock override for the current song
  /** Active vibe's reaction, if any. */
  reaction: () => DanceReaction | null = () => null;

  constructor(
    private readonly audio: AudioEngine,
    private readonly settings: SettingsStore,
    private readonly events: Emitter<StudioEvents>,
  ) {
    this.player = new MusicPlayer(audio, () => this.onEnded());
    audio.setMusicVolume(settings.value.musicVolume);
    settings.subscribe((s, key) => {
      if (key === 'musicVolume') audio.setMusicVolume(s.musicVolume);
      if (key === 'musicSort') this.emitLibrary();
    });
  }

  get list(): TrackMeta[] {
    return sortTracks(this.tracks, this.settings.value.musicSort);
  }

  get current(): TrackMeta | null {
    return this.tracks.find((t) => t.id === this.currentId) ?? null;
  }

  get dancing(): boolean {
    return this.weight > 0.5;
  }

  async init(): Promise<void> {
    if (!MusicStore.supported) return;
    try {
      this.tracks = await this.db.list();
      this.emitLibrary();
      for (const t of this.tracks) if (t.status === 'pending') this.enqueueAnalysis(t);
    } catch (err) {
      this.error(err);
    }
  }

  // ---------------------------------------------------------------- library

  async addFiles(files: Iterable<File>): Promise<number> {
    let added = 0;
    for (const f of files) {
      if (!isAudioFile(f)) {
        this.error(new Error(`${f.name} isn't an audio file.`));
        continue;
      }
      if (f.size > MAX_MUSIC_BYTES) {
        this.error(new Error(`${f.name} is over 80 MB.`));
        continue;
      }
      const meta: TrackMeta = {
        id: newId(), name: cleanName(f.name), size: f.size, type: f.type, addedAt: Date.now(),
        duration: 0, analysis: null, status: 'pending',
      };
      try {
        await this.db.add(meta, f);
      } catch (err) {
        this.error(err);
        continue;
      }
      this.tracks.push(meta);
      added++;
      this.emitLibrary();
      this.enqueueAnalysis(meta);
    }
    // Ask the browser not to evict the library under storage pressure (best effort).
    if (added) void navigator.storage?.persist?.().catch(() => undefined);
    return added;
  }

  async remove(id: string): Promise<void> {
    if (id === this.currentId) {
      this.player.setBuffer(null);
      this.currentId = null;
      this.emitState();
    }
    this.buffers.delete(id);
    this.tracks = this.tracks.filter((t) => t.id !== id);
    this.emitLibrary();
    await this.db.remove(id).catch((err) => this.error(err));
  }

  private enqueueAnalysis(meta: TrackMeta): void {
    this.queue = this.queue.then(() => this.analyze(meta.id)).catch(() => undefined);
  }

  private async analyze(id: string): Promise<void> {
    const meta = this.tracks.find((t) => t.id === id);
    if (!meta) return; // removed meanwhile
    this.events.emit('musicJob', { id, text: tr('Analysing {name}…', { name: meta.name }) });
    try {
      const buffer = await this.decode(id);
      const analysis = await analyzeBuffer(buffer);
      const updated: TrackMeta = { ...meta, duration: buffer.duration, analysis, status: 'ready', error: undefined };
      if (!this.tracks.some((t) => t.id === id)) return;
      this.replace(updated);
      await this.db.update(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.replace({ ...meta, status: 'error', error: msg });
      await this.db.update({ ...meta, status: 'error', error: msg }).catch(() => undefined);
      this.error(new Error(`${meta.name}: ${msg}`));
    } finally {
      this.events.emit('musicJob', { id, text: null });
      this.emitLibrary();
    }
  }

  private replace(meta: TrackMeta): void {
    this.tracks = this.tracks.map((t) => (t.id === meta.id ? meta : t));
    if (meta.id === this.currentId) this.emitState();
  }

  /** Decoded audio for a track (shared with the Vibes embedder). */
  decodeTrack(id: string): Promise<AudioBuffer> {
    return this.decode(id);
  }

  private async decode(id: string): Promise<AudioBuffer> {
    const cached = this.buffers.get(id);
    if (cached) return cached;
    const blob = await this.db.blob(id);
    if (!blob) throw new Error('The audio for this track is missing from browser storage.');
    const buffer = await decodeAudio(this.audio.ctx, await blob.arrayBuffer());
    // Keep only the current track and one other decoded (songs are ~10 MB each in memory/min).
    this.buffers.set(id, buffer);
    for (const k of [...this.buffers.keys()]) if (this.buffers.size > 2 && k !== id && k !== this.currentId) this.buffers.delete(k);
    return buffer;
  }

  // ---------------------------------------------------------------- transport

  async play(id?: string): Promise<void> {
    const target = id ?? this.currentId ?? this.list[0]?.id;
    if (!target) return;
    try {
      if (target !== this.currentId || !this.player.loaded) {
        this.player.setBuffer(await this.decode(target));
        this.currentId = target;
        this.override = null;
        this.lastBeat = Number.NaN;
      }
      await this.player.play();
    } catch (err) {
      this.error(err);
    }
    this.emitState();
  }

  pause(): void {
    this.player.pause();
    this.emitState();
  }

  toggle(): Promise<void> | void {
    return this.player.playing ? this.pause() : this.play();
  }

  async step(dir: 1 | -1): Promise<void> {
    const list = this.list;
    const i = nextIndex(list.length, Math.max(-1, list.findIndex((t) => t.id === this.currentId)), dir);
    if (i >= 0) await this.play(list[i]!.id);
  }

  seek(t: number): void {
    this.player.seek(t);
    this.lastBeat = Number.NaN;
    this.emitState();
  }

  /** Dock button / !dance: force dancing on or off for the current song. */
  setDanceOverride(on: boolean | null): void {
    this.override = on;
    this.events.emit('dance', { active: this.wantDance() });
  }

  private onEnded(): void {
    this.emitState();
    if (this.settings.value.musicAutoNext && this.tracks.length > 0) void this.step(1);
  }

  // ---------------------------------------------------------------- per frame

  private wantDance(): boolean {
    const s = this.settings.value;
    const a = this.current?.analysis;
    if (!a || !this.player.playing) return false;
    if (this.override !== null) return this.override;
    const r = this.reaction();
    if (r?.dance === 'always') return true;
    if (r?.dance === 'never') return false;
    return shouldDance({ mode: s.danceMode, playing: true, danceability: a.danceability, threshold: s.danceThreshold });
  }

  /** Called every frame: updates ducking and returns the dance blend for the avatar. */
  frame(dt: number, aiSpeaking: boolean): DanceState | null {
    const s = this.settings.value;
    this.audio.duckMusic(duckLevel({ enabled: s.duckMusic, level: s.duckLevel, aiSpeaking }));

    const a = this.current?.analysis;
    const target = this.wantDance() ? 1 : 0;
    const was = this.dancing;
    // ~0.4 s fade in, ~0.7 s fade out.
    this.weight += (target - this.weight) * (1 - Math.exp(-(target > this.weight ? 6 : 3.5) * dt));
    if (Math.abs(this.weight - target) < 1e-3) this.weight = target;
    if (was !== this.dancing) this.events.emit('dance', { active: this.dancing });

    if (a && this.player.playing) {
      const r = this.reaction();
      const { pose, beat } = danceAt(a, this.player.audiblePosition, {
        intensity: s.danceIntensity * (r?.intensity ?? 1),
        seed: seedOf(this.currentId ?? ''),
        style: r?.style ?? 'auto',
      });
      this.lastPose = pose;
      if (beat.index !== this.lastBeat) {
        this.lastBeat = beat.index;
        this.events.emit('beat', {
          index: beat.index, beatInBar: beat.beatInBar, bpm: a.bpm, energy: beat.energy,
          tier: beat.section?.tier ?? 'mid', position: this.player.position, duration: this.player.duration,
        });
      }
    } else if (this.weight > 0) {
      // Paused or stopped: settle back toward rest while fading out.
      this.lastPose = { ...this.lastPose, pulse: 0, accent: 0, bounce: 0, dip: 0, nod: 0 };
    }
    return this.weight > 0 ? { pose: this.lastPose, weight: this.weight } : null;
  }

  /** One line for the AI co-host's system prompt, so it can react to the music. */
  nowPlayingContext(): string | null {
    const t = this.current;
    if (!t || !this.player.playing) return null;
    const name = t.name.replace(/["\n\r]/g, ' ').slice(0, 80);
    const a = t.analysis;
    const desc = a ? ` (${Math.round(a.bpm)} BPM, ${a.mood.toLowerCase()}, ${this.dancing ? 'you are dancing to it' : 'not dancing'})` : '';
    return `Music now playing on stream: "${name}"${desc}. Mention it only if it fits the conversation.`;
  }

  // ---------------------------------------------------------------- events

  private emitLibrary(): void {
    this.events.emit('library', { tracks: this.list });
  }

  private emitState(): void {
    this.events.emit('music', { playing: this.player.playing, track: this.current, duration: this.player.duration });
  }

  private error(err: unknown): void {
    this.events.emit('musicError', { message: err instanceof Error ? err.message : String(err) });
  }
}
