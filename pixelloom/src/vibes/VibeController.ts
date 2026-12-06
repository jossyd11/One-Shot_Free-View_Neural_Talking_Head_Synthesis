import type { Emitter, StudioEvents } from '../app/events';
import type { SettingsStore } from '../app/settings';
import type { DanceReaction, MusicController } from '../music/MusicController';
import type { TrackMeta } from '../music/MusicStore';
import { deserialize, predict, predictSong, type Model } from './classifier';
import { embedSong, EMBED_MODEL_ID } from './embedder';
import { EmbeddingStore } from './EmbeddingStore';
import type { SongEmbedding } from './features';
import { PRESETS, VibeLibrary, type Vibe, type VibeReaction } from './library';
import { activeVibe, probAt } from './timeline';
import { MIN_SONGS_PER_CLASS, trainAll, type TrainJob, type TrainResult, type TrainSong } from './training';
import { tr } from '../i18n';

export interface VibeStatus {
  vibe: Vibe;
  yes: number;
  no: number;
  ready: boolean;
  /** Leave-one-song-out accuracy, when there are enough songs to measure it. */
  accuracy: number | null;
  /** What's missing before the vibe can be detected, in plain words ('' when ready). */
  need: string;
}

export interface VibesSnapshot {
  enabled: boolean;
  vibes: VibeStatus[];
  /** trackId -> vibeId -> song-level probability. */
  predictions: Record<string, Record<string, number>>;
  teaching: string | null;
  embedded: number;
  total: number;
}

type Predictions = Map<string, Map<string, { song: number; clips: number[] }>>;

let trainSeq = 0;

/**
 * Vibes: MJ-Cat-Core's "a cat that dances to MJ" mechanic, generalised. The streamer marks songs
 * yes/no for each vibe; PIXELLOOM embeds every song's 10 s clips with YAMNet, trains a small
 * per-vibe classifier in a worker, detects vibes in every song (live, clip by clip), and makes
 * the avatar react: dance style, intensity, dancing on/off, a gesture, an emotion, a line.
 */
export class VibeController {
  readonly lib: VibeLibrary;
  private readonly db = new EmbeddingStore();
  private readonly embeddings = new Map<string, SongEmbedding>();
  private models = new Map<string, Model>();
  private results = new Map<string, TrainResult>();
  private preds: Predictions = new Map();
  private tracks: TrackMeta[] = [];
  private embedding = false;
  private loaded = false;
  private trainTimer: ReturnType<typeof setTimeout> | null = null;
  private worker: Worker | null = null;
  private active: string | null = null;
  private activeTrack: string | null = null;
  private reacted = new Set<string>();
  teaching: string | null = null;

  constructor(
    private readonly music: MusicController,
    private readonly settings: SettingsStore,
    private readonly events: Emitter<StudioEvents>,
    private readonly onReact: (vibe: Vibe) => void,
    storage: Storage | null,
  ) {
    this.lib = new VibeLibrary(storage);
    music.reaction = () => this.danceReaction();
    events.on('library', ({ tracks }) => {
      const gone = this.tracks.filter((t) => !tracks.some((n) => n.id === t.id));
      this.tracks = tracks;
      for (const t of gone) void this.forget(t.id);
      this.pump();
      this.emit();
    });
    settings.subscribe((s, key) => {
      if (key === 'vibesEnabled') {
        if (!s.vibesEnabled) this.setActive(null);
        this.pump();
        this.emit();
      }
    });
  }

  get enabled(): boolean {
    return this.settings.value.vibesEnabled;
  }

  async init(): Promise<void> {
    try {
      if (EmbeddingStore.supported) for (const e of await this.db.all()) if (e.model === EMBED_MODEL_ID) this.embeddings.set(e.trackId, e);
    } catch {
      /* storage unavailable: embeddings are recomputed */
    }
    this.loaded = true;
    this.scheduleTrain(0);
    this.pump();
  }

  // ---------------------------------------------------------------- vibe CRUD + labels

  addVibe(presetIndex?: number): Vibe | null {
    const p = presetIndex !== undefined ? PRESETS[presetIndex] : undefined;
    const v = this.lib.add(p?.name ?? tr('New vibe'), p?.reaction);
    if (v) this.teaching = v.id;
    this.emit();
    return v;
  }

  updateVibe(id: string, patch: { name?: string; reaction?: Partial<VibeReaction> }): void {
    this.lib.update(id, patch);
    this.emit();
  }

  removeVibe(id: string): void {
    this.lib.remove(id);
    if (this.teaching === id) this.teaching = null;
    if (this.active === id) this.setActive(null);
    this.scheduleTrain();
    this.emit();
  }

  setTeaching(id: string | null): void {
    this.teaching = id;
    this.emit();
  }

  label(vibeId: string, trackId: string, y: 0 | 1 | null): void {
    this.lib.label(vibeId, trackId, y);
    this.scheduleTrain();
    this.emit();
  }

  private async forget(trackId: string): Promise<void> {
    this.embeddings.delete(trackId);
    this.preds.delete(trackId);
    this.lib.forgetTrack(trackId);
    await this.db.remove(trackId).catch(() => undefined);
    this.scheduleTrain();
  }

  // ---------------------------------------------------------------- embedding queue

  /** Embeds analysed songs that don't have embeddings yet, one at a time. */
  private pump(): void {
    if (!this.loaded || !this.enabled || this.embedding) return;
    const next = this.tracks.find((t) => t.status === 'ready' && !this.embeddings.has(t.id));
    if (!next) return;
    this.embedding = true;
    void this.embedOne(next).finally(() => {
      this.embedding = false;
      this.pump();
    });
  }

  private async embedOne(t: TrackMeta): Promise<void> {
    const done = this.embeddings.size;
    const total = this.tracks.filter((x) => x.status === 'ready').length;
    this.events.emit('vibeJob', { text: tr("Listening to {name} ({n}/{total})…", { name: t.name, n: done + 1, total }), progress: 0 });
    try {
      const buffer = await this.music.decodeTrack(t.id);
      const e = await embedSong(buffer, t.id, (i, n) =>
        this.events.emit('vibeJob', { text: tr("Listening to {name} ({n}/{total})…", { name: t.name, n: done + 1, total }), progress: i / Math.max(1, n) }),
      );
      if (!this.tracks.some((x) => x.id === t.id)) return; // removed meanwhile
      this.embeddings.set(t.id, e);
      await this.db.put(e).catch(() => undefined);
      this.predictTrack(t.id);
      this.scheduleTrain();
    } catch (err) {
      this.events.emit('musicError', {
        message: tr("Vibes couldn't analyse {name}: {v}", { name: t.name, v: err instanceof Error ? err.message : String(err) }),
      });
      // Don't retry forever on a broken file or offline model: mark it with an empty embedding.
      this.embeddings.set(t.id, { trackId: t.id, model: 'failed', dim: 0, clips: [] });
    } finally {
      this.events.emit('vibeJob', { text: null });
      this.emit();
    }
  }

  // ---------------------------------------------------------------- training + prediction

  private scheduleTrain(delay = 350): void {
    if (this.trainTimer) clearTimeout(this.trainTimer);
    this.trainTimer = setTimeout(() => void this.trainNow(), delay);
  }

  private async trainNow(): Promise<void> {
    const vibes = this.lib.list();
    const jobs: TrainJob[] = vibes.map((v) => ({ vibeId: v.id, labels: this.lib.labelsFor(v.id) }));
    const labelled = new Set(jobs.flatMap((j) => Object.keys(j.labels)));
    const songs: TrainSong[] = [...labelled]
      .map((id) => this.embeddings.get(id))
      .filter((e): e is SongEmbedding => !!e && e.clips.length > 0)
      .map((e) => ({ trackId: e.trackId, clips: e.clips.map((c) => c.vector) }));
    let results: TrainResult[];
    try {
      results = await this.runTraining(songs, jobs);
    } catch {
      results = trainAll(songs, jobs);
    }
    this.results = new Map(results.map((r) => [r.vibeId, r]));
    this.models = new Map(results.filter((r) => r.model).map((r) => [r.vibeId, deserialize(r.model!)]));
    this.preds = new Map();
    for (const id of this.embeddings.keys()) this.predictTrack(id);
    this.emit();
  }

  private runTraining(songs: TrainSong[], jobs: TrainJob[]): Promise<TrainResult[]> {
    if (typeof Worker === 'undefined') return Promise.resolve(trainAll(songs, jobs));
    this.worker ??= new Worker(new URL('./vibe.worker.ts', import.meta.url), { type: 'module' });
    const id = ++trainSeq;
    const w = this.worker;
    return new Promise((resolve, reject) => {
      const onMsg = (e: MessageEvent<{ id: number; results?: TrainResult[]; error?: string }>): void => {
        if (e.data.id !== id) return;
        w.removeEventListener('message', onMsg);
        if (e.data.results) resolve(e.data.results);
        else reject(new Error(e.data.error ?? tr('Training failed')));
      };
      w.addEventListener('message', onMsg);
      w.postMessage({ id, songs, jobs });
    });
  }

  private predictTrack(trackId: string): void {
    const e = this.embeddings.get(trackId);
    if (!e?.clips.length) return;
    const per = new Map<string, { song: number; clips: number[] }>();
    for (const [vibeId, m] of this.models) {
      per.set(vibeId, { song: predictSong(m, e.clips.map((c) => c.vector)), clips: e.clips.map((c) => predict(m, c.vector)) });
    }
    this.preds.set(trackId, per);
  }

  // ---------------------------------------------------------------- runtime

  /** Call every frame with the current playback state. */
  frame(trackId: string | null, t: number, playing: boolean): void {
    if (!this.enabled || !playing || !trackId) {
      if (!playing && this.active) this.setActive(null);
      return;
    }
    if (trackId !== this.activeTrack) {
      // New song: clear the previous song's vibe (and tell the UI) before detecting again.
      this.setActive(null);
      this.activeTrack = trackId;
    }
    const p = this.preds.get(trackId);
    const e = this.embeddings.get(trackId);
    if (!p || !e) return this.setActive(null);
    const probs = new Map<string, number>();
    const times = { starts: e.clips.map((c) => c.start), ends: e.clips.map((c) => c.end) };
    for (const [vibeId, v] of p) {
      probs.set(vibeId, this.settings.value.vibeMode === 'song' ? v.song : probAt(times, v.clips, t));
    }
    this.setActive(activeVibe(probs, this.active));
  }

  private setActive(id: string | null): void {
    if (id === this.active) return;
    this.active = id;
    const vibe = id ? this.lib.get(id) ?? null : null;
    this.events.emit('vibeActive', { vibe });
    if (vibe && this.activeTrack) {
      const key = `${this.activeTrack}:${vibe.id}`;
      if (!this.reacted.has(key)) {
        this.reacted.add(key);
        this.onReact(vibe);
      }
    }
  }

  get activeVibe(): Vibe | null {
    return this.active ? this.lib.get(this.active) ?? null : null;
  }

  private danceReaction(): DanceReaction | null {
    const v = this.activeVibe;
    return v ? { style: v.reaction.style, intensity: v.reaction.intensity, dance: v.reaction.dance } : null;
  }

  /** For the AI co-host's system prompt. */
  context(): string | null {
    const v = this.activeVibe;
    return v ? `The current song's vibe (as taught by the streamer): ${v.name.replace(/["\n\r]/g, ' ')}.` : null;
  }

  // ---------------------------------------------------------------- UI snapshot

  snapshot(): VibesSnapshot {
    const vibes = this.lib.list().map((vibe): VibeStatus => {
      const labels = this.lib.labelsFor(vibe.id);
      const r = this.results.get(vibe.id);
      const yesMarked = Object.values(labels).filter((y) => y === 1).length;
      const yes = r?.yes ?? yesMarked;
      const no = r?.no ?? Object.values(labels).length - yesMarked;
      const ready = this.models.has(vibe.id);
      const missing = (n: number, what: string): string => (n > 0 ? `${n} more "${what}" song${n === 1 ? '' : 's'}` : '');
      const need = ready
        ? ''
        : [missing(MIN_SONGS_PER_CLASS - yes, 'yes'), missing(MIN_SONGS_PER_CLASS - no, 'no')].filter(Boolean).join(' and ') ||
          'songs to finish listening';
      return { vibe, yes, no, ready, accuracy: r?.accuracy ?? null, need };
    });
    const predictions: VibesSnapshot['predictions'] = {};
    for (const [t, per] of this.preds) predictions[t] = Object.fromEntries([...per].map(([v, p]) => [v, p.song]));
    const ready = this.tracks.filter((t) => t.status === 'ready');
    return {
      enabled: this.enabled,
      vibes,
      predictions,
      teaching: this.teaching,
      embedded: ready.filter((t) => this.embeddings.get(t.id)?.clips.length).length,
      total: ready.length,
    };
  }

  private emit(): void {
    this.events.emit('vibes', this.snapshot());
  }
}
