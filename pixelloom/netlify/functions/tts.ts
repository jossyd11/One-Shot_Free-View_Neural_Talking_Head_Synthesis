import type { Config } from '@netlify/functions';
import { baseUrl, checkAccess, checkOrigin, env, error, pickModel, readJson } from '../lib/http';

const VOICES = new Set(['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse']);
const MAX_INPUT = 600;

/** Proxy to an OpenAI-compatible /audio/speech endpoint. Returns MP3 audio. */
export default async (req: Request): Promise<Response> => {
  const denied = checkOrigin(req) ?? checkAccess(req);
  if (denied) return denied;
  const key = env('TTS_API_KEY') || env('LLM_API_KEY');
  if (!key) return error(503, 'Cloud voice is not configured on this site.');

  const body = await readJson(req, 8_000);
  if (body instanceof Response) return body;
  const input = typeof body.input === 'string' ? body.input.trim() : '';
  if (!input) return error(400, 'input is required.');
  const voice = typeof body.voice === 'string' && VOICES.has(body.voice) ? body.voice : env('TTS_VOICE') || 'nova';

  const upstream = await fetch(`${baseUrl('TTS_BASE_URL', env('LLM_BASE_URL') || 'https://api.openai.com/v1')}/audio/speech`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: pickModel(body.model, env('TTS_MODEL') || 'gpt-4o-mini-tts', 'TTS_ALLOWED_MODELS'),
      input: input.slice(0, MAX_INPUT),
      voice,
      response_format: 'mp3',
    }),
    signal: req.signal,
  }).catch((e: unknown) => e as Error);

  if (upstream instanceof Error) return error(502, 'Could not reach the voice provider.');
  if (!upstream.ok || !upstream.body) {
    console.error('[tts] upstream error', upstream.status, (await upstream.text().catch(() => '')).slice(0, 300));
    return error(upstream.status === 429 ? 429 : 502, `Voice provider returned ${upstream.status}.`);
  }
  return new Response(upstream.body, { status: 200, headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });
};

export const config: Config = {
  path: '/api/tts',
  method: 'POST',
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
