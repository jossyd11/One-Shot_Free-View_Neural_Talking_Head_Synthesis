export type ChatPlatform = 'twitch' | 'youtube' | 'local';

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
}
