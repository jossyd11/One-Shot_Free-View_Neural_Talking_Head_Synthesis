import { youtubeGift, type YouTubeChatItem } from '../gifts/platforms';
import { DEFAULT_VALUES, type ValueTable } from '../gifts/value';
import type { ChatMessage, ChatSource, ChatSourceEvents, ConnectionState } from './types';
import { tr } from '../i18n';

const API = 'https://www.googleapis.com/youtube/v3';

interface LiveChatItem {
  id: string;
  snippet: { displayMessage?: string; publishedAt: string; type: string };
  authorDetails: { displayName: string; isChatModerator: boolean; isChatOwner: boolean; isChatSponsor: boolean };
}

interface LiveChatResponse {
  items: LiveChatItem[];
  nextPageToken: string;
  pollingIntervalMillis: number;
}

/** Extracts a video ID from a raw ID or any common YouTube URL form. */
export function parseYouTubeVideoId(input: string): string {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = /(?:v=|youtu\.be\/|\/live\/|\/shorts\/|\/embed\/)([\w-]{11})/.exec(s);
  return m ? m[1]! : '';
}

/**
 * YouTube live chat via the Data API v3 (API key only, read-only).
 * Each poll costs quota, so we honour the server's pollingIntervalMillis and never go below 4 s.
 */
export class YouTubeChat implements ChatSource {
  readonly platform = 'youtube' as const;
  private _state: ConnectionState = 'idle';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private controller: AbortController | null = null;
  private pageToken = '';
  private chatId = '';
  private failures = 0;

  constructor(
    private readonly videoInput: string,
    private readonly apiKey: string,
    private readonly events: ChatSourceEvents,
    private readonly values: () => ValueTable = () => DEFAULT_VALUES,
  ) {}

  get state(): ConnectionState {
    return this._state;
  }

  private setState(s: ConnectionState, detail?: string): void {
    this._state = s;
    this.events.onState(s, detail);
  }

  connect(): void {
    const videoId = parseYouTubeVideoId(this.videoInput);
    if (!videoId) return this.setState('error', tr('Enter a YouTube video ID or live URL.'));
    if (!this.apiKey) return this.setState('error', tr('A YouTube Data API key is required.'));
    this.disconnect();
    this.controller = new AbortController();
    this.setState('connecting');
    void this.start(videoId, this.controller.signal);
  }

  private async get<T>(path: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries({ ...params, key: this.apiKey })) url.searchParams.set(k, v);
    const res = await fetch(url, { signal });
    const json = (await res.json()) as T & { error?: { message: string } };
    if (!res.ok) throw new Error(json.error?.message ?? tr('YouTube API error {status}', { status: res.status }));
    return json;
  }

  private async start(videoId: string, signal: AbortSignal): Promise<void> {
    try {
      const v = await this.get<{ items: { liveStreamingDetails?: { activeLiveChatId?: string } }[] }>(
        'videos',
        { part: 'liveStreamingDetails', id: videoId },
        signal,
      );
      this.chatId = v.items[0]?.liveStreamingDetails?.activeLiveChatId ?? '';
      if (!this.chatId) throw new Error('No active live chat for this video. Is the stream live?');
      this.setState('connected', 'YouTube live chat');
      // Skip backlog: the first page only sets the cursor.
      await this.poll(signal, true);
    } catch (err) {
      if (!signal.aborted) this.setState('error', err instanceof Error ? err.message : String(err));
    }
  }

  private async poll(signal: AbortSignal, skip = false): Promise<void> {
    let wait = 5000;
    try {
      const r = await this.get<LiveChatResponse>(
        'liveChat/messages',
        { liveChatId: this.chatId, part: 'snippet,authorDetails', maxResults: '200', ...(this.pageToken ? { pageToken: this.pageToken } : {}) },
        signal,
      );
      this.pageToken = r.nextPageToken;
      this.failures = 0;
      wait = Math.max(4000, r.pollingIntervalMillis || 5000);
      if (!skip) for (const item of r.items) {
        const msg = toChat(item);
        if (msg) this.events.onMessage(msg);
        if (this.events.onGift && item.snippet.type !== 'textMessageEvent') {
          const gift = youtubeGift(item as unknown as YouTubeChatItem, this.values());
          if (gift) this.events.onGift(gift);
        }
      }
      if (this._state !== 'connected') this.setState('connected', 'YouTube live chat');
    } catch (err) {
      if (signal.aborted) return;
      this.failures++;
      wait = Math.min(60_000, 5000 * 2 ** this.failures);
      this.setState('connecting', `${err instanceof Error ? err.message : 'Poll failed'}. Retrying…`);
    }
    if (!signal.aborted) this.timer = setTimeout(() => void this.poll(signal), wait);
  }

  disconnect(): void {
    this.controller?.abort();
    this.controller = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pageToken = '';
    if (this._state !== 'idle') this.setState('idle');
  }
}

function toChat(item: LiveChatItem): ChatMessage | null {
  const text = item.snippet.displayMessage;
  if (!text || item.snippet.type !== 'textMessageEvent') return null;
  const a = item.authorDetails;
  return {
    id: item.id,
    platform: 'youtube',
    user: a.displayName,
    color: null,
    text,
    ts: Date.parse(item.snippet.publishedAt) || Date.now(),
    isMod: a.isChatModerator || a.isChatOwner,
    isSub: a.isChatSponsor,
    isHost: a.isChatOwner,
  };
}
