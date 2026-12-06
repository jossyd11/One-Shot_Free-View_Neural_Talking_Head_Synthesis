import type { GiftEvent } from '../gifts/types';
import type { ChatMessage, ChatPlatform, ChatSource, ConnectionState } from './types';

type MessageListener = (msg: ChatMessage) => void;
type GiftListener = (gift: GiftEvent) => void;
type StateListener = (platform: ChatPlatform, state: ConnectionState, detail?: string) => void;

/** Fan-in for all chat sources: de-duplicates, keeps a bounded history, and notifies listeners. */
export class ChatHub {
  private readonly sources = new Map<ChatPlatform, ChatSource>();
  private readonly seen = new Set<string>();
  private readonly msgListeners = new Set<MessageListener>();
  private readonly stateListeners = new Set<StateListener>();
  private readonly giftListeners = new Set<GiftListener>();
  readonly history: ChatMessage[] = [];

  constructor(private readonly maxHistory = 200) {}

  /** Event callbacks to hand to a source's constructor. */
  eventsFor(platform: ChatPlatform) {
    return {
      onMessage: (m: ChatMessage) => this.push(m),
      onState: (s: ConnectionState, d?: string) => this.stateListeners.forEach((l) => l(platform, s, d)),
      onGift: (g: GiftEvent) => this.pushGift(g),
    };
  }

  attach(source: ChatSource): void {
    this.sources.get(source.platform)?.disconnect();
    this.sources.set(source.platform, source);
    source.connect();
  }

  detach(platform: ChatPlatform): void {
    this.sources.get(platform)?.disconnect();
    this.sources.delete(platform);
  }

  push(msg: ChatMessage): void {
    if (this.seen.has(msg.id)) return;
    this.seen.add(msg.id);
    this.history.push(msg);
    if (this.history.length > this.maxHistory) {
      const dropped = this.history.splice(0, this.history.length - this.maxHistory);
      dropped.forEach((d) => this.seen.delete(d.id));
    }
    this.msgListeners.forEach((l) => l(msg));
  }

  /** Paid events are passed straight through (GiftEngine de-duplicates; YouTube reuses ids for combos). */
  pushGift(gift: GiftEvent): void {
    this.giftListeners.forEach((l) => l(gift));
  }

  onGift(fn: GiftListener): () => void {
    this.giftListeners.add(fn);
    return () => this.giftListeners.delete(fn);
  }

  recent(n: number): ChatMessage[] {
    return this.history.slice(-n);
  }

  onMessage(fn: MessageListener): () => void {
    this.msgListeners.add(fn);
    return () => this.msgListeners.delete(fn);
  }

  onState(fn: StateListener): () => void {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }
}

let localSeq = 0;
export function localMessage(text: string, user = 'You', isHost = true): ChatMessage {
  return {
    id: `local-${Date.now()}-${localSeq++}`,
    platform: 'local',
    user,
    color: null,
    text,
    ts: Date.now(),
    isMod: isHost,
    isSub: false,
    isHost,
  };
}
