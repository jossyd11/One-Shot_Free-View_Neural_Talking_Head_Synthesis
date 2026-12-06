import type { ChatMessage, ChatSource, ChatSourceEvents, ConnectionState } from '../chat/types';
import type { GiftEvent, GiftKind, GiftPlatform } from './types';
import { clampCents, unitCents, type ValueTable } from './value';
import { tr } from '../i18n';

/**
 * The gift bridge: a WebSocket that local tools push events into. It is how TikTok LIVE (which
 * has no public gift API), Facebook Stars and donation services reach PIXELLOOM, through a tool
 * the streamer chooses and runs, for example a small TikTok-Live-Connector script.
 *
 * Two message shapes are accepted (JSON, one event per message):
 *
 * 1. PIXELLOOM format
 *    { "type": "gift", "platform": "tiktok", "kind": "coins", "user": "ana", "amount": 30,
 *      "count": 5, "giftName": "Rose", "message": "hi", "id": "abc" }
 *    { "type": "gift", "platform": "other", "kind": "donation", "user": "ben", "usd": 5 }
 *    { "type": "chat", "platform": "tiktok", "user": "ana", "text": "join" }
 *
 * 2. TikTok-Live-Connector events, forwarded as { "event": "gift" | "chat", "data": {...} }.
 *    Streakable gifts (giftType 1) count once, when the streak ends (repeatEnd).
 */
export type BridgeMessage = { gift: GiftEvent } | { chat: ChatMessage } | null;

const PLATFORMS: GiftPlatform[] = ['twitch', 'youtube', 'tiktok', 'facebook', 'other'];
const KINDS: GiftKind[] = ['bits', 'sub', 'gift-sub', 'superchat', 'supersticker', 'jewels', 'coins', 'stars', 'donation', 'other'];
const UNIT: Partial<Record<GiftKind, string>> = { bits: 'bits', coins: 'coins', stars: 'stars', jewels: 'jewels', sub: 'subs', 'gift-sub': 'subs' };

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);

let seq = 0;
const newId = (p: string): string => `${p}-${Date.now()}-${seq++}`;

function chat(user: string, text: string, id?: string): ChatMessage | null {
  if (!user || !text) return null;
  return {
    id: id || newId('bridge-chat'),
    platform: 'bridge',
    user,
    color: null,
    text: text.slice(0, 300),
    ts: Date.now(),
    isMod: false,
    isSub: false,
    isHost: false,
  };
}

/** Parses one bridge message. Unknown or malformed messages return null (never throw). */
export function parseBridgeMessage(raw: string, v: ValueTable): BridgeMessage {
  if (raw.length > 16_384) return null;
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;

  // TikTok-Live-Connector shape.
  if (typeof m.event === 'string' && m.data && typeof m.data === 'object') {
    const d = m.data as Record<string, unknown>;
    const user = str(d.nickname, 40) || str(d.uniqueId, 40);
    if (m.event === 'chat') {
      const c = chat(user, str(d.comment, 300), str(d.msgId, 80));
      return c ? { chat: c } : null;
    }
    if (m.event !== 'gift') return null;
    // Streak gifts send an update per tap; only the final one counts.
    if (num(d.giftType) === 1 && d.repeatEnd !== true && d.repeatEnd !== 1) return null;
    const count = Math.max(1, Math.min(100_000, Math.floor(num(d.repeatCount)) || 1));
    const each = Math.max(0, num(d.diamondCount) || 0);
    const coins = each * count;
    const name = str(d.giftName, 40) || 'Gift';
    if (!user) return null;
    return {
      gift: {
        id: str(d.msgId, 80) || newId('tiktok'),
        platform: 'tiktok',
        kind: 'coins',
        user,
        userId: str(d.uniqueId, 40) || user,
        amount: coins,
        unit: 'coins',
        count,
        cents: clampCents(coins * v.coinCents),
        label: count > 1 ? `${name} x${count}` : name,
        giftName: name,
        ts: Date.now(),
      },
    };
  }

  // PIXELLOOM shape.
  const platform = (PLATFORMS as string[]).includes(str(m.platform, 20)) ? (str(m.platform, 20) as GiftPlatform) : 'other';
  const user = str(m.user, 40);
  if (m.type === 'chat') {
    const c = chat(user, str(m.text, 300), str(m.id, 80));
    return c ? { chat: c } : null;
  }
  if (m.type !== 'gift' || !user) return null;
  const kind = (KINDS as string[]).includes(str(m.kind, 20)) ? (str(m.kind, 20) as GiftKind) : 'other';
  const count = Math.max(1, Math.min(100_000, Math.floor(num(m.count)) || 1));
  const usd = num(m.usd);
  const amount = Math.max(0, num(m.amount) || 0);
  const cents = Number.isFinite(usd) ? clampCents(usd * 100) : unitCents(kind, amount, v);
  if (!cents && !amount) return null;
  const giftName = str(m.giftName, 40) || undefined;
  const unit = Number.isFinite(usd) ? 'USD' : UNIT[kind] ?? 'USD';
  const label =
    str(m.label, 60) ||
    (giftName ? (count > 1 ? `${giftName} x${count}` : giftName) : unit === 'USD' ? `$${(cents / 100).toFixed(2)} ${kind === 'donation' ? 'tip' : 'gift'}` : `${amount} ${unit}`);
  return {
    gift: {
      id: str(m.id, 80) || newId(platform),
      platform,
      kind,
      user,
      userId: str(m.userId, 80) || user,
      amount: Number.isFinite(usd) ? usd : amount,
      unit,
      count,
      cents,
      label,
      message: str(m.message, 200) || undefined,
      giftName,
      ts: Date.now(),
    },
  };
}

/** Only local tools (ws://localhost) or encrypted remote ones (wss://) are allowed. */
export function validBridgeUrl(input: string): string | null {
  try {
    const u = new URL(input.trim());
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
    if (u.protocol === 'wss:' || (u.protocol === 'ws:' && local)) return u.toString();
  } catch {
    /* invalid */
  }
  return null;
}

/** WebSocket client for the bridge, with automatic reconnect. */
export class BridgeSource implements ChatSource {
  readonly platform = 'bridge' as const;
  private ws: WebSocket | null = null;
  private _state: ConnectionState = 'idle';
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private wanted = false;

  constructor(
    private readonly url: string,
    private readonly events: ChatSourceEvents,
    private readonly values: () => ValueTable,
  ) {}

  get state(): ConnectionState {
    return this._state;
  }

  private set(s: ConnectionState, d?: string): void {
    this._state = s;
    this.events.onState(s, d);
  }

  connect(): void {
    const url = validBridgeUrl(this.url);
    if (!url) return this.set('error', tr('Use ws://localhost:PORT for a tool on this computer, or a wss:// address.'));
    this.wanted = true;
    this.open(url);
  }

  private open(url: string): void {
    this.set('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      this.set('error', err instanceof Error ? err.message : tr('Could not open the bridge.'));
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.set('connected', 'bridge');
    };
    ws.onmessage = (e: MessageEvent) => {
      if (typeof e.data !== 'string') return;
      const r = parseBridgeMessage(e.data, this.values());
      if (r && 'gift' in r) this.events.onGift?.(r.gift);
      else if (r && 'chat' in r) this.events.onMessage(r.chat);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!this.wanted) return this.set('idle');
      const delay = Math.min(30_000, 1000 * 2 ** this.retry++);
      this.set('connecting', tr('Bridge offline. Retrying in {s}s…', { s: Math.round(delay / 1000) }));
      this.timer = setTimeout(() => this.open(url), delay);
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  disconnect(): void {
    this.wanted = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.set('idle');
  }
}
