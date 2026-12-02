/**
 * Shared helpers for PIXELLOOM's Netlify Functions.
 * Lives outside netlify/functions so Netlify does not deploy it as a function.
 */

export const env = (name: string): string => (process.env[name] ?? '').trim();

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

export const error = (status: number, message: string): Response => json(status, { error: { message } });

/**
 * Optional shared-secret gate. When PIXELLOOM_ACCESS_TOKEN is set, callers must send it in the
 * x-pixelloom-token header. Without it, anyone who finds the site URL can spend your AI credits
 * (rate limits still apply).
 */
export function checkAccess(req: Request): Response | null {
  const expected = env('PIXELLOOM_ACCESS_TOKEN');
  if (!expected) return null;
  const got = req.headers.get('x-pixelloom-token') ?? '';
  return timingSafeEqual(got, expected) ? null : error(401, 'Missing or invalid access token. Enter it in the AI tab.');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Same-origin check: browsers always send Origin on cross-site POSTs. */
export function checkOrigin(req: Request): Response | null {
  const origin = req.headers.get('origin');
  if (!origin) return null; // non-browser clients are covered by the token + rate limit
  const allowed = env('PIXELLOOM_ALLOWED_ORIGINS')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const self = new URL(req.url).origin;
  return origin === self || allowed.includes(origin) ? null : error(403, 'Origin not allowed.');
}

export async function readJson(req: Request, maxBytes: number): Promise<Record<string, unknown> | Response> {
  if (req.method !== 'POST') return error(405, 'Use POST.');
  const text = await req.text();
  if (text.length > maxBytes) return error(413, 'Request too large.');
  try {
    const body = JSON.parse(text) as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return error(400, 'Body must be a JSON object.');
    return body as Record<string, unknown>;
  } catch {
    return error(400, 'Invalid JSON.');
  }
}

/** Model override is honoured only when listed in LLM_ALLOWED_MODELS (or TTS_ALLOWED_MODELS). */
export function pickModel(requested: unknown, fallback: string, allowListVar: string): string {
  if (typeof requested !== 'string' || !requested.trim()) return fallback;
  const allowed = env(allowListVar)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowed.includes(requested.trim()) ? requested.trim() : fallback;
}

export const baseUrl = (name: string, fallback: string): string => (env(name) || fallback).replace(/\/+$/, '');
