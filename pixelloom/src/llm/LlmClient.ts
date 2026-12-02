import { createSseParser, LlmError, parseChatDelta } from './sse';

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmEndpoint {
  url: string;
  headers: Record<string, string>;
  /** Model name; empty lets the proxy pick its configured default. */
  model: string;
}

/**
 * Streams tokens from any OpenAI-compatible `/chat/completions` endpoint
 * (OpenAI, OpenRouter, Groq, Together, Ollama, LM Studio, or the PIXELLOOM Netlify proxy).
 */
export async function* streamChat(
  endpoint: LlmEndpoint,
  messages: ChatTurn[],
  signal: AbortSignal,
  opts: { maxTokens?: number; temperature?: number } = {},
): AsyncGenerator<string> {
  const body: Record<string, unknown> = {
    messages,
    stream: true,
    max_tokens: opts.maxTokens ?? 160,
    temperature: opts.temperature ?? 0.9,
  };
  if (endpoint.model) body.model = endpoint.model;

  const res = await fetch(endpoint.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...endpoint.headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new LlmError(`AI request failed (${res.status}). ${extractMessage(detail)}`.trim());
  }

  const queue: string[] = [];
  let done = false;
  const feed = createSseParser((data) => {
    const r = parseChatDelta(data);
    if (r.done) done = true;
    else if (r.text) queue.push(r.text);
  });

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    while (!done) {
      const { value, done: eof } = await reader.read();
      if (eof) break;
      feed(value);
      while (queue.length) yield queue.shift()!;
    }
    feed('\n\n');
    while (queue.length) yield queue.shift()!;
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

function extractMessage(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    const e = typeof j.error === 'string' ? j.error : j.error?.message;
    return (e ?? j.message ?? '').slice(0, 200);
  } catch {
    return body.slice(0, 200);
  }
}
