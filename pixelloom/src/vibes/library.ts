import type { GestureName } from '../avatar/Avatar';
import type { EmotionName } from '../tracking/types';
import { tr } from '../i18n';

export type DanceStyle = 'auto' | 'hype' | 'groove' | 'chill' | 'disco';
export type VibeDance = 'follow' | 'always' | 'never';

export interface VibeReaction {
  style: DanceStyle;
  /** Multiplies the Dance Studio intensity (0.3..1.5). */
  intensity: number;
  dance: VibeDance;
  gesture: GestureName | 'none';
  emotion: EmotionName | 'none';
  /** Said (or captioned) once per song when the vibe starts. Empty = silent. */
  line: string;
}

export interface Vibe {
  id: string;
  name: string;
  reaction: VibeReaction;
}

/** trackId -> 1 (yes, this vibe) / 0 (no). Unlabelled tracks are simply absent. */
export type Labels = Record<string, 0 | 1>;

export const STYLES: readonly DanceStyle[] = ['auto', 'hype', 'groove', 'chill', 'disco'];
const GESTURES: readonly (GestureName | 'none')[] = ['none', 'wave', 'cheer', 'clap'];
const EMOTIONS: readonly (EmotionName | 'none')[] = ['none', 'happy', 'surprised', 'relaxed', 'sad', 'angry'];
const DANCE: readonly VibeDance[] = ['follow', 'always', 'never'];

export const PRESETS: readonly { name: string; reaction: VibeReaction }[] = [
  { name: tr('My jam'), reaction: { style: 'hype', intensity: 1.2, dance: 'always', gesture: 'cheer', emotion: 'happy', line: tr('Oh, this is my jam!') } },
  { name: tr('Hype'), reaction: { style: 'hype', intensity: 1.3, dance: 'always', gesture: 'clap', emotion: 'surprised', line: '' } },
  { name: tr('Chill'), reaction: { style: 'chill', intensity: 0.6, dance: 'follow', gesture: 'none', emotion: 'relaxed', line: '' } },
  { name: tr('Not for dancing'), reaction: { style: 'auto', intensity: 1, dance: 'never', gesture: 'none', emotion: 'none', line: '' } },
];

const pick = <T>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const num = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

export function sanitizeReaction(r: Partial<VibeReaction> | undefined): VibeReaction {
  return {
    style: pick(r?.style, STYLES, 'auto'),
    intensity: num(r?.intensity, 0.3, 1.5, 1),
    dance: pick(r?.dance, DANCE, 'follow'),
    gesture: pick(r?.gesture, GESTURES, 'none'),
    emotion: pick(r?.emotion, EMOTIONS, 'none'),
    line: typeof r?.line === 'string' ? r.line.slice(0, 120) : '',
  };
}

const MAX_VIBES = 8;

/** Vibe definitions and per-song labels, persisted in localStorage (no audio, no embeddings). */
export class VibeLibrary {
  private vibes: Vibe[] = [];
  private labels: Record<string, Labels> = {};

  constructor(
    private readonly storage: Storage | null,
    private readonly key = 'pixelloom.vibes.v1',
  ) {
    try {
      const raw = JSON.parse(storage?.getItem(key) ?? '{}') as { vibes?: unknown; labels?: unknown };
      if (Array.isArray(raw.vibes)) {
        for (const v of raw.vibes.slice(0, MAX_VIBES) as Partial<Vibe>[]) {
          if (typeof v?.id !== 'string' || typeof v.name !== 'string') continue;
          this.vibes.push({ id: v.id.slice(0, 64), name: v.name.trim().slice(0, 32) || tr('Vibe'), reaction: sanitizeReaction(v.reaction) });
        }
      }
      if (raw.labels && typeof raw.labels === 'object') {
        for (const v of this.vibes) {
          const l = (raw.labels as Record<string, unknown>)[v.id];
          const clean: Labels = {};
          if (l && typeof l === 'object') for (const [t, y] of Object.entries(l)) if (y === 0 || y === 1) clean[t] = y;
          this.labels[v.id] = clean;
        }
      }
    } catch {
      /* corrupt storage: start empty */
    }
  }

  list(): Vibe[] {
    return this.vibes.map((v) => ({ ...v, reaction: { ...v.reaction } }));
  }

  get(id: string): Vibe | undefined {
    return this.vibes.find((v) => v.id === id);
  }

  add(name: string, reaction?: Partial<VibeReaction>): Vibe | null {
    if (this.vibes.length >= MAX_VIBES) return null;
    const v: Vibe = {
      id: `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim().slice(0, 32) || tr('Vibe'),
      reaction: sanitizeReaction(reaction),
    };
    this.vibes.push(v);
    this.labels[v.id] = {};
    this.save();
    return v;
  }

  update(id: string, patch: { name?: string; reaction?: Partial<VibeReaction> }): void {
    const v = this.vibes.find((x) => x.id === id);
    if (!v) return;
    if (patch.name !== undefined) v.name = patch.name.trim().slice(0, 32) || v.name;
    if (patch.reaction) v.reaction = sanitizeReaction({ ...v.reaction, ...patch.reaction });
    this.save();
  }

  remove(id: string): void {
    this.vibes = this.vibes.filter((v) => v.id !== id);
    delete this.labels[id];
    this.save();
  }

  labelsFor(id: string): Labels {
    return { ...(this.labels[id] ?? {}) };
  }

  /** Sets yes (1) / no (0) for a song, or clears it (null). */
  label(vibeId: string, trackId: string, y: 0 | 1 | null): void {
    if (!this.labels[vibeId]) return;
    if (y === null) delete this.labels[vibeId]![trackId];
    else this.labels[vibeId]![trackId] = y;
    this.save();
  }

  /** Drop labels for songs that were deleted from the playlist. */
  forgetTrack(trackId: string): void {
    for (const l of Object.values(this.labels)) delete l[trackId];
    this.save();
  }

  private save(): void {
    try {
      this.storage?.setItem(this.key, JSON.stringify({ vibes: this.vibes, labels: this.labels }));
    } catch {
      /* quota: labels are small, ignore */
    }
  }
}
