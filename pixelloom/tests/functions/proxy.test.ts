import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import llm from '../../netlify/functions/llm';
import tts from '../../netlify/functions/tts';
import config from '../../netlify/functions/config';

const ORIGIN = 'https://pixelloom.netlify.app';
const VARS = ['AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'AZURE_SPEECH_ENDPOINT', 'AZURE_SPEECH_VOICE', 'TTS_PROVIDER', 'LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL', 'LLM_ALLOWED_MODELS', 'PIXELLOOM_ACCESS_TOKEN', 'PIXELLOOM_ALLOWED_ORIGINS', 'TTS_API_KEY'];

const post = (path: string, body: unknown, headers: Record<string, string> = {}): Request =>
  new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const chat = { messages: [{ role: 'user', content: 'hi' }] };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  VARS.forEach((v) => delete process.env[v]);
  process.env.LLM_API_KEY = 'sk-test';
  fetchMock = vi.fn(async () => new Response('data: {"choices":[{"delta":{"content":"yo"}}]}\n\n', { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('/api/llm', () => {
  it('returns 503 when no key is configured', async () => {
    delete process.env.LLM_API_KEY;
    expect((await llm(post('/api/llm', chat))).status).toBe(503);
  });

  it('blocks cross-origin browser requests', async () => {
    const res = await llm(post('/api/llm', chat, { origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows extra origins from PIXELLOOM_ALLOWED_ORIGINS', async () => {
    process.env.PIXELLOOM_ALLOWED_ORIGINS = 'https://studio.example, https://other.example';
    expect((await llm(post('/api/llm', chat, { origin: 'https://studio.example' }))).status).toBe(200);
  });

  it('enforces the access token when configured', async () => {
    process.env.PIXELLOOM_ACCESS_TOKEN = 'secret';
    expect((await llm(post('/api/llm', chat))).status).toBe(401);
    expect((await llm(post('/api/llm', chat, { 'x-pixelloom-token': 'nope!!' }))).status).toBe(401);
    expect((await llm(post('/api/llm', chat, { 'x-pixelloom-token': 'secret' }))).status).toBe(200);
  });

  it.each([
    ['not json', 400],
    [[], 400],
    [{ messages: [] }, 400],
    [{ messages: [{ role: 'tool', content: 'x' }] }, 400],
    [{ messages: [{ role: 'user', content: 5 }] }, 400],
    [{ messages: Array(31).fill({ role: 'user', content: 'x' }) }, 400],
  ])('validates body %#', async (body, status) => {
    expect((await llm(post('/api/llm', body))).status).toBe(status);
  });

  it('rejects oversized bodies and non-POST', async () => {
    expect((await llm(post('/api/llm', { messages: [{ role: 'user', content: 'x'.repeat(70_000) }] }))).status).toBe(413);
    expect((await llm(new Request(`${ORIGIN}/api/llm`, { method: 'GET' }))).status).toBe(405);
  });

  it('forwards a sanitised streaming request with the server key', async () => {
    process.env.LLM_BASE_URL = 'https://llm.example/v1/';
    const res = await llm(post('/api/llm', { ...chat, model: 'gpt-4-expensive', max_tokens: 99999, temperature: 9 }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/event-stream/);
    expect(await res.text()).toContain('"yo"');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://llm.example/v1/chat/completions');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer sk-test');
    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({ model: 'gpt-4o-mini', stream: true, max_tokens: 400, temperature: 1.5 });
  });

  it('honours model overrides only from the allow-list', async () => {
    process.env.LLM_ALLOWED_MODELS = 'llama-3.1-8b,gpt-4o-mini';
    await llm(post('/api/llm', { ...chat, model: 'llama-3.1-8b' }));
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string).model).toBe('llama-3.1-8b');
  });

  it('hides upstream error details', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"error":"internal secret detail"}', { status: 500 }));
    const res = await llm(post('/api/llm', chat));
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('secret detail');
  });

  it('maps upstream 429 and network failures', async () => {
    fetchMock.mockResolvedValueOnce(new Response('slow down', { status: 429 }));
    expect((await llm(post('/api/llm', chat))).status).toBe(429);
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    expect((await llm(post('/api/llm', chat))).status).toBe(502);
  });
});

describe('/api/tts', () => {
  it('validates input and voice, returns audio', async () => {
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const res = await tts(post('/api/tts', { input: `  ${'a'.repeat(1000)} `, voice: 'not-a-voice' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
    const sent = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent.voice).toBe('nova');
    expect(sent.input).toHaveLength(600);
    expect((await tts(post('/api/tts', { input: '' }))).status).toBe(400);
  });
});

describe('/api/config', () => {
  it('reports features without leaking secrets', async () => {
    process.env.PIXELLOOM_ACCESS_TOKEN = 'secret';
    const body = await (await config()).json();
    expect(body).toEqual({ llm: true, tts: true, ttsProviders: { azure: false, openai: true }, tokenRequired: true, model: 'gpt-4o-mini' });
    expect(JSON.stringify(body)).not.toContain('sk-test');
    process.env.AZURE_SPEECH_KEY = 'az-secret';
    process.env.AZURE_SPEECH_REGION = 'eastus';
    const b2 = await (await config()).json();
    expect(b2.ttsProviders).toEqual({ azure: true, openai: true });
    expect(JSON.stringify(b2)).not.toContain('az-secret');
  });
});

describe('/api/tts with Azure (free tier)', () => {
  beforeEach(() => {
    delete process.env.LLM_API_KEY;
    process.env.AZURE_SPEECH_KEY = 'az-key';
    process.env.AZURE_SPEECH_REGION = 'westeurope';
    fetchMock.mockResolvedValue(new Response(new Uint8Array([9, 9]), { status: 200 }));
  });
  const sent = (): { url: string; init: RequestInit } => ({ url: String(fetchMock.mock.calls[0]![0]), init: fetchMock.mock.calls[0]![1] as RequestInit });

  it('sends escaped SSML with the server key to the region endpoint', async () => {
    const res = await tts(post('/api/tts', { input: 'Tom & "Jerry" <b>', voice: 'en-US-DavisNeural', style: 'whispering', rate: -8, pitch: -40 }));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-tts-provider')).toBe('azure');
    const { url, init } = sent();
    expect(url).toBe('https://westeurope.tts.speech.microsoft.com/cognitiveservices/v1');
    const h = init.headers as Record<string, string>;
    expect(h['Ocp-Apim-Subscription-Key']).toBe('az-key');
    expect(h['Content-Type']).toBe('application/ssml+xml');
    const ssml = init.body as string;
    expect(ssml).toContain('<voice name="en-US-DavisNeural">');
    expect(ssml).toContain('Tom &amp; &quot;Jerry&quot; &lt;b&gt;');
    expect(ssml).toContain('style="whispering"');
    expect(ssml).toContain('rate="-8%" pitch="-20%"'); // pitch clamped
    expect(ssml).not.toContain('<b>');
  });

  it('rejects unsafe voices and styles, and maps studio voice names', async () => {
    await tts(post('/api/tts', { input: 'hi', voice: 'en-US-X"/><evil', style: 'evil"' }));
    let ssml = sent().init.body as string;
    expect(ssml).toContain('name="en-US-AndrewNeural"');
    expect(ssml).not.toContain('evil');
    fetchMock.mockClear();
    await tts(post('/api/tts', { input: 'hi', voice: 'onyx' }));
    ssml = sent().init.body as string;
    expect(ssml).toContain('name="en-US-DavisNeural"');
  });

  it('prefers Azure when both are configured, unless asked otherwise', async () => {
    process.env.LLM_API_KEY = 'sk-test';
    await tts(post('/api/tts', { input: 'hi' }));
    expect(sent().url).toContain('tts.speech.microsoft.com');
    fetchMock.mockClear();
    await tts(post('/api/tts', { input: 'hi', provider: 'openai' }));
    expect(sent().url).toContain('/audio/speech');
    delete process.env.AZURE_SPEECH_KEY;
    expect((await tts(post('/api/tts', { input: 'hi', provider: 'azure' }))).status).toBe(503);
  });

  it('explains free-tier limits and key problems', async () => {
    fetchMock.mockResolvedValueOnce(new Response('busy', { status: 429 }));
    const busy = await tts(post('/api/tts', { input: 'hi' }));
    expect(busy.status).toBe(429);
    expect((await busy.json()).error.message).toContain('20 lines a minute');
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 401 }));
    const bad = await tts(post('/api/tts', { input: 'hi' }));
    expect((await bad.json()).error.message).toContain('AZURE_SPEECH_KEY');
    process.env.AZURE_SPEECH_REGION = 'east us!';
    expect((await tts(post('/api/tts', { input: 'hi' }))).status).toBe(503);
  });
});
