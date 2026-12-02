import { ZERO_VISEMES, type Visemes } from '../tracking/types';

type CharShape = keyof Visemes | 'closed' | 'rest';

/** Rough grapheme -> mouth shape map. Good enough for stylised avatars across Latin scripts. */
export function charViseme(ch: string): CharShape {
  const c = ch.toLowerCase();
  if ('aáàâä'.includes(c)) return 'aa';
  if ('eéèêë'.includes(c)) return 'ih';
  if ('iíìîïyj'.includes(c)) return 'ee';
  if ('oóòôö'.includes(c)) return 'oh';
  if ('uúùûüwq'.includes(c)) return 'ou';
  if ('mbp'.includes(c)) return 'closed';
  if (/[a-z]/.test(c)) return 'ih'; // other consonants: slightly parted lips
  return 'rest'; // spaces, punctuation, digits
}

const CONSONANT_WEIGHT = 0.35;

/**
 * Text-timed lip-sync for TTS engines that don't expose audio (Web Speech API).
 * Advances through the text at an estimated speaking rate and re-anchors on word-boundary events.
 * Time is injected (seconds) so it's deterministic and testable.
 */
export class TextLipSync {
  private text = '';
  private t0 = 0;
  private cps = 14;
  private active = false;

  /** @param baseCharsPerSecond speaking speed at rate 1.0 */
  constructor(private readonly baseCharsPerSecond = 14) {}

  get speaking(): boolean {
    return this.active;
  }

  start(text: string, now: number, rate = 1): void {
    this.text = text;
    this.t0 = now;
    this.cps = this.baseCharsPerSecond * Math.max(0.1, rate);
    this.active = true;
  }

  /** Re-anchor to the engine's actual position (SpeechSynthesisUtterance "boundary" event). */
  sync(charIndex: number, now: number): void {
    if (!this.active) return;
    this.t0 = now - charIndex / this.cps;
  }

  stop(): void {
    this.active = false;
  }

  sample(now: number): Visemes {
    const out = { ...ZERO_VISEMES };
    if (!this.active) return out;
    const pos = (now - this.t0) * this.cps;
    if (pos < 0 || pos >= this.text.length) return out;
    const idx = Math.floor(pos);
    const shape = charViseme(this.text[idx]!);
    if (shape === 'rest' || shape === 'closed') return out;
    // Envelope inside each character keeps the mouth moving instead of holding a pose.
    const env = 0.65 + 0.35 * Math.sin((pos - idx) * Math.PI);
    const isVowel = 'aeiouyáàâäéèêëíìîïóòôöúùûüw'.includes(this.text[idx]!.toLowerCase());
    out[shape] = env * (isVowel ? 1 : CONSONANT_WEIGHT);
    return out;
  }
}
