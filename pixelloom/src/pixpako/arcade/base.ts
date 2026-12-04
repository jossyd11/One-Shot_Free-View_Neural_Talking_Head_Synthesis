import type { GiftResult } from '../../gifts/GiftEngine';
import type { ArcadeEvent, ArcadeGame, ArcadeGameInfo, ArcadeInput, ArcadeSfx, HudModel, RenderModel } from './types';

/** Viewer colours (the same palette as chat racers in the platformer). */
export const TINTS: readonly string[] = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac'];

/** Seeded random numbers (deterministic tests and replays). */
export function rng(seed = 1): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const approach = (v: number, target: number, step: number): number => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/** Viewer names as shown on screen (length-capped; rendering always uses textContent / escaping). */
export const cleanName = (s: string): string => s.trim().replace(/\s+/g, ' ').slice(0, 20) || 'viewer';

/** The first word of a chat message without a leading "!", lower-cased. */
export function command(text: string): { cmd: string; args: string[] } {
  const parts = text.trim().toLowerCase().replace(/^!/, '').split(/\s+/).filter(Boolean);
  return { cmd: parts[0] ?? '', args: parts.slice(1) };
}

/** Per-viewer cooldowns so one person can't flood a game with free commands. */
export class Cooldowns {
  private readonly last = new Map<string, number>();
  constructor(private readonly seconds: number) {}

  /** True (and starts the cooldown) if `user` may act at time `t`. */
  take(user: string, t: number, seconds = this.seconds): boolean {
    const key = user.toLowerCase();
    const prev = this.last.get(key);
    if (prev !== undefined && t - prev < seconds) return false;
    this.last.set(key, t);
    if (this.last.size > 5000) this.last.delete(this.last.keys().next().value!);
    return true;
  }

  clear(): void {
    this.last.clear();
  }
}

/** Points per viewer, for leaderboards. */
export class Scores {
  private readonly map = new Map<string, { name: string; value: number }>();

  add(name: string, v: number): number {
    const key = name.toLowerCase();
    const cur = this.map.get(key) ?? { name, value: 0 };
    cur.value += v;
    cur.name = name;
    this.map.set(key, cur);
    return cur.value;
  }

  get(name: string): number {
    return this.map.get(name.toLowerCase())?.value ?? 0;
  }

  top(n = 5): { name: string; value: number }[] {
    return [...this.map.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)).slice(0, n);
  }

  get size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }
}

/** Shared plumbing for arcade games: time, events and helpers. */
export abstract class BaseGame implements ArcadeGame {
  abstract readonly info: ArcadeGameInfo;
  protected events: ArcadeEvent[] = [];
  /** Seconds since the round started. */
  time = 0;
  running = true;
  protected rand: () => number;

  constructor(seed = Date.now() % 100000) {
    this.rand = rng(seed);
  }

  abstract update(dt: number, input: ArcadeInput): void;
  abstract chat(user: string, text: string, isHost: boolean): boolean;
  abstract gift(r: GiftResult): void;
  abstract render(): RenderModel;
  abstract hud(): HudModel;
  abstract restart(): void;

  drain(): ArcadeEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  protected emit(e: ArcadeEvent): void {
    this.events.push(e);
  }

  protected sfx(name: ArcadeSfx): void {
    this.events.push({ type: 'sfx', name });
  }

  protected popup(x: number, y: number, text: string, tone: 'hit' | 'crit' | 'good' | 'bad' | 'gold' | 'info' = 'hit', z?: number): void {
    this.events.push({ type: 'popup', x, y, z, text, tone });
  }

  protected feed(text: string, gift = false): void {
    this.events.push({ type: 'feed', text, gift });
  }

  protected shake(power: number): void {
    this.events.push({ type: 'shake', power });
  }

  /** Ends the round with a results card. */
  protected finish(title: string, lines: string[], win: boolean): void {
    if (!this.running) return;
    this.running = false;
    this.events.push({ type: 'over', title, lines, win });
    this.events.push({ type: 'sfx', name: win ? 'win' : 'die' });
    if (win) this.events.push({ type: 'burst', x: 0, y: 0, kind: 'fireworks', size: 6, atCamera: true });
  }
}

/** "1:05" */
export const clock = (s: number): string => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
