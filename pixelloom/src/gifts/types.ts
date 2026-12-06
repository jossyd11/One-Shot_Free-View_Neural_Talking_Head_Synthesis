/** Where a paid event came from. TikTok, Facebook and donation tools arrive through the bridge. */
export type GiftPlatform = 'twitch' | 'youtube' | 'tiktok' | 'facebook' | 'other';

/** What kind of support it was, so values and alerts can be worded correctly. */
export type GiftKind =
  | 'bits' // Twitch cheer
  | 'sub' // Twitch sub / resub, YouTube membership or milestone
  | 'gift-sub' // gifted subs / memberships (count = how many)
  | 'superchat' // YouTube Super Chat
  | 'supersticker' // YouTube Super Sticker
  | 'jewels' // YouTube Jewels gift
  | 'coins' // TikTok gift (coins)
  | 'stars' // Facebook Stars
  | 'donation' // tips from donation tools via the bridge
  | 'other';

/**
 * One paid event, normalised across platforms. `cents` is the approximate value in US cents of
 * what the viewer spent, which is what tiers, goals and leaderboards use, so one tier list works on
 * every platform. Platform-specific amounts stay in `amount` + `unit` for display.
 */
export interface GiftEvent {
  /** Unique per event (platform ids are reused for YouTube gift combos; see GiftEngine). */
  id: string;
  platform: GiftPlatform;
  kind: GiftKind;
  /** Display name of the supporter. */
  user: string;
  /** Stable id when the platform provides one (used for leaderboards). */
  userId?: string;
  /** The platform's own amount (100 bits, 5.00 USD, 30 coins...). */
  amount: number;
  /** Unit for `amount`: 'bits', 'USD', 'jewels', 'coins', 'stars', 'subs'... */
  unit: string;
  /** Repeat count (gift combos, gifted sub count). Already included in `amount` and `cents`. */
  count: number;
  /** Approximate value in US cents (see value.ts). */
  cents: number;
  /** Human label such as "100 bits", "$5.00 Super Chat", "Rose x5". */
  label: string;
  /** The supporter's message, if any (untrusted text: always render as text). */
  message?: string;
  /** Gift / sticker name, if any. */
  giftName?: string;
  /** Epoch ms. */
  ts: number;
  /** Simulated from the test panel: triggers effects but never counts towards totals. */
  test?: boolean;
}
