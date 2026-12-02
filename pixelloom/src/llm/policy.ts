import type { ChatMessage } from '../chat/types';

export interface PolicyConfig {
  trigger: 'all' | 'mention' | 'command';
  commandPrefix: string;
  personaName: string;
  blocklist: string[];
  ignoreUsers: string[];
  /** Max characters of a viewer message forwarded to the model. */
  maxPromptChars?: number;
}

export type Decision =
  | { accept: true; prompt: string; priority: number }
  | { accept: false; reason: 'empty' | 'ignored-user' | 'blocked' | 'not-triggered' };

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Case-insensitive whole-word match against a blocklist (also catches simple l33t/spacing tricks). */
export function containsBlocked(text: string, blocklist: readonly string[]): boolean {
  if (!blocklist.length) return false;
  const lower = text.toLowerCase();
  // Second pass undoes simple l33t substitutions ("b4dw0rd"). Both passes are checked so the
  // substitutions never hide a plain match (e.g. "word!" must still match "word").
  const unleet = lower
    .replace(/[0@4]/g, (c) => ({ '0': 'o', '@': 'a', '4': 'a' })[c]!)
    .replace(/[1!]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[$5]/g, 's');
  return blocklist.some((w) => {
    if (!w) return false;
    const re = new RegExp(`(^|[^a-z])${escapeRe(w.toLowerCase())}([^a-z]|$)`);
    return re.test(lower) || re.test(unleet);
  });
}

export function priorityOf(msg: ChatMessage): number {
  if (msg.isHost) return 3;
  if (msg.isMod) return 2;
  if (msg.isSub) return 1;
  return 0;
}

/** Decides whether the AI streamer should answer a chat message, and what to send the model. */
export function classify(msg: ChatMessage, cfg: PolicyConfig): Decision {
  const text = msg.text.trim();
  if (!text) return { accept: false, reason: 'empty' };
  if (!msg.isHost && cfg.ignoreUsers.includes(msg.user.toLowerCase())) return { accept: false, reason: 'ignored-user' };
  if (containsBlocked(text, cfg.blocklist)) return { accept: false, reason: 'blocked' };

  let prompt = text;
  if (!msg.isHost) {
    if (cfg.trigger === 'command') {
      const prefix = cfg.commandPrefix.trim().toLowerCase();
      if (!prefix || !text.toLowerCase().startsWith(prefix)) return { accept: false, reason: 'not-triggered' };
      prompt = text.slice(prefix.length).trim();
      if (!prompt) return { accept: false, reason: 'empty' };
    } else if (cfg.trigger === 'mention') {
      const name = escapeRe(cfg.personaName.trim());
      if (!name || !new RegExp(`(^|[^\\w])@?${name}([^\\w]|$)`, 'i').test(text)) {
        return { accept: false, reason: 'not-triggered' };
      }
    }
  }
  const max = cfg.maxPromptChars ?? 300;
  return { accept: true, prompt: prompt.length > max ? `${prompt.slice(0, max)}…` : prompt, priority: priorityOf(msg) };
}

export interface Pending {
  msg: ChatMessage;
  prompt: string;
  priority: number;
  /** epoch ms when queued */
  queuedAt: number;
}

/**
 * Picks the next message to answer: highest priority first, then oldest. Drops anything older than
 * `staleMs` because answering a two-minute-old question on stream feels broken.
 */
export function pickNext(queue: Pending[], now: number, staleMs = 90_000): { next: Pending | null; rest: Pending[] } {
  const fresh = queue.filter((p) => now - p.queuedAt <= staleMs || p.msg.isHost);
  if (!fresh.length) return { next: null, rest: [] };
  const sorted = [...fresh].sort((a, b) => b.priority - a.priority || a.queuedAt - b.queuedAt);
  return { next: sorted[0]!, rest: sorted.slice(1) };
}
