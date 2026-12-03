import type { BrainState } from '../llm/StreamerBrain';
import type { ChatMessage, ChatPlatform, ConnectionState } from '../chat/types';
import type { WhipState } from '../output/WhipPublisher';
import type { TrackMeta } from '../music/MusicStore';
import type { Tier } from '../music/analysis';
import type { VibesSnapshot } from '../vibes/VibeController';
import type { Vibe } from '../vibes/library';
import type { BodyStatus } from '../body/BodyController';
import type { Landmark } from '../body/types';

export interface StudioEvents {
  camera: { running: boolean };
  mic: { running: boolean };
  recording: { on: boolean };
  outputWindow: { open: boolean };
  whip: { state: WhipState; detail?: string };
  brain: { state: BrainState; detail?: string };
  chat: { msg: ChatMessage; queued: boolean };
  chatState: { platform: ChatPlatform; state: ConnectionState; detail?: string };
  speaking: { text: string | null };
  speechError: { message: string };
  stats: { fps: number; trackFps: number; face: boolean; blendshapes: Record<string, number>; micLevel: number; recSeconds: number };
  /** progress: 0..1, or null when unknown. */
  loading: { text: string | null; progress?: number | null };
  avatar: { id: string; label: string; capabilities: import('../avatar/Avatar').AvatarCapabilities | null };
  avatarError: { id: string; message: string };
  library: { tracks: TrackMeta[] };
  music: { playing: boolean; track: TrackMeta | null; duration: number };
  musicJob: { id: string; text: string | null };
  musicError: { message: string };
  beat: { index: number; beatInBar: number; bpm: number; energy: number; tier: Tier; position: number; duration: number };
  dance: { active: boolean };
  vibes: VibesSnapshot;
  vibeJob: { text: string | null; progress?: number };
  vibeActive: { vibe: Vibe | null };
  bodyStatus: { status: BodyStatus; parts: { arms: number; hands: number; legs: number; torso: boolean } };
  bodyFrame: { image: Landmark[]; hands: Landmark[][]; mirror: boolean };
}

type Handler<T> = (payload: T) => void;

/** Minimal typed pub/sub so UI panels stay decoupled from services. */
export class Emitter<E extends object> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => set!.delete(fn as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    this.handlers.get(type)?.forEach((fn) => {
      try {
        (fn as Handler<E[K]>)(payload);
      } catch (err) {
        console.error(`[pixelloom] ${String(type)} handler failed`, err);
      }
    });
  }
}
