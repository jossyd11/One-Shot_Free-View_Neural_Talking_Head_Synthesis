import type { GiftEvent, GiftPlatform } from './types';
import { clampCents, twitchSubCents, type ValueTable } from './value';

const NAMES = ['snowbunny', 'Pako_Fan', 'jinglejess', 'frostbyte', 'elfie99', 'cocoa_kid', 'yeti_ted', 'mittens', 'sleighqueen', 'NorthPoleNed'];
let seq = 0;

/**
 * A realistic test gift for a platform at roughly `cents` of value, worded the way that platform
 * words it. Always flagged `test`, so it never counts towards totals.
 */
export function simulateGift(platform: GiftPlatform, cents: number, v: ValueTable, user?: string): GiftEvent {
  const name = user ?? NAMES[seq % NAMES.length]!;
  const base = { id: `test-${Date.now()}-${seq++}`, platform, user: name, userId: name, ts: Date.now(), test: true, count: 1 };
  switch (platform) {
    case 'twitch': {
      if (cents >= 2000) {
        const n = Math.max(1, Math.round(cents / v.subTier1Cents));
        return { ...base, kind: 'gift-sub', amount: n, unit: 'subs', count: n, cents: clampCents(n * twitchSubCents('1000', v)), label: `Gifted ${n} Tier 1 subs` };
      }
      if (cents >= 400 && cents < 600) return { ...base, kind: 'sub', amount: 1, unit: 'subs', cents: v.subTier1Cents, label: 'Tier 1 sub' };
      const bits = Math.max(1, Math.round(cents / Math.max(0.01, v.bitCents)));
      return { ...base, kind: 'bits', amount: bits, unit: 'bits', cents: clampCents(bits * v.bitCents), label: `${bits} bits`, message: 'Go Pako!' };
    }
    case 'youtube': {
      if (cents < 200) {
        const jewels = Math.max(1, Math.round(cents / Math.max(0.01, v.jewelCents)));
        return { ...base, kind: 'jewels', amount: jewels, unit: 'jewels', cents: clampCents(jewels * v.jewelCents), label: 'Snowman gift', giftName: 'Snowman' };
      }
      const usd = (cents / 100).toFixed(2);
      return { ...base, kind: 'superchat', amount: cents / 100, unit: 'USD', cents: clampCents(cents), label: `$${usd} Super Chat`, message: 'Merry Pakomas!' };
    }
    case 'tiktok': {
      const coins = Math.max(1, Math.round(cents / Math.max(0.01, v.coinCents)));
      const gift = coins >= 1000 ? 'Lion' : coins >= 100 ? 'Confetti' : coins >= 10 ? 'Finger Heart' : 'Rose';
      return { ...base, kind: 'coins', amount: coins, unit: 'coins', cents: clampCents(coins * v.coinCents), label: gift, giftName: gift };
    }
    case 'facebook': {
      const stars = Math.max(1, Math.round(cents / Math.max(0.01, v.starCents)));
      return { ...base, kind: 'stars', amount: stars, unit: 'stars', cents: clampCents(stars * v.starCents), label: `${stars} Stars` };
    }
    default:
      return { ...base, kind: 'donation', amount: cents / 100, unit: 'USD', cents: clampCents(cents), label: `$${(cents / 100).toFixed(2)} tip` };
  }
}
