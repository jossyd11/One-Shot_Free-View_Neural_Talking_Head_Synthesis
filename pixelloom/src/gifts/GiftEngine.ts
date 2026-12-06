import type { GiftEvent, GiftPlatform } from './types';
import { DEFAULT_VALUES, parseValueTable, type ValueTable } from './value';
import { tr } from '../i18n';

/** A value band. Games react per tier, so one setup works for every game and platform. */
export interface GiftTier {
  id: string;
  name: string;
  /** Minimum value in US cents. */
  minCents: number;
}

export const DEFAULT_TIERS: readonly GiftTier[] = Object.freeze([
  { id: 'snowflake', name: tr('Snowflake'), minCents: 1 },
  { id: 'snowball', name: tr('Snowball'), minCents: 100 },
  { id: 'present', name: tr('Present'), minCents: 500 },
  { id: 'blizzard', name: tr('Blizzard'), minCents: 2000 },
  { id: 'avalanche', name: tr('Avalanche'), minCents: 10000 },
]);

export interface GiftGoal {
  label: string;
  targetCents: number;
}

export interface Supporter {
  key: string;
  user: string;
  platform: GiftPlatform;
  cents: number;
  events: number;
  last: number;
}

/** What games and overlays receive for each accepted gift. */
export interface GiftResult {
  gift: GiftEvent;
  tier: GiftTier;
  /** 0-based index into the tier list (higher = bigger). */
  tierIndex: number;
  /** True the moment this gift fills the goal. */
  goalReached: boolean;
}

export interface GiftConfig {
  tiers: GiftTier[];
  goal: GiftGoal;
  values: ValueTable;
}

interface Session {
  startedAt: number;
  totalCents: number;
  events: number;
  goalCents: number;
  goalsReached: number;
  supporters: Supporter[];
}

const CONFIG_KEY = 'pixelloom.gifts.v1';
const SESSION_KEY = 'pixelloom.gifts.session.v1';
const MAX_SUPPORTERS = 500;
const MAX_SEEN = 2000;

export const DEFAULT_GOAL: Readonly<GiftGoal> = Object.freeze({ label: tr('Stream goal'), targetCents: 5000 });

/** Validates tiers from storage or the settings form: sorted, unique, sane names and values. */
export function parseTiers(raw: unknown): GiftTier[] {
  if (!Array.isArray(raw)) return DEFAULT_TIERS.map((t) => ({ ...t }));
  const tiers = raw
    .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
    .map((t, i) => ({
      id: typeof t.id === 'string' && /^[\w-]{1,24}$/.test(t.id) ? t.id : `tier${i + 1}`,
      name: typeof t.name === 'string' && t.name.trim() ? t.name.trim().slice(0, 24) : tr("Tier {n}", { n: i + 1 }),
      minCents: typeof t.minCents === 'number' && Number.isFinite(t.minCents) ? Math.max(1, Math.round(t.minCents)) : NaN,
    }))
    .filter((t) => Number.isFinite(t.minCents))
    .sort((a, b) => a.minCents - b.minCents)
    .filter((t, i, all) => i === 0 || t.minCents > all[i - 1]!.minCents)
    .slice(0, 8);
  return tiers.length ? tiers : DEFAULT_TIERS.map((t) => ({ ...t }));
}

function parseGoal(raw: unknown): GiftGoal {
  const g = raw as Partial<GiftGoal> | null;
  return {
    label: typeof g?.label === 'string' && g.label.trim() ? g.label.trim().slice(0, 40) : DEFAULT_GOAL.label,
    targetCents: typeof g?.targetCents === 'number' && g.targetCents >= 100 && g.targetCents <= 100_000_000 ? Math.round(g.targetCents) : DEFAULT_GOAL.targetCents,
  };
}

const emptySession = (now: number): Session => ({ startedAt: now, totalCents: 0, events: 0, goalCents: 0, goalsReached: 0, supporters: [] });

const PLATFORM_SET = new Set<GiftPlatform>(['twitch', 'youtube', 'tiktok', 'facebook', 'other']);
const okNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Reads a saved session, dropping anything malformed. */
function parseSession(raw: unknown, now: number): Session {
  const r = raw as Partial<Session> | null;
  if (!r || typeof r !== 'object') return emptySession(now);
  const s = emptySession(okNum(r.startedAt) ? r.startedAt : now);
  if (okNum(r.totalCents)) s.totalCents = Math.round(r.totalCents);
  if (okNum(r.events)) s.events = Math.round(r.events);
  if (okNum(r.goalCents)) s.goalCents = Math.round(r.goalCents);
  if (okNum(r.goalsReached)) s.goalsReached = Math.round(r.goalsReached);
  if (Array.isArray(r.supporters)) {
    s.supporters = r.supporters
      .filter((x): x is Supporter => !!x && typeof x.key === 'string' && typeof x.user === 'string' && okNum(x.cents) && PLATFORM_SET.has(x.platform))
      .slice(0, MAX_SUPPORTERS)
      .map((x) => ({ key: x.key.slice(0, 120), user: x.user.slice(0, 40), platform: x.platform, cents: Math.round(x.cents), events: okNum(x.events) ? x.events : 1, last: okNum(x.last) ? x.last : 0 }));
  }
  return s;
}

const supporterKey = (g: GiftEvent): string => `${g.platform}:${(g.userId || g.user).toLowerCase()}`;

/**
 * The Gift Engine: one place where paid events from every platform arrive, are valued, de-duplicated,
 * sorted into tiers, counted towards the goal and the supporter board, and handed to the current game.
 *
 * Simulated (test) gifts run through the same path so effects can be rehearsed, but never change
 * totals, the goal or the leaderboard, so a stream never shows fake support.
 */
export class GiftEngine {
  config: GiftConfig;
  private session: Session;
  /** id -> highest count seen (YouTube reuses one id while a Jewels combo grows). */
  private readonly seen = new Map<string, number>();
  private readonly listeners = new Set<(r: GiftResult) => void>();
  private readonly changeListeners = new Set<() => void>();
  readonly recent: GiftResult[] = [];

  constructor(
    private readonly storage: Storage | null = safeLocalStorage(),
    private readonly now: () => number = Date.now,
  ) {
    const cfg = read(storage, CONFIG_KEY) as Partial<Record<keyof GiftConfig, unknown>> | null;
    this.config = { tiers: parseTiers(cfg?.tiers), goal: parseGoal(cfg?.goal), values: parseValueTable(cfg?.values) };
    this.session = parseSession(read(storage, SESSION_KEY), now());
  }

  get values(): ValueTable {
    return this.config.values;
  }

  get totalCents(): number {
    return this.session.totalCents;
  }

  get eventCount(): number {
    return this.session.events;
  }

  get startedAt(): number {
    return this.session.startedAt;
  }

  /** Goal progress 0..1 (stays at 1 once reached until the goal is changed or reset). */
  get goalProgress(): { label: string; cents: number; targetCents: number; fraction: number; reached: number } {
    const { goal } = this.config;
    const cents = this.session.goalCents;
    return { label: goal.label, cents, targetCents: goal.targetCents, fraction: Math.min(1, cents / goal.targetCents), reached: this.session.goalsReached };
  }

  tierFor(cents: number): { tier: GiftTier; index: number } {
    const tiers = this.config.tiers;
    let index = 0;
    for (let i = 0; i < tiers.length; i++) if (cents >= tiers[i]!.minCents) index = i;
    return { tier: tiers[index]!, index };
  }

  /**
   * Accepts a gift. Returns null for duplicates or zero-value events.
   * Repeated YouTube combo ids only count the increase.
   */
  ingest(g: GiftEvent): GiftResult | null {
    let gift = g;
    const prev = this.seen.get(g.id);
    if (prev !== undefined) {
      if (g.count <= prev) return null;
      const share = (g.count - prev) / g.count;
      gift = { ...g, count: g.count - prev, amount: g.amount * share, cents: Math.round(g.cents * share) };
    }
    this.seen.set(g.id, Math.max(prev ?? 0, g.count));
    if (this.seen.size > MAX_SEEN) this.seen.delete(this.seen.keys().next().value!);
    if (gift.cents <= 0) return null;

    const { tier, index } = this.tierFor(gift.cents);
    let goalReached = false;
    if (!gift.test) {
      const s = this.session;
      s.totalCents += gift.cents;
      s.events++;
      const before = s.goalCents;
      s.goalCents += gift.cents;
      if (before < this.config.goal.targetCents && s.goalCents >= this.config.goal.targetCents) {
        goalReached = true;
        s.goalsReached++;
      }
      const key = supporterKey(gift);
      let sup = s.supporters.find((x) => x.key === key);
      if (!sup) {
        sup = { key, user: gift.user, platform: gift.platform, cents: 0, events: 0, last: 0 };
        s.supporters.push(sup);
      }
      sup.user = gift.user;
      sup.cents += gift.cents;
      sup.events++;
      sup.last = this.now();
      if (s.supporters.length > MAX_SUPPORTERS) {
        s.supporters.sort((a, b) => b.cents - a.cents);
        s.supporters.length = MAX_SUPPORTERS;
      }
      this.saveSession();
    }
    const result: GiftResult = { gift, tier, tierIndex: index, goalReached };
    this.recent.unshift(result);
    if (this.recent.length > 50) this.recent.length = 50;
    this.listeners.forEach((l) => l(result));
    this.changed();
    return result;
  }

  /** Top supporters this stream, biggest first. */
  top(n = 5): Supporter[] {
    return [...this.session.supporters].sort((a, b) => b.cents - a.cents || a.last - b.last).slice(0, n);
  }

  onGift(fn: (r: GiftResult) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Totals, goal or settings changed (for re-rendering panels). */
  onChange(fn: () => void): () => void {
    this.changeListeners.add(fn);
    return () => this.changeListeners.delete(fn);
  }

  /** Start a new stream: clears totals, goal progress and the leaderboard. */
  newSession(): void {
    this.session = emptySession(this.now());
    this.recent.length = 0;
    this.saveSession();
    this.changed();
  }

  setTiers(tiers: unknown): void {
    this.config.tiers = parseTiers(tiers);
    this.saveConfig();
  }

  /** Changing the goal restarts its progress. */
  setGoal(goal: Partial<GiftGoal>): void {
    this.config.goal = parseGoal({ ...this.config.goal, ...goal });
    this.session.goalCents = 0;
    this.saveConfig();
    this.saveSession();
  }

  setValues(values: Partial<ValueTable>): void {
    this.config.values = parseValueTable({ ...this.config.values, ...values });
    this.saveConfig();
  }

  resetValues(): void {
    this.config.values = { ...DEFAULT_VALUES };
    this.saveConfig();
  }

  private changed(): void {
    this.changeListeners.forEach((l) => l());
  }

  private saveConfig(): void {
    write(this.storage, CONFIG_KEY, this.config);
    this.changed();
  }

  private saveSession(): void {
    write(this.storage, SESSION_KEY, this.session);
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function read(storage: Storage | null, key: string): unknown {
  try {
    return JSON.parse(storage?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function write(storage: Storage | null, key: string, value: unknown): void {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    /* quota / private mode */
  }
}
