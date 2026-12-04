import type { GiftKind } from './types';

/**
 * How much each platform unit is worth, in US cents of viewer spend. These are rough defaults that
 * streamers can edit (prices vary by country, bundle size and over time); they only need to be
 * close enough for tiers and goals to feel fair across platforms.
 */
export interface ValueTable {
  /** Twitch: a cheered bit. */
  bitCents: number;
  /** Twitch sub tiers and YouTube memberships. */
  subTier1Cents: number;
  subTier2Cents: number;
  subTier3Cents: number;
  /** Twitch Prime sub (free to the viewer, still paid to the streamer). */
  subPrimeCents: number;
  membershipCents: number;
  /** YouTube Jewels (per Jewel). */
  jewelCents: number;
  /** TikTok coins (per coin). */
  coinCents: number;
  /** Facebook Stars (per Star). */
  starCents: number;
}

export const DEFAULT_VALUES: Readonly<ValueTable> = Object.freeze({
  bitCents: 1,
  subTier1Cents: 499,
  subTier2Cents: 999,
  subTier3Cents: 2499,
  subPrimeCents: 499,
  membershipCents: 499,
  jewelCents: 1,
  coinCents: 1,
  starCents: 1,
});

/** One event can't be worth more than this (guards against a misconfigured bridge). */
export const MAX_EVENT_CENTS = 1_000_000;

export const clampCents = (c: number): number => (Number.isFinite(c) ? Math.max(0, Math.min(MAX_EVENT_CENTS, Math.round(c))) : 0);

/**
 * YouTube Super Chat / Super Sticker tiers by minimum USD amount (tier 1 is the lowest). Used for
 * non-USD purchases, so we don't need exchange rates: the tier already reflects the amount.
 */
const YT_TIER_MIN_USD = [0, 1, 2, 5, 10, 20, 50, 100, 200, 300, 400, 500];

/** Value of a YouTube paid message in cents: exact for USD, from the tier otherwise. */
export function youtubePaidCents(amountMicros: number, currency: string, tier: number | undefined): number {
  if (currency === 'USD' && Number.isFinite(amountMicros)) return clampCents(amountMicros / 10_000);
  const t = Math.max(1, Math.min(YT_TIER_MIN_USD.length - 1, Math.round(tier ?? 1)));
  return clampCents(YT_TIER_MIN_USD[t]! * 100);
}

export function twitchSubCents(plan: string, v: ValueTable): number {
  switch (plan) {
    case '2000':
      return v.subTier2Cents;
    case '3000':
      return v.subTier3Cents;
    case 'Prime':
      return v.subPrimeCents;
    default:
      return v.subTier1Cents;
  }
}

/** Value for bridge events that only give an amount in a platform unit. */
export function unitCents(kind: GiftKind, amount: number, v: ValueTable): number {
  switch (kind) {
    case 'bits':
      return clampCents(amount * v.bitCents);
    case 'coins':
      return clampCents(amount * v.coinCents);
    case 'stars':
      return clampCents(amount * v.starCents);
    case 'jewels':
      return clampCents(amount * v.jewelCents);
    case 'sub':
    case 'gift-sub':
      return clampCents(amount * v.membershipCents);
    default:
      return clampCents(amount * 100); // donations, super chats: amount is in dollars
  }
}

/** "$5.00", "$0.35", "$1,200" */
export function formatCents(c: number): string {
  const d = c / 100;
  return d >= 1000 ? `$${Math.round(d).toLocaleString('en-US')}` : `$${d.toFixed(2)}`;
}

/** Parses streamer input for value fields, keeping the default when invalid. */
export function parseValueTable(raw: unknown): ValueTable {
  const out: ValueTable = { ...DEFAULT_VALUES };
  if (!raw || typeof raw !== 'object') return out;
  for (const k of Object.keys(DEFAULT_VALUES) as (keyof ValueTable)[]) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100_000) out[k] = v;
  }
  return out;
}
