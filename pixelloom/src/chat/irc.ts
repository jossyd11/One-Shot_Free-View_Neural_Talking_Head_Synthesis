import type { ChatMessage } from './types';

export interface IrcMessage {
  tags: Record<string, string>;
  prefix: string | null;
  command: string;
  params: string[];
}

/** Twitch IRCv3 tag value unescaping: https://ircv3.net/specs/extensions/message-tags#escaping-values */
export function unescapeTag(value: string): string {
  return value.replace(/\\(.)?/g, (_m, c: string | undefined) => {
    switch (c) {
      case ':': return ';';
      case 's': return ' ';
      case '\\': return '\\';
      case 'r': return '\r';
      case 'n': return '\n';
      case undefined: return '';
      default: return c;
    }
  });
}

/** Parses one IRC line (without CRLF). Returns null for empty/malformed lines. */
export function parseIrcLine(line: string): IrcMessage | null {
  let rest = line.replace(/\r?\n$/, '');
  if (!rest) return null;
  const tags: Record<string, string> = {};
  let prefix: string | null = null;

  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    if (sp < 0) return null;
    for (const pair of rest.slice(1, sp).split(';')) {
      const eq = pair.indexOf('=');
      if (eq < 0) tags[pair] = '';
      else tags[pair.slice(0, eq)] = unescapeTag(pair.slice(eq + 1));
    }
    rest = rest.slice(sp + 1).trimStart();
  }
  if (rest.startsWith(':')) {
    const sp = rest.indexOf(' ');
    if (sp < 0) return null;
    prefix = rest.slice(1, sp);
    rest = rest.slice(sp + 1).trimStart();
  }

  const params: string[] = [];
  const trailingAt = rest.indexOf(' :');
  const head = trailingAt >= 0 ? rest.slice(0, trailingAt) : rest;
  const parts = head.split(' ').filter(Boolean);
  const command = parts.shift();
  if (!command) return null;
  params.push(...parts);
  if (trailingAt >= 0) params.push(rest.slice(trailingAt + 2));
  return { tags, prefix, command: command.toUpperCase(), params };
}

const ACTION = /^\u0001ACTION (.*)\u0001$/;

/** Converts a Twitch PRIVMSG into a ChatMessage. Returns null for other commands. */
export function twitchPrivmsgToChat(msg: IrcMessage, now = Date.now()): ChatMessage | null {
  if (msg.command !== 'PRIVMSG' || msg.params.length < 2) return null;
  const login = msg.prefix?.split('!')[0] ?? 'unknown';
  let text = msg.params[msg.params.length - 1]!;
  const action = ACTION.exec(text);
  if (action) text = action[1]!;
  const badges = msg.tags.badges ?? '';
  const ts = Number(msg.tags['tmi-sent-ts']);
  return {
    id: msg.tags.id || `tw-${now}-${Math.random().toString(36).slice(2, 8)}`,
    platform: 'twitch',
    user: msg.tags['display-name'] || login,
    color: /^#[0-9a-f]{6}$/i.test(msg.tags.color ?? '') ? msg.tags.color! : null,
    text,
    ts: Number.isFinite(ts) && ts > 0 ? ts : now,
    isMod: msg.tags.mod === '1' || /(^|,)broadcaster\//.test(badges),
    isSub: msg.tags.subscriber === '1' || /(^|,)(subscriber|founder)\//.test(badges),
    isHost: /(^|,)broadcaster\//.test(badges),
  };
}

/** Normalises user input like "https://twitch.tv/Foo" or "#Foo" to "foo". Returns '' if invalid. */
export function normalizeTwitchChannel(input: string): string {
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:twitch\.tv\/)?#?([a-z0-9_]{3,25})\/?$/i.exec(input.trim());
  return m ? m[1]!.toLowerCase() : '';
}
