import { streamChat, type ChatTurn, type LlmEndpoint } from './LlmClient';
import { SentenceChunker } from './sentences';
import { extractEmotions, speakable } from './emotion';
import { classify, containsBlocked, pickNext, type Pending, type PolicyConfig } from './policy';
import { isAbort, type Speaker } from '../audio/speech';
import type { ChatMessage } from '../chat/types';
import type { EmotionName } from '../tracking/types';

export type BrainState = 'off' | 'listening' | 'thinking' | 'speaking' | 'error';

export interface BrainConfig extends PolicyConfig {
  systemPrompt: string;
  cooldownMs: number;
  idleChatter: boolean;
  idleChatterMs: number;
}

export interface BrainDeps {
  config: () => BrainConfig;
  endpoint: () => LlmEndpoint;
  speaker: Speaker;
  onState?: (state: BrainState, detail?: string) => void;
  onEmotion?: (emotion: EmotionName) => void;
  /** The message currently being answered (null for idle chatter / after reply). */
  onTopic?: (msg: ChatMessage | null) => void;
  onReply?: (text: string) => void;
}

const MEMORY_TURNS = 6;
const MAX_QUEUE = 20;

export const IDLE_PROMPT =
  '(Chat has been quiet for a while. Say one short, upbeat line to the audience: a question, a fun observation, or a reaction to the stream.)';

/** Builds the model prompt. Viewer text is clearly labelled as untrusted chat. */
export function buildMessages(cfg: BrainConfig, memory: ChatTurn[], msg: ChatMessage | null, prompt: string): ChatTurn[] {
  const system = cfg.systemPrompt.replaceAll('{name}', cfg.personaName || 'Loomie');
  let content: string;
  if (!msg) content = prompt;
  else if (msg.isHost) content = `[Streamer, your co-host] ${prompt}`;
  else content = `[Viewer chat · ${msg.platform} · ${msg.user.slice(0, 40)}] ${prompt}`;
  return [{ role: 'system', content: system }, ...memory.slice(-MEMORY_TURNS * 2), { role: 'user', content }];
}

/**
 * The AI co-host: listens to chat, decides what to answer, streams a reply from the LLM, and
 * hands sentences to the Speaker as soon as each one is complete.
 */
export class StreamerBrain {
  private queue: Pending[] = [];
  private memory: ChatTurn[] = [];
  private controller: AbortController | null = null;
  private busy = false;
  private enabled = false;
  private lastReplyAt = 0;
  private lastChatAt = Date.now();
  private _state: BrainState = 'off';

  constructor(private readonly deps: BrainDeps) {}

  get state(): BrainState {
    return this._state;
  }

  get pending(): number {
    return this.queue.length;
  }

  private setState(s: BrainState, detail?: string): void {
    this._state = s;
    this.deps.onState?.(s, detail);
  }

  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) this.stop();
    this.lastChatAt = Date.now();
    this.setState(on ? 'listening' : 'off');
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Offer a chat message. Returns whether it was queued. */
  offer(msg: ChatMessage, now = Date.now()): boolean {
    this.lastChatAt = now;
    if (!this.enabled) return false;
    const d = classify(msg, this.deps.config());
    if (!d.accept) return false;
    this.queue.push({ msg, prompt: d.prompt, priority: d.priority, queuedAt: now });
    if (this.queue.length > MAX_QUEUE) {
      // Keep the most important / newest items.
      this.queue.sort((a, b) => b.priority - a.priority || b.queuedAt - a.queuedAt);
      this.queue.length = MAX_QUEUE;
    }
    return true;
  }

  /** Force a reply to a specific message (host clicked "Answer"), bypassing trigger rules. */
  answer(msg: ChatMessage): void {
    if (!this.enabled) return;
    this.queue.push({ msg: { ...msg, isHost: true }, prompt: msg.text, priority: 4, queuedAt: Date.now() });
  }

  /** Call periodically (e.g. every 250 ms). */
  tick(now = Date.now()): void {
    if (!this.enabled || this.busy) return;
    const cfg = this.deps.config();
    if (now - this.lastReplyAt < cfg.cooldownMs && !this.queue.some((p) => p.priority >= 3)) return;
    const { next, rest } = pickNext(this.queue, now);
    this.queue = rest;
    if (next) {
      void this.respond(next.msg, next.prompt);
    } else if (cfg.idleChatter && now - Math.max(this.lastChatAt, this.lastReplyAt) > cfg.idleChatterMs) {
      this.lastChatAt = now;
      void this.respond(null, IDLE_PROMPT);
    }
  }

  /** Abort the current reply and clear the queue. */
  stop(): void {
    this.queue = [];
    this.controller?.abort();
    this.deps.speaker.cancel();
  }

  private async respond(msg: ChatMessage | null, prompt: string): Promise<void> {
    this.busy = true;
    const controller = new AbortController();
    this.controller = controller;
    const cfg = this.deps.config();
    this.deps.onTopic?.(msg);
    this.setState('thinking');

    const chunker = new SentenceChunker();
    const spoken: string[] = [];
    const handle = (sentence: string): void => {
      const { text, emotions } = extractEmotions(sentence);
      emotions.forEach((e) => this.deps.onEmotion?.(e));
      const line = speakable(text);
      if (!line) return;
      if (containsBlocked(line, cfg.blocklist)) {
        controller.abort(); // the model drifted into blocked territory: drop the rest
        return;
      }
      spoken.push(line);
      this.deps.speaker.enqueue(line);
      if (this._state !== 'speaking') this.setState('speaking');
    };

    try {
      const messages = buildMessages(cfg, this.memory, msg, prompt);
      for await (const token of streamChat(this.deps.endpoint(), messages, controller.signal)) {
        if (controller.signal.aborted) break; // blocked content or hush: stop consuming
        chunker.push(token).forEach((s) => !controller.signal.aborted && handle(s));
      }
      if (!controller.signal.aborted) chunker.flush().forEach(handle);
      await this.deps.speaker.whenIdle();
      if (spoken.length) {
        const reply = spoken.join(' ');
        this.memory.push({ role: 'user', content: messages.at(-1)!.content }, { role: 'assistant', content: reply });
        this.memory = this.memory.slice(-MEMORY_TURNS * 2);
        this.deps.onReply?.(reply);
      }
      if (this.enabled) this.setState('listening');
    } catch (err) {
      if (isAbort(err) || controller.signal.aborted) {
        if (this.enabled) this.setState('listening');
      } else {
        this.setState('error', err instanceof Error ? err.message : String(err));
        // Back off so a broken endpoint doesn't spin.
        this.lastReplyAt = Date.now() + 10_000;
        this.busy = false;
        this.controller = null;
        this.deps.onTopic?.(null);
        setTimeout(() => this.enabled && this._state === 'error' && this.setState('listening'), 4000);
        return;
      }
    }
    this.lastReplyAt = Date.now();
    this.busy = false;
    this.controller = null;
    this.deps.onTopic?.(null);
  }

  clearMemory(): void {
    this.memory = [];
  }
}
