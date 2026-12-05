import type { Speaker, Tone } from './bible';

/**
 * Cloud voices for PAKOENGINE: which voice and delivery each character gets, and pacing for the
 * Azure free tier (20 requests per 60 seconds, not adjustable).
 */

export type VoiceProvider = 'azure' | 'openai';

export interface VoiceOption {
  id: string;
  label: string;
}

/** A short list of Azure neural voices that suit the cast (all support English). */
export const AZURE_VOICES: readonly VoiceOption[] = [
  { id: 'en-US-DavisNeural', label: 'Davis (deep, dry)' },
  { id: 'en-US-GuyNeural', label: 'Guy (warm)' },
  { id: 'en-US-AndrewNeural', label: 'Andrew (natural)' },
  { id: 'en-US-BrianNeural', label: 'Brian (relaxed)' },
  { id: 'en-US-JasonNeural', label: 'Jason (bright)' },
  { id: 'en-US-TonyNeural', label: 'Tony (gravel)' },
  { id: 'en-GB-RyanNeural', label: 'Ryan (British)' },
  { id: 'en-US-JennyNeural', label: 'Jenny (clear)' },
  { id: 'en-US-AriaNeural', label: 'Aria (expressive)' },
  { id: 'en-US-AvaNeural', label: 'Ava (natural)' },
  { id: 'en-US-EmmaNeural', label: 'Emma (friendly)' },
  { id: 'en-US-NancyNeural', label: 'Nancy (mature)' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia (British)' },
  { id: 'en-US-AnaNeural', label: 'Ana (child)' },
];

export const OPENAI_VOICES: readonly VoiceOption[] = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'].map((v) => ({
  id: v,
  label: v[0]!.toUpperCase() + v.slice(1),
}));

export interface VoicePrefs {
  pako: string;
  cast: string;
  pip: string;
}

export const DEFAULT_VOICES: Record<VoiceProvider, VoicePrefs> = {
  azure: { pako: 'en-US-DavisNeural', cast: 'en-US-JennyNeural', pip: 'en-US-AnaNeural' },
  openai: { pako: 'onyx', cast: 'nova', pip: 'shimmer' },
};

export interface Delivery {
  voice: string;
  /** Azure only: speaking style, rate and pitch in percent. */
  style?: string;
  rate?: number;
  pitch?: number;
}

/**
 * The voice and delivery for one line. PAKO speaks a little slower and lower (dry); the hum is
 * PAKO whispering; minor cast get their own Azure voices so every character sounds distinct.
 */
export function deliveryFor(who: Speaker, tone: Tone, provider: VoiceProvider, prefs: VoicePrefs): Delivery {
  if (provider === 'openai') {
    if (who === 'PAKO' || who === 'THE HUM') return { voice: prefs.pako };
    if (who === 'PIP') return { voice: prefs.pip };
    return { voice: prefs.cast };
  }
  const pace = tone === 'mystery' ? -6 : tone === 'action' ? 4 : 0;
  switch (who) {
    case 'PAKO':
      return { voice: prefs.pako, rate: -6 + pace, pitch: -4 };
    case 'THE HUM':
      return { voice: prefs.pako, style: 'whispering', rate: -12, pitch: -6 };
    case 'PIP':
      return { voice: prefs.pip, style: 'cheerful', rate: pace };
    case 'MAMA CRUST':
      return { voice: 'en-US-NancyNeural', rate: pace };
    case 'DISPATCHER':
      return { voice: 'en-US-TonyNeural', style: 'unfriendly', rate: -4, pitch: -6 };
    case 'OLD BRASS':
      return { voice: 'en-US-GuyNeural', rate: -10, pitch: -10 };
    case 'MARU':
      return { voice: prefs.cast, style: 'calm', rate: -12, pitch: -8 };
    case 'BIGBANG':
      return { voice: 'en-US-TonyNeural', style: 'serious', rate: -15, pitch: -15 };
    case 'ONE':
    case 'SQUIRREL':
      return { voice: prefs.cast, style: 'cheerful', rate: 10, pitch: 15 };
    default:
      return { voice: prefs.cast, rate: pace };
  }
}

/**
 * Keeps requests under a rolling limit (Azure free tier: 20 per 60 s; we stay at 18 for margin).
 * `wait()` resolves when the next request may go out and reports how long that will take.
 */
export class Pacer {
  private sent: number[] = [];

  constructor(
    private readonly limit = 18,
    private readonly windowMs = 60_000,
    private readonly now: () => number = () => Date.now(),
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** Milliseconds until a slot frees up (0 if one is free now). */
  delay(): number {
    const t = this.now();
    this.sent = this.sent.filter((x) => t - x < this.windowMs);
    if (this.sent.length < this.limit) return 0;
    return this.windowMs - (t - this.sent[0]!) + 50;
  }

  async wait(onWait?: (ms: number) => void): Promise<void> {
    for (let d = this.delay(); d > 0; d = this.delay()) {
      onWait?.(d);
      await this.sleep(Math.min(d, 1000));
    }
    this.sent.push(this.now());
  }
}
