import { EMOTIONS, type EmotionName } from '../tracking/types';

const ALIASES: Record<string, EmotionName> = {
  happy: 'happy', joy: 'happy', excited: 'happy', laugh: 'happy', laughs: 'happy',
  sad: 'sad', upset: 'sad',
  angry: 'angry', mad: 'angry', annoyed: 'angry',
  surprised: 'surprised', shocked: 'surprised', wow: 'surprised',
  relaxed: 'relaxed', calm: 'relaxed', neutral: 'relaxed',
};

/**
 * Strips stage directions like "[happy]" or "*laughs*" from model output and returns the emotions
 * they map to. Unknown bracketed tags are removed too, so they're never read aloud.
 */
export function extractEmotions(text: string): { text: string; emotions: EmotionName[] } {
  const emotions: EmotionName[] = [];
  const cleaned = text
    .replace(/\[([a-z ]{2,20})\]|\*([a-z ]{2,20})\*/gi, (_m, a?: string, b?: string) => {
      const key = (a ?? b ?? '').trim().toLowerCase();
      const e = ALIASES[key] ?? (EMOTIONS.includes(key as EmotionName) ? (key as EmotionName) : undefined);
      if (e) emotions.push(e);
      return ' ';
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { text: cleaned, emotions };
}

/** Removes markdown and other things that sound bad when read by TTS. */
export function speakable(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/[`*_#>~|]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
