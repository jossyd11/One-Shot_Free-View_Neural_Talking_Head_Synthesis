import type { Config } from '@netlify/functions';
import { baseUrl, checkAccess, checkOrigin, env, error, pickModel, readJson } from '../lib/http';

const ROLES = new Set(['system', 'user', 'assistant']);
const MAX_MESSAGES = 30;
const MAX_CONTENT = 6000;

/**
 * Streaming proxy to any OpenAI-compatible chat completions API. The API key stays server-side
 * (LLM_API_KEY); the browser only ever talks to /api/llm.
 */
export default async (req: Request): Promise<Response> => {
  const denied = checkOrigin(req) ?? checkAccess(req);
  if (denied) return denied;
  const key = env('LLM_API_KEY');
  if (!key) return error(503, 'AI is not configured on this site (LLM_API_KEY missing).');

  const body = await readJson(req, 64_000);
  if (body instanceof Response) return body;

  const messages = body.messages;
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES) {
    return error(400, `messages must be an array of 1-${MAX_MESSAGES} items.`);
  }
  const clean: { role: string; content: string }[] = [];
  for (const m of messages as unknown[]) {
    const { role, content } = (m ?? {}) as { role?: unknown; content?: unknown };
    if (typeof role !== 'string' || !ROLES.has(role) || typeof content !== 'string') {
      return error(400, 'Each message needs a role (system/user/assistant) and string content.');
    }
    clean.push({ role, content: content.slice(0, MAX_CONTENT) });
  }

  const num = (v: unknown, lo: number, hi: number, d: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

  const upstream = await fetch(`${baseUrl('LLM_BASE_URL', 'https://api.openai.com/v1')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: pickModel(body.model, env('LLM_MODEL') || 'gpt-4o-mini', 'LLM_ALLOWED_MODELS'),
      messages: clean,
      stream: true,
      max_tokens: num(body.max_tokens, 16, 400, 160),
      temperature: num(body.temperature, 0, 1.5, 0.9),
    }),
    signal: req.signal,
  }).catch((e: unknown) => e as Error);

  if (upstream instanceof Error) return error(502, 'Could not reach the AI provider.');
  if (!upstream.ok || !upstream.body) {
    // Don't leak provider internals; surface status + a trimmed message.
    const detail = (await upstream.text().catch(() => '')).slice(0, 300);
    console.error('[llm] upstream error', upstream.status, detail);
    return error(upstream.status === 429 ? 429 : 502, `AI provider returned ${upstream.status}.`);
  }

  return new Response(upstream.body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
  });
};

export const config: Config = {
  path: '/api/llm',
  method: 'POST',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
