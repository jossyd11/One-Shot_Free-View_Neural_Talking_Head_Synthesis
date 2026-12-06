import { twitchGift } from '../gifts/platforms';
import { DEFAULT_VALUES, type ValueTable } from '../gifts/value';
import { normalizeTwitchChannel, parseIrcLine, twitchPrivmsgToChat } from './irc';
import type { ChatSource, ChatSourceEvents, ConnectionState } from './types';
import { tr } from '../i18n';

const TWITCH_WS = 'wss://irc-ws.chat.twitch.tv:443';

/**
 * Read-only, anonymous Twitch chat over IRC WebSocket (justinfan login).
 * No OAuth needed because PIXELLOOM only reads chat; it never posts.
 */
export class TwitchChat implements ChatSource {
  readonly platform = 'twitch' as const;
  private ws: WebSocket | null = null;
  private _state: ConnectionState = 'idle';
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private wanted = false;
  private readonly channel: string;

  constructor(
    channel: string,
    private readonly events: ChatSourceEvents,
    /** Values for bits and subs (a getter so edits apply without reconnecting). */
    private readonly values: () => ValueTable = () => DEFAULT_VALUES,
  ) {
    this.channel = normalizeTwitchChannel(channel);
  }

  get state(): ConnectionState {
    return this._state;
  }

  private setState(s: ConnectionState, detail?: string): void {
    this._state = s;
    this.events.onState(s, detail);
  }

  connect(): void {
    if (!this.channel) {
      this.setState('error', tr('Enter a valid Twitch channel name.'));
      return;
    }
    this.wanted = true;
    this.open();
  }

  private open(): void {
    this.setState('connecting');
    const ws = new WebSocket(TWITCH_WS);
    this.ws = ws;
    ws.onopen = () => {
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS SCHMOOPIIE');
      ws.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`);
      ws.send(`JOIN #${this.channel}`);
    };
    ws.onmessage = (e: MessageEvent<string>) => {
      for (const line of String(e.data).split('\r\n')) {
        const msg = parseIrcLine(line);
        if (!msg) continue;
        if (msg.command === 'PING') ws.send(`PONG :${msg.params[0] ?? 'tmi.twitch.tv'}`);
        else if (msg.command === 'JOIN' || msg.command === 'ROOMSTATE') {
          this.retry = 0;
          if (this._state !== 'connected') this.setState('connected', `#${this.channel}`);
        } else if (msg.command === 'RECONNECT') ws.close();
        else if (msg.command === 'NOTICE' && /improperly formatted|login/i.test(msg.params.at(-1) ?? '')) {
          this.setState('error', msg.params.at(-1));
        } else {
          const chat = twitchPrivmsgToChat(msg);
          if (chat) this.events.onMessage(chat);
          if (this.events.onGift && (msg.command === 'USERNOTICE' || msg.tags.bits)) {
            const gift = twitchGift(msg, this.values());
            if (gift) this.events.onGift(gift);
          }
        }
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!this.wanted) return this.setState('idle');
      // Exponential backoff, capped at 30 s.
      const delay = Math.min(30_000, 1000 * 2 ** this.retry++);
      this.setState('connecting', tr('Reconnecting in {s}s…', { s: Math.round(delay / 1000) }));
      this.retryTimer = setTimeout(() => this.open(), delay);
    };
    ws.onerror = () => {
      /* onclose follows and handles retry */
    };
  }

  disconnect(): void {
    this.wanted = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.setState('idle');
  }
}
