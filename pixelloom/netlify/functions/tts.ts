import type { Config } from '@netlify/functions';
import { azureFetch, openaiKey, ttsProviders, type Provider } from '../lib/azureSpeech';
import { baseUrl, checkAccess, checkOrigin, env, error, pickModel, readJson } from '../lib/http';

const VOICES = new Set(['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse']);
const MAX_INPUT = 600;

/**
 * The provider for a request: the one asked for (if configured), else TTS_PROVIDER, else Azure
 * when configured (free tier), else OpenAI.
 */
function pickProvider(requested: unknown): Provider | null {
  const have = ttsProviders();
  if (requested === 'azure' || requested === 'openai') return have[requested] ? requested : null;
  const preferred = env('TTS_PROVIDER');
  if ((preferred === 'azure' || preferred === 'openai') && have[preferred]) return preferred;
  if (have.azure) return 'azure';
  if (have.openai) return 'openai';
  return null;
}

/**
 * Text to speech proxy. Returns MP3 audio. Providers:
 *  - azure: Azure AI Speech (Free F0 tier: 0.5M characters a month, 20 lines a minute);
 *  - openai: any OpenAI-compatible /audio/speech endpoint.
 * Body: { input, voice?, provider?, style?, rate?, pitch? } (style/rate/pitch are Azure-only).
 */
export default async (req: Request): Promise<Response> => {
  const denied = checkOrigin(req) ?? checkAccess(req);
  if (denied) return denied;

  const body = await readJson(req, 8_000);
  if (body instanceof Response) return body;
  const provider = pickProvider(body.provider);
  if (!provider) {
    return error(503, body.provider === 'azure' ? 'The free voice (Azure) is not configured on this site.' : body.provider === 'openai' ? 'The OpenAI voice is not configured on this site.' : 'Cloud voice is not configured on this site.');
  }
  const input = typeof body.input === 'string' ? body.input.trim().slice(0, MAX_INPUT) : '';
  if (!input) return error(400, 'input is required.');

  if (provider === 'azure') return azure(input, body, req.signal);

  const voice = typeof body.voice === 'string' && VOICES.has(body.voice) ? body.voice : env('TTS_VOICE') || 'nova';
  const upstream = await fetch(`${baseUrl('TTS_BASE_URL', env('LLM_BASE_URL') || 'https://api.openai.com/v1')}/audio/speech`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${openaiKey()}` },
    body: JSON.stringify({
      model: pickModel(body.model, env('TTS_MODEL') || 'gpt-4o-mini-tts', 'TTS_ALLOWED_MODELS'),
      input,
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
  return audio(upstream.body, 'openai');
};

async function azure(input: string, body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  let upstream: Response | Error;
  try {
    upstream = await azureFetch({ text: input, voice: body.voice as string, style: body.style, rate: body.rate, pitch: body.pitch }, signal).catch((e: unknown) => e as Error);
  } catch (e) {
    return error(503, e instanceof Error ? e.message : 'The free voice (Azure) is misconfigured.');
  }
  if (upstream instanceof Error) return error(502, 'Could not reach the free voice (Azure).');
  if (!upstream.ok || !upstream.body) {
    console.error('[tts] azure error', upstream.status, (await upstream.text().catch(() => '')).slice(0, 300));
    if (upstream.status === 429) return error(429, 'The free voice is busy (the free tier allows 20 lines a minute). Try again in a minute.');
    if (upstream.status === 401 || upstream.status === 403) return error(502, 'Azure rejected the key. Check AZURE_SPEECH_KEY and AZURE_SPEECH_REGION in Netlify.');
    if (upstream.status === 400) return error(400, 'Azure could not read this line (check the voice name).');
    return error(502, `The free voice (Azure) returned ${upstream.status}.`);
  }
  return audio(upstream.body, 'azure');
}

const audio = (stream: ReadableStream<Uint8Array>, provider: Provider): Response =>
  new Response(stream, { status: 200, headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store', 'x-tts-provider': provider } });

export const config: Config = {
  path: '/api/tts',
  method: 'POST',
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
