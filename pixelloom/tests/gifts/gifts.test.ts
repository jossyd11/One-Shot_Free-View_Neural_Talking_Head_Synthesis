import { describe, expect, it } from 'vitest';
import { parseIrcLine } from '../../src/chat/irc';
import { alertLabel, AlertQueue } from '../../src/gifts/alerts';
import { parseBridgeMessage, validBridgeUrl } from '../../src/gifts/bridge';
import { GiftEngine, parseTiers } from '../../src/gifts/GiftEngine';
import { twitchGift, youtubeGift, type YouTubeChatItem } from '../../src/gifts/platforms';
import { simulateGift } from '../../src/gifts/simulate';
import type { GiftEvent } from '../../src/gifts/types';
import { DEFAULT_VALUES, formatCents, youtubePaidCents } from '../../src/gifts/value';

const V = DEFAULT_VALUES;
const irc = (line: string) => parseIrcLine(line)!;

class MemStorage {
  data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
}
const store = (): Storage => new MemStorage() as unknown as Storage;

const gift = (o: Partial<GiftEvent> = {}): GiftEvent => ({
  id: `g${Math.random()}`,
  platform: 'twitch',
  kind: 'bits',
  user: 'ana',
  userId: 'ana',
  amount: 100,
  unit: 'bits',
  count: 1,
  cents: 100,
  label: '100 bits',
  ts: 0,
  ...o,
});

describe('Twitch paid events (anonymous IRC)', () => {
  it('reads cheers from the bits tag and strips cheermotes from the message', () => {
    const g = twitchGift(irc('@bits=250;display-name=Ana;id=abc;user-id=7;tmi-sent-ts=1000 :ana!ana@ana.tmi.twitch.tv PRIVMSG #pako :Cheer200 Cheer50 go pako'), V)!;
    expect(g).toMatchObject({ id: 'abc', kind: 'bits', user: 'Ana', amount: 250, cents: 250, label: '250 bits', message: 'go pako', ts: 1000 });
  });

  it('ignores normal chat', () => {
    expect(twitchGift(irc('@id=x :a!a@a PRIVMSG #pako :hello'), V)).toBeNull();
  });

  it('values subs by plan and words resubs', () => {
    const t1 = twitchGift(irc('@msg-id=sub;msg-param-sub-plan=1000;login=bo;display-name=Bo;id=s1 :tmi.twitch.tv USERNOTICE #pako'), V)!;
    expect(t1).toMatchObject({ kind: 'sub', cents: 499, label: 'Tier 1 sub' });
    const t3 = twitchGift(irc('@msg-id=resub;msg-param-sub-plan=3000;msg-param-cumulative-months=12;login=bo;id=s2 :tmi.twitch.tv USERNOTICE #pako :a year!'), V)!;
    expect(t3).toMatchObject({ cents: 2499, label: 'Tier 3 resub · 12 months', message: 'a year!' });
  });

  it('counts a community gift once, not once per recipient', () => {
    const mystery = twitchGift(irc('@msg-id=submysterygift;msg-param-mass-gift-count=5;msg-param-sub-plan=1000;login=cy;id=m1 :tmi.twitch.tv USERNOTICE #pako'), V)!;
    expect(mystery).toMatchObject({ kind: 'gift-sub', count: 5, cents: 5 * 499 });
    const part = twitchGift(irc('@msg-id=subgift;msg-param-community-gift-id=99;msg-param-sub-plan=1000;login=cy;id=m2 :tmi.twitch.tv USERNOTICE #pako'), V);
    expect(part).toBeNull();
    const single = twitchGift(irc('@msg-id=subgift;msg-param-recipient-display-name=Dee;msg-param-sub-plan=2000;login=cy;id=m3 :tmi.twitch.tv USERNOTICE #pako'), V)!;
    expect(single).toMatchObject({ cents: 999, label: 'Gifted a Tier 2 sub to Dee' });
  });

  it('names anonymous gifters', () => {
    const g = twitchGift(irc('@msg-id=submysterygift;msg-param-mass-gift-count=1;login=ananonymousgifter;display-name=AnAnonymousGifter;id=a1 :tmi.twitch.tv USERNOTICE #pako'), V)!;
    expect(g.user).toBe('Anonymous');
  });
});

const yt = (type: string, snippet: Partial<YouTubeChatItem['snippet']>, id = 'y1'): YouTubeChatItem => ({
  id,
  snippet: { type, publishedAt: '2026-12-04T10:00:00Z', ...snippet },
  authorDetails: { channelId: 'UC1', displayName: 'Eve' },
});

describe('YouTube paid events', () => {
  it('values USD Super Chats exactly and other currencies by tier', () => {
    expect(youtubePaidCents(5_000_000, 'USD', 3)).toBe(500);
    expect(youtubePaidCents(800_000_000, 'JPY', 4)).toBe(1000);
    const g = youtubeGift(yt('superChatEvent', { superChatDetails: { amountMicros: '2000000', currency: 'USD', amountDisplayString: '$2.00', userComment: 'hi', tier: 2 } }), V)!;
    expect(g).toMatchObject({ kind: 'superchat', cents: 200, label: '$2.00 Super Chat', message: 'hi', user: 'Eve', userId: 'UC1' });
  });

  it('reads Super Stickers, Jewels gifts, memberships and gifted memberships', () => {
    expect(youtubeGift(yt('superStickerEvent', { superStickerDetails: { amountMicros: '1000000', currency: 'USD', amountDisplayString: '$1.00', tier: 1, superStickerMetadata: { altText: 'Dancing cat' } } }), V)).toMatchObject({ kind: 'supersticker', cents: 100, giftName: 'Dancing cat' });
    expect(youtubeGift(yt('giftEvent', { giftDetails: { giftName: 'Snowman', jewelsAmount: 10, comboCount: 3 } }), V)).toMatchObject({ kind: 'jewels', amount: 30, count: 3, cents: 30, label: 'Snowman x3' });
    expect(youtubeGift(yt('newSponsorEvent', { newSponsorDetails: { memberLevelName: 'Elves' } }), V)).toMatchObject({ kind: 'sub', cents: 499, label: 'New member · Elves' });
    expect(youtubeGift(yt('membershipGiftingEvent', { membershipGiftingDetails: { giftMembershipsCount: 10 } }), V)).toMatchObject({ kind: 'gift-sub', count: 10, cents: 4990 });
    expect(youtubeGift(yt('textMessageEvent', { displayMessage: 'hey' }), V)).toBeNull();
  });
});

describe('gift bridge (TikTok, Facebook, donation tools)', () => {
  it('accepts the PIXELLOOM format for gifts and chat', () => {
    const r = parseBridgeMessage(JSON.stringify({ type: 'gift', platform: 'tiktok', kind: 'coins', user: 'tia', amount: 30, count: 3, giftName: 'Rose' }), V);
    expect(r && 'gift' in r && r.gift).toMatchObject({ platform: 'tiktok', kind: 'coins', cents: 30, label: 'Rose x3' });
    const tip = parseBridgeMessage(JSON.stringify({ type: 'gift', kind: 'donation', user: 'ben', usd: 5, message: 'for cocoa' }), V);
    expect(tip && 'gift' in tip && tip.gift).toMatchObject({ platform: 'other', cents: 500, label: '$5.00 tip', message: 'for cocoa' });
    const fb = parseBridgeMessage(JSON.stringify({ type: 'gift', platform: 'facebook', kind: 'stars', user: 'fay', amount: 200 }), V);
    expect(fb && 'gift' in fb && fb.gift).toMatchObject({ cents: 200, label: '200 stars' });
    const c = parseBridgeMessage(JSON.stringify({ type: 'chat', platform: 'tiktok', user: 'tia', text: 'join' }), V);
    expect(c && 'chat' in c && c.chat).toMatchObject({ platform: 'bridge', user: 'tia', text: 'join' });
  });

  it('accepts TikTok-Live-Connector events and counts streaks once, when they end', () => {
    const tap = { event: 'gift', data: { uniqueId: 'tia', nickname: 'Tia', giftName: 'Rose', diamondCount: 1, repeatCount: 4, repeatEnd: false, giftType: 1, msgId: 'm1' } };
    expect(parseBridgeMessage(JSON.stringify(tap), V)).toBeNull();
    const end = parseBridgeMessage(JSON.stringify({ ...tap, data: { ...tap.data, repeatCount: 5, repeatEnd: true } }), V);
    expect(end && 'gift' in end && end.gift).toMatchObject({ user: 'Tia', amount: 5, count: 5, cents: 5, label: 'Rose x5' });
    const lion = parseBridgeMessage(JSON.stringify({ event: 'gift', data: { uniqueId: 'big', giftName: 'Lion', diamondCount: 29999, repeatCount: 1, giftType: 2 } }), V);
    expect(lion && 'gift' in lion && lion.gift.cents).toBe(29999);
  });

  it('rejects junk, oversized messages and absurd amounts', () => {
    expect(parseBridgeMessage('not json', V)).toBeNull();
    expect(parseBridgeMessage('x'.repeat(20000), V)).toBeNull();
    expect(parseBridgeMessage(JSON.stringify({ type: 'gift', user: '', usd: 5 }), V)).toBeNull();
    const huge = parseBridgeMessage(JSON.stringify({ type: 'gift', user: 'x', usd: 1e12 }), V);
    expect(huge && 'gift' in huge && huge.gift.cents).toBe(1_000_000);
  });

  it('only connects to local tools or encrypted addresses', () => {
    expect(validBridgeUrl('ws://localhost:21213')).toBeTruthy();
    expect(validBridgeUrl('ws://127.0.0.1:8080/x')).toBeTruthy();
    expect(validBridgeUrl('wss://bridge.example.com')).toBeTruthy();
    expect(validBridgeUrl('ws://evil.example.com')).toBeNull();
    expect(validBridgeUrl('http://localhost')).toBeNull();
  });
});

describe('GiftEngine', () => {
  it('sorts gifts into tiers', () => {
    const e = new GiftEngine(store());
    expect(e.tierFor(1).tier.id).toBe('snowflake');
    expect(e.tierFor(499).tier.id).toBe('snowball');
    expect(e.tierFor(500).tier.id).toBe('present');
    expect(e.tierFor(1_000_000).tier.id).toBe('avalanche');
  });

  it('totals gifts, fills the goal once, and ranks supporters', () => {
    const e = new GiftEngine(store());
    e.setGoal({ targetCents: 1000, label: 'New mic' });
    const results = [gift({ cents: 600 }), gift({ user: 'bo', userId: 'bo', cents: 300 }), gift({ cents: 200 }), gift({ cents: 50 })].map((g) => e.ingest(g)!);
    expect(results.map((r) => r.goalReached)).toEqual([false, false, true, false]);
    expect(e.totalCents).toBe(1150);
    expect(e.goalProgress).toMatchObject({ label: 'New mic', fraction: 1, reached: 1 });
    expect(e.top().map((s) => [s.user, s.cents])).toEqual([
      ['ana', 850],
      ['bo', 300],
    ]);
  });

  it('drops duplicates and counts only the growth of a YouTube combo', () => {
    const e = new GiftEngine(store());
    const g = gift({ id: 'combo', platform: 'youtube', kind: 'jewels', amount: 10, count: 1, cents: 10 });
    expect(e.ingest(g)).not.toBeNull();
    expect(e.ingest(g)).toBeNull();
    const grown = e.ingest({ ...g, amount: 30, count: 3, cents: 30 })!;
    expect(grown.gift).toMatchObject({ count: 2, cents: 20 });
    expect(e.totalCents).toBe(30);
  });

  it('runs test gifts through effects without counting them', () => {
    const e = new GiftEngine(store());
    let heard = 0;
    e.onGift(() => heard++);
    const r = e.ingest(simulateGift('tiktok', 500, e.values))!;
    expect(r.tier.id).toBe('present');
    expect(heard).toBe(1);
    expect(e.totalCents).toBe(0);
    expect(e.top()).toEqual([]);
  });

  it('keeps the session across reloads and starts fresh on demand', () => {
    const s = store();
    const a = new GiftEngine(s);
    a.ingest(gift({ cents: 700 }));
    const b = new GiftEngine(s);
    expect(b.totalCents).toBe(700);
    expect(b.top()[0]?.user).toBe('ana');
    b.newSession();
    expect(new GiftEngine(s).totalCents).toBe(0);
  });

  it('validates tiers and ignores tampered storage', () => {
    expect(parseTiers([{ name: 'Big', minCents: 1000 }, { name: 'Small', minCents: 5 }, { name: 'Dup', minCents: 5 }, { name: 'Bad', minCents: 'x' }]).map((t) => [t.name, t.minCents])).toEqual([
      ['Small', 5],
      ['Big', 1000],
    ]);
    expect(parseTiers('nope')).toHaveLength(5);
    const s = store();
    s.setItem('pixelloom.gifts.session.v1', JSON.stringify({ totalCents: 'lots', supporters: [{ key: 1 }, { key: 'k', user: 'u', cents: 5, platform: 'twitch' }] }));
    const e = new GiftEngine(s);
    expect(e.totalCents).toBe(0);
    expect(e.top()).toHaveLength(1);
  });

  it('formats money', () => {
    expect(formatCents(5)).toBe('$0.05');
    expect(formatCents(123456)).toBe('$1,235');
  });
});

describe('alert queue', () => {
  const e = new GiftEngine(store());
  const res = (cents: number, user = 'ana', label = 'Lion') => e.ingest(gift({ cents, user, userId: user, label, test: true }))!;

  it('keeps small gifts out of the banner queue', () => {
    const q = new AlertQueue();
    expect(q.push(res(50), 0)).toBe(false);
    expect(q.update(0)).toBeNull();
  });

  it('shows one banner at a time, biggest waiting first, and merges combos', () => {
    const q = new AlertQueue();
    q.push(res(600, 'a', 'Gift'), 0);
    expect(q.update(0)?.result.gift.user).toBe('a');
    q.push(res(600, 'b', 'Gift'), 100);
    q.push(res(20000, 'c', 'Lion'), 200);
    q.push(res(600, 'a', 'Gift'), 300); // merges into a's banner
    expect(q.current?.combo).toBe(2);
    expect(q.update(1000)?.result.gift.user).toBe('a');
    expect(q.update(20000)?.result.gift.user).toBe('c');
    expect(q.update(40000)?.result.gift.user).toBe('b');
    expect(q.update(60000)).toBeNull();
  });

  it('labels merged gifts by units for named gifts and by repeats otherwise', () => {
    const q = new AlertQueue();
    const rose = (n: number) => e.ingest(gift({ cents: 600, count: n, kind: 'coins', giftName: 'Rose', label: `Rose x${n}`, user: 'tia', test: true }))!;
    q.push(rose(5), 0);
    q.push(rose(7), 100);
    expect(alertLabel(q.update(100)!)).toBe('Rose x12');
    const q2 = new AlertQueue();
    const subs = () => e.ingest(gift({ cents: 2000, count: 4, kind: 'gift-sub', label: 'Gifted 4 Tier 1 subs', user: 'sam', test: true }))!;
    q2.push(subs(), 0);
    q2.push(subs(), 100);
    expect(alertLabel(q2.update(100)!)).toBe('Gifted 4 Tier 1 subs ×2');
  });
});

describe('bridge connection', () => {
  it('connects, turns messages into gifts and chat, and reconnects after a drop', async () => {
    const { BridgeSource } = await import('../../src/gifts/bridge');
    const sockets: FakeWs[] = [];
    class FakeWs {
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(readonly url: string) {
        sockets.push(this);
      }
      close(): void {
        this.onclose?.();
      }
    }
    const g = globalThis as unknown as { WebSocket: unknown };
    const real = g.WebSocket;
    g.WebSocket = FakeWs;
    try {
      const gifts: GiftEvent[] = [];
      const chats: string[] = [];
      const states: string[] = [];
      const src = new BridgeSource('ws://localhost:21213', { onMessage: (m) => chats.push(m.text), onState: (s) => states.push(s), onGift: (x) => gifts.push(x) }, () => V);
      src.connect();
      sockets[0]!.onopen?.();
      sockets[0]!.onmessage?.({ data: JSON.stringify({ type: 'gift', platform: 'tiktok', kind: 'coins', user: 'tia', amount: 99 }) });
      sockets[0]!.onmessage?.({ data: JSON.stringify({ type: 'chat', user: 'tia', text: 'r 5' }) });
      sockets[0]!.onmessage?.({ data: '{broken' });
      expect(gifts.map((x) => x.cents)).toEqual([99]);
      expect(chats).toEqual(['r 5']);
      sockets[0]!.onclose?.();
      expect(states).toContain('connecting');
      src.disconnect();
      expect(states.at(-1)).toBe('idle');
      const bad = new BridgeSource('ws://example.com', { onMessage: () => {}, onState: (s) => states.push(s) }, () => V);
      bad.connect();
      expect(states.at(-1)).toBe('error');
    } finally {
      g.WebSocket = real;
    }
  });
});
