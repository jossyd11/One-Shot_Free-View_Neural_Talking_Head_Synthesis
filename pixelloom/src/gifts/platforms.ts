import type { IrcMessage } from '../chat/irc';
import type { GiftEvent } from './types';
import { clampCents, twitchSubCents, unitCents, youtubePaidCents, type ValueTable } from './value';

const SUB_PLAN_NAME: Record<string, string> = { '1000': 'Tier 1', '2000': 'Tier 2', '3000': 'Tier 3', Prime: 'Prime' };
const ANON = /^(an)?anonymousgifter$/i;

/**
 * Twitch paid events from the anonymous IRC connection PIXELLOOM already uses (no login needed):
 *  - PRIVMSG with a `bits` tag: a cheer
 *  - USERNOTICE sub / resub / subgift / submysterygift / primepaidupgrade / giftpaidupgrade
 * A "submysterygift" (gift 10 subs to the community) is followed by 10 individual "subgift"
 * notices carrying `msg-param-community-gift-id`; those are skipped so the gift counts once.
 */
export function twitchGift(msg: IrcMessage, v: ValueTable, now = Date.now()): GiftEvent | null {
  const t = msg.tags;
  const id = t.id || `tw-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const login = t.login || msg.prefix?.split('!')[0] || 'someone';
  const user = ANON.test(login) ? 'Anonymous' : t['display-name'] || login;
  const ts = Number(t['tmi-sent-ts']) || now;
  const base = { id, platform: 'twitch' as const, user, userId: t['user-id'] || login, ts };

  if (msg.command === 'PRIVMSG' && t.bits) {
    const bits = Math.max(0, Math.floor(Number(t.bits)));
    if (!bits) return null;
    // The message text contains the cheermotes ("Cheer100 nice!"); strip them for display.
    const text = (msg.params.at(-1) ?? '').replace(/\b[a-z]+\d+\b/gi, '').replace(/\s+/g, ' ').trim();
    return { ...base, kind: 'bits', amount: bits, unit: 'bits', count: 1, cents: clampCents(bits * v.bitCents), label: `${bits} bits`, message: text || undefined };
  }
  if (msg.command !== 'USERNOTICE') return null;

  const kind = t['msg-id'];
  const plan = t['msg-param-sub-plan'] || '1000';
  const planName = SUB_PLAN_NAME[plan] ?? 'Tier 1';
  const message = msg.params.length > 1 ? msg.params.at(-1) : undefined;
  switch (kind) {
    case 'sub':
    case 'resub': {
      const months = Number(t['msg-param-cumulative-months']) || 1;
      return {
        ...base,
        kind: 'sub',
        amount: 1,
        unit: 'subs',
        count: 1,
        cents: twitchSubCents(plan, v),
        label: kind === 'resub' ? `${planName} resub · ${months} months` : `${planName} sub`,
        message,
      };
    }
    case 'subgift':
    case 'anonsubgift': {
      if (t['msg-param-community-gift-id']) return null; // part of a submysterygift, already counted
      const to = t['msg-param-recipient-display-name'] || t['msg-param-recipient-user-name'] || 'a viewer';
      return { ...base, kind: 'gift-sub', amount: 1, unit: 'subs', count: 1, cents: twitchSubCents(plan, v), label: `Gifted a ${planName} sub to ${to}` };
    }
    case 'submysterygift':
    case 'anonsubmysterygift': {
      const n = Math.max(1, Math.min(1000, Number(t['msg-param-mass-gift-count']) || 1));
      return { ...base, kind: 'gift-sub', amount: n, unit: 'subs', count: n, cents: clampCents(n * twitchSubCents(plan, v)), label: `Gifted ${n} ${planName} subs` };
    }
    case 'primepaidupgrade':
    case 'giftpaidupgrade':
    case 'anongiftpaidupgrade':
      return { ...base, kind: 'sub', amount: 1, unit: 'subs', count: 1, cents: twitchSubCents(plan === 'Prime' ? '1000' : plan, v), label: 'Upgraded to a paid sub' };
    default:
      return null;
  }
}

/** The fields of a YouTube liveChatMessage that carry paid events. */
export interface YouTubeChatItem {
  id: string;
  snippet: {
    type: string;
    publishedAt: string;
    displayMessage?: string;
    superChatDetails?: { amountMicros: string; currency: string; amountDisplayString: string; userComment?: string; tier?: number };
    superStickerDetails?: {
      amountMicros: string;
      currency: string;
      amountDisplayString: string;
      tier?: number;
      superStickerMetadata?: { stickerId?: string; altText?: string };
    };
    newSponsorDetails?: { memberLevelName?: string; isUpgrade?: boolean };
    memberMilestoneChatDetails?: { memberLevelName?: string; memberMonth?: number; userComment?: string };
    membershipGiftingDetails?: { giftMembershipsCount?: number; giftMembershipsLevelName?: string };
    giftDetails?: { giftName?: string; jewelsAmount?: number; comboCount?: number; altText?: string };
  };
  authorDetails: { channelId?: string; displayName: string };
}

/**
 * YouTube paid events from liveChatMessages (the same poll as chat): Super Chats, Super Stickers,
 * Jewels gifts, memberships, member milestones and gifted memberships.
 * For Jewels combos YouTube reuses the message id with a growing comboCount; `count` carries the
 * running total and GiftEngine turns repeats into deltas.
 */
export function youtubeGift(item: YouTubeChatItem, v: ValueTable): GiftEvent | null {
  const s = item.snippet;
  const a = item.authorDetails;
  const base = { id: item.id, platform: 'youtube' as const, user: a.displayName, userId: a.channelId || a.displayName, ts: Date.parse(s.publishedAt) || Date.now() };
  switch (s.type) {
    case 'superChatEvent': {
      const d = s.superChatDetails;
      if (!d) return null;
      const cents = youtubePaidCents(Number(d.amountMicros), d.currency, d.tier);
      return { ...base, kind: 'superchat', amount: Number(d.amountMicros) / 1e6, unit: d.currency, count: 1, cents, label: `${d.amountDisplayString} Super Chat`, message: d.userComment || undefined };
    }
    case 'superStickerEvent': {
      const d = s.superStickerDetails;
      if (!d) return null;
      const cents = youtubePaidCents(Number(d.amountMicros), d.currency, d.tier);
      const name = d.superStickerMetadata?.altText;
      return { ...base, kind: 'supersticker', amount: Number(d.amountMicros) / 1e6, unit: d.currency, count: 1, cents, label: `${d.amountDisplayString} Super Sticker`, giftName: name };
    }
    case 'giftEvent': {
      const d = s.giftDetails;
      if (!d) return null;
      const count = Math.max(1, Math.min(10_000, d.comboCount ?? 1));
      const jewels = Math.max(0, d.jewelsAmount ?? 0) * count;
      const name = d.giftName || d.altText || 'Gift';
      return { ...base, kind: 'jewels', amount: jewels, unit: 'jewels', count, cents: clampCents(jewels * v.jewelCents), label: count > 1 ? `${name} x${count}` : name, giftName: name };
    }
    case 'newSponsorEvent': {
      const d = s.newSponsorDetails;
      return { ...base, kind: 'sub', amount: 1, unit: 'members', count: 1, cents: v.membershipCents, label: d?.isUpgrade ? `Upgraded to ${d.memberLevelName ?? 'a higher level'}` : `New member${d?.memberLevelName ? ` · ${d.memberLevelName}` : ''}` };
    }
    case 'memberMilestoneChatEvent': {
      const d = s.memberMilestoneChatDetails;
      return { ...base, kind: 'sub', amount: 1, unit: 'members', count: 1, cents: v.membershipCents, label: `Member for ${d?.memberMonth ?? 1} months`, message: d?.userComment || undefined };
    }
    case 'membershipGiftingEvent': {
      const n = Math.max(1, Math.min(1000, s.membershipGiftingDetails?.giftMembershipsCount ?? 1));
      return { ...base, kind: 'gift-sub', amount: n, unit: 'members', count: n, cents: unitCents('gift-sub', n, v), label: `Gifted ${n} memberships` };
    }
    default:
      return null;
  }
}
