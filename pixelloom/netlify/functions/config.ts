import type { Config } from '@netlify/functions';
import { env, json } from '../lib/http';

/** Tells the studio which server features are available. Never returns secrets. */
export default async (): Promise<Response> =>
  json(200, {
    llm: !!env('LLM_API_KEY'),
    tts: !!(env('TTS_API_KEY') || env('LLM_API_KEY')),
    tokenRequired: !!env('PIXELLOOM_ACCESS_TOKEN'),
    model: env('LLM_MODEL') || 'gpt-4o-mini',
  });

export const config: Config = { path: '/api/config', method: 'GET' };
