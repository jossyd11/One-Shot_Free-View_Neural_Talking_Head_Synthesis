import { describe, expect, it } from 'vitest';
import { wrapText } from '../../src/output/text';
import { EmotionTimeline } from '../../src/avatar/EmotionTimeline';

const mono = (s: string): number => s.length * 10; // 10px per char

describe('wrapText', () => {
  it('wraps at word boundaries', () => {
    expect(wrapText('the quick brown fox', 100, mono)).toEqual(['the quick', 'brown fox']);
  });
  it('hard-breaks words wider than the box', () => {
    expect(wrapText('abcdefghijklmnop', 50, mono, 5)).toEqual(['abcde', 'fghij', 'klmno', 'p']);
  });
  it('keeps the newest lines when over the limit', () => {
    const lines = wrapText('one two three four five six', 40, mono, 2);
    expect(lines).toEqual(['…five', 'six']);
  });
  it('handles empty input', () => {
    expect(wrapText('   ', 100, mono)).toEqual([]);
  });
});

describe('EmotionTimeline', () => {
  it('ramps in, holds, fades and expires', () => {
    const e = new EmotionTimeline(0.2, 1, 0.5, 1);
    expect(e.sample(0)).toBeNull();
    e.trigger('happy', 0);
    expect(e.sample(0.1)).toEqual({ name: 'happy', weight: 0.5 });
    expect(e.sample(0.8)!.weight).toBe(1);
    expect(e.sample(1.45)!.weight).toBeCloseTo(0.5);
    expect(e.sample(2)).toBeNull();
    expect(e.sample(0.5)).toBeNull(); // stays expired
  });
  it('a new trigger replaces the current emotion', () => {
    const e = new EmotionTimeline();
    e.trigger('sad', 0);
    e.trigger('surprised', 0.1);
    expect(e.sample(1)!.name).toBe('surprised');
    e.clear();
    expect(e.sample(1)).toBeNull();
  });
});
