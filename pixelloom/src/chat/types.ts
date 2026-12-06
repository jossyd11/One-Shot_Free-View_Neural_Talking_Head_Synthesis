import type { GiftEvent } from '../gifts/types';

/** 'bridge' = TikTok / Facebook / other tools connected through the gift bridge. */
export type ChatPlatform = 'twitch' | 'youtube' | 'local' | 'bridge';

export interface ChatMessage {
  id: string;
  platform: ChatPlatform;
  user: string;
  /** CSS colour for the username, if the platform provides one. */
  color: string | null;
  text: string;
  /** epoch ms */
  ts: number;
  isMod: boolean;
  isSub: boolean;
  /** Messages typed by the streamer in the studio. */
  isHost: boolean;
}

export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'error';

export interface ChatSource {
  readonly platform: ChatPlatform;
  readonly state: ConnectionState;
  connect(): void;
  disconnect(): void;
}

export interface ChatSourceEvents {
  onMessage: (msg: ChatMessage) => void;
  onState: (state: ConnectionState, detail?: string) => void;
  /** Paid events (bits, subs, Super Chats, gifts...). Optional: sources without them never call it. */
  onGift?: (gift: GiftEvent) => void;
}
