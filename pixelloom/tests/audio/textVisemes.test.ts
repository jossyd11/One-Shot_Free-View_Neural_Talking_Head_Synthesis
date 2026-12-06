import { describe, expect, it, vi } from 'vitest';
import { charViseme, TextLipSync } from '../../src/audio/textVisemes';
import { ZERO_VISEMES } from '../../src/tracking/types';

describe('charViseme', () => {
  it.each([
    ['a', 'aa'], ['E', 'ih'], ['i', 'ee'], ['y', 'ee'], ['o', 'oh'], ['u', 'ou'], ['w', 'ou'],
    ['m', 'closed'], ['B', 'closed'], ['p', 'closed'], ['t', 'ih'], [' ', 'rest'], ['.', 'rest'], ['é', 'ih'],
  ])('%s -> %s', (ch, shape) => expect(charViseme(ch)).toBe(shape));
});

describe('TextLipSync', () => {
  it('is silent before start and after the text ends', () => {
    const l = new TextLipSync(10);
    expect(l.sample(0)).toEqual(ZERO_VISEMES);
    l.start('hi', 0);
    expect(l.sample(5)).toEqual(ZERO_VISEMES);
  });

  it('walks through the text at chars-per-second × rate', () => {
    const l = new TextLipSync(10); // 10 chars/s -> each char lasts 0.1 s
    l.start('ao', 0);
    expect(l.sample(0.05).aa).toBeGreaterThan(0.6);
    expect(l.sample(0.15).oh).toBeGreaterThan(0.6);
    l.start('ao', 0, 2); // twice as fast
    expect(l.sample(0.075).oh).toBeGreaterThan(0.6);
  });

  it('closes the mouth on bilabials and spaces', () => {
    const l = new TextLipSync(10);
    l.start('m a', 0);
    expect(l.sample(0.05)).toEqual(ZERO_VISEMES);
    expect(l.sample(0.15)).toEqual(ZERO_VISEMES);
    expect(l.sample(0.25).aa).toBeGreaterThan(0);
  });

  it('consonants open the mouth less than vowels', () => {
    const l = new TextLipSync(10);
    l.start('ta', 0);
    expect(l.sample(0.05).ih).toBeLessThan(l.sample(0.15).aa);
  });

  it('re-anchors on boundary events', () => {
    const l = new TextLipSync(10);
    l.start('aaaaaoooo', 0);
    // Engine reports it reached char 5 ("o") at t = 0.1, earlier than our estimate.
    l.sync(5, 0.1);
    expect(l.sample(0.12).oh).toBeGreaterThan(0);
    expect(l.speaking).toBe(true);
  });

  it('stop silences and ignores later syncs', () => {
    const l = new TextLipSync(10);
    l.start('aaaa', 0);
    l.stop();
    l.sync(1, 0);
    expect(l.speaking).toBe(false);
    expect(l.sample(0.05)).toEqual(ZERO_VISEMES);
  });
});

describe('Speaker fallback', () => {
  it('shows a caption when the voice engine fails, without dropping the line', async () => {
    const { Speaker } = await import('../../src/audio/speech');
    const sentences: (string | null)[] = [];
    const errors: unknown[] = [];
    const engine = {
      prepare: () => Promise.reject(new Error('synthesis-failed')),
      visemes: () => ZERO_VISEMES,
      cancel: () => undefined,
    };
    vi.useFakeTimers();
    const speaker = new Speaker(() => engine, { onSentence: (t) => sentences.push(t), onError: (e) => errors.push(e) });
    speaker.enqueue('Hello there');
    await vi.runAllTimersAsync();
    await speaker.whenIdle();
    vi.useRealTimers();
    expect(errors).toHaveLength(1);
    expect(sentences).toEqual(['Hello there', null]);
  });
});
