import { env } from './http';

/**
 * Azure AI Speech text to speech (REST). The Free (F0) tier includes 0.5 million characters a
 * month at no cost and allows commercial use, but only 20 requests per 60 seconds (not adjustable),
 * so clients should pace and cache their lines.
 * Docs: https://learn.microsoft.com/azure/ai-services/speech-service/rest-text-to-speech
 */

/** Neural voice names look like en-US-DavisNeural. Anything else is rejected (no SSML injection). */
const VOICE_RE = /^[a-z]{2,3}-[A-Z]{2}-[A-Za-z]{2,40}Neural$/;

/** Speaking styles we allow. Voices that don't support a style read the line normally. */
export const AZURE_STYLES = new Set(['whispering', 'cheerful', 'sad', 'excited', 'friendly', 'hopeful', 'unfriendly', 'terrified', 'shouting', 'angry', 'calm', 'serious']);

/** OpenAI voice names (used by the studio's settings) mapped to similar Azure voices. */
const FROM_OPENAI: Record<string, string> = {
  alloy: 'en-US-AndrewNeural',
  ash: 'en-US-BrianNeural',
  ballad: 'en-GB-RyanNeural',
  coral: 'en-US-EmmaNeural',
  echo: 'en-US-BrianNeural',
  fable: 'en-GB-RyanNeural',
  nova: 'en-US-AvaNeural',
  onyx: 'en-US-DavisNeural',
  sage: 'en-US-JennyNeural',
  shimmer: 'en-US-EmmaNeural',
  verse: 'en-US-AndrewNeural',
};

export type Provider = 'azure' | 'openai';

export const openaiKey = (): string => env('TTS_API_KEY') || env('LLM_API_KEY');

/** Which voice providers this site has keys for. */
export const ttsProviders = (): Record<Provider, boolean> => ({ azure: azureConfigured(), openai: !!openaiKey() });

export const azureConfigured = (): boolean => !!(env('AZURE_SPEECH_KEY') && (env('AZURE_SPEECH_REGION') || env('AZURE_SPEECH_ENDPOINT')));

export function azureVoice(requested: unknown): string {
  if (typeof requested === 'string' && VOICE_RE.test(requested)) return requested;
  if (typeof requested === 'string' && FROM_OPENAI[requested]) return FROM_OPENAI[requested]!;
  const fallback = env('AZURE_SPEECH_VOICE');
  return VOICE_RE.test(fallback) ? fallback : 'en-US-AndrewNeural';
}

const escapeXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const clampPercent = (v: unknown, lo: number, hi: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
  return Math.max(lo, Math.min(hi, n));
};

export interface AzureLine {
  text: string;
  voice: string;
  style?: unknown;
  rate?: unknown;
  pitch?: unknown;
}

/** SSML for one line: voice, optional speaking style, and a little prosody. All values validated. */
export function azureSsml(line: AzureLine): string {
  const voice = azureVoice(line.voice);
  const lang = voice.split('-').slice(0, 2).join('-');
  const rate = clampPercent(line.rate, -30, 30);
  const pitch = clampPercent(line.pitch, -20, 20);
  const style = typeof line.style === 'string' && AZURE_STYLES.has(line.style) ? line.style : '';
  let inner = escapeXml(line.text);
  if (rate || pitch) inner = `<prosody rate="${rate >= 0 ? '+' : ''}${rate}%" pitch="${pitch >= 0 ? '+' : ''}${pitch}%">${inner}</prosody>`;
  if (style) inner = `<mstts:express-as style="${style}">${inner}</mstts:express-as>`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${lang}"><voice name="${voice}">${inner}</voice></speak>`;
}

export function azureUrl(): string {
  const endpoint = env('AZURE_SPEECH_ENDPOINT').replace(/\/+$/, '');
  if (endpoint) return `${endpoint}/cognitiveservices/v1`;
  const region = env('AZURE_SPEECH_REGION').toLowerCase();
  if (!/^[a-z0-9]{3,30}$/.test(region)) throw new Error('AZURE_SPEECH_REGION looks wrong (e.g. eastus, westeurope).');
  return `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;
}

export function azureFetch(line: AzureLine, signal?: AbortSignal): Promise<Response> {
  return fetch(azureUrl(), {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': env('AZURE_SPEECH_KEY'),
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3',
      'User-Agent': 'PIXELLOOM',
    },
    body: azureSsml(line),
    signal,
  });
}
