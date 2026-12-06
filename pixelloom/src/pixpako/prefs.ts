import { LEVELS } from './core/levels';
import type { MotionProfile } from './input/motion';

export interface BestRun {
  time: number;
  deaths: number;
  jumps: number;
}

export interface PakoPrefs {
  level: string;
  sound: boolean;
  /** Camera control profile: full body or seated. */
  profile: MotionProfile;
  mirror: boolean;
  /** Viewers can play from chat (Twitch commands). */
  chatPlay: boolean;
  /** false = chat-only party: no hero, the camera follows the leading viewer. */
  heroActive: boolean;
  maxPlayers: number;
  rejoinCooldown: number;
  /** Highest level index unlocked (finishing a level unlocks the next). */
  unlocked: number;
  best: Record<string, BestRun>;
  /** Touch: show the zone guide over the game. */
  touchGuide: boolean;
  /** Short phone vibrations on hits and power jumps (touch play). */
  haptics: boolean;
  /** Camera move sensitivity, 0.6 (big moves) .. 1.6 (small moves). */
  sensitivity: number;
  /** Graphics quality: automatic, or fixed. */
  graphics: 'auto' | 'low' | 'medium' | 'high';
  /** Viewer gifts trigger gameplay help (shield, snowstorm), not just alerts. */
  giftEffects: boolean;
  /** Goal bar and top supporters on the game screen. */
  giftOverlay: boolean;
  /** Last gift bridge address. */
  bridgeUrl: string;
  /** Selected game: 'adventure' (the platformer) or an arcade game id. */
  game: string;
}

export const PREF_DEFAULTS: Readonly<PakoPrefs> = Object.freeze({
  level: LEVELS[0]!.id,
  sound: true,
  profile: 'stand',
  mirror: true,
  chatPlay: true,
  heroActive: true,
  maxPlayers: 20,
  rejoinCooldown: 10,
  unlocked: 0,
  best: {},
  touchGuide: true,
  haptics: true,
  sensitivity: 1,
  graphics: 'auto',
  giftEffects: true,
  giftOverlay: true,
  bridgeUrl: '',
  game: 'adventure',
});

const KEY = 'pixpako.prefs.v1';
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Parses stored prefs, keeping only values of the right type and range (tampered storage is ignored). */
export function parsePrefs(raw: unknown): PakoPrefs {
  const p: PakoPrefs = { ...PREF_DEFAULTS, best: {} };
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Record<string, unknown>;
  if (typeof r.level === 'string' && LEVELS.some((l) => l.id === r.level)) p.level = r.level;
  if (typeof r.bridgeUrl === 'string') p.bridgeUrl = r.bridgeUrl.slice(0, 200);
  if (typeof r.game === 'string' && /^[a-z]{2,20}$/.test(r.game)) p.game = r.game;
  for (const k of ['sound', 'mirror', 'chatPlay', 'heroActive', 'touchGuide', 'haptics', 'giftEffects', 'giftOverlay'] as const) if (typeof r[k] === 'boolean') p[k] = r[k] as boolean;
  if (r.profile === 'stand' || r.profile === 'seat') p.profile = r.profile;
  if (typeof r.maxPlayers === 'number' && Number.isFinite(r.maxPlayers)) p.maxPlayers = clamp(Math.round(r.maxPlayers), 1, 50);
  if (typeof r.rejoinCooldown === 'number' && Number.isFinite(r.rejoinCooldown)) p.rejoinCooldown = clamp(r.rejoinCooldown, 0, 120);
  if (typeof r.sensitivity === 'number' && Number.isFinite(r.sensitivity)) p.sensitivity = clamp(r.sensitivity, 0.6, 1.6);
  if (r.graphics === 'auto' || r.graphics === 'low' || r.graphics === 'medium' || r.graphics === 'high') p.graphics = r.graphics;
  if (typeof r.unlocked === 'number' && Number.isFinite(r.unlocked)) p.unlocked = clamp(Math.floor(r.unlocked), 0, LEVELS.length - 1);
  if (r.best && typeof r.best === 'object') {
    for (const [id, v] of Object.entries(r.best as Record<string, unknown>)) {
      const b = v as Partial<BestRun> | null;
      if (!LEVELS.some((l) => l.id === id) || !b) continue;
      if ([b.time, b.deaths, b.jumps].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0))
        p.best[id] = { time: b.time!, deaths: b.deaths!, jumps: b.jumps! };
    }
  }
  return p;
}

/** Is `run` better than `prev`? Faster wins; equal times go to fewer deaths. */
export const isBetterRun = (run: BestRun, prev: BestRun | undefined): boolean =>
  !prev || run.time < prev.time - 1e-6 || (Math.abs(run.time - prev.time) < 1e-6 && run.deaths < prev.deaths);

export class PrefStore {
  value: PakoPrefs;
  constructor(private readonly storage: Storage | null = safeLocalStorage()) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(storage?.getItem(KEY) ?? 'null');
    } catch {
      /* corrupt: defaults */
    }
    this.value = parsePrefs(raw);
  }

  set<K extends keyof PakoPrefs>(key: K, v: PakoPrefs[K]): void {
    this.value[key] = v;
    this.save();
  }

  save(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* quota / private mode */
    }
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** 83.4 -> "1:23.4" */
export function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`;
}
