import { describe, expect, it } from 'vitest';
import { createSseParser, LlmError, parseChatDelta } from '../../src/llm/sse';
import { SentenceChunker } from '../../src/llm/sentences';
import { extractEmotions, speakable } from '../../src/llm/emotion';

describe('createSseParser', () => {
  it('emits complete events across arbitrary chunk boundaries', () => {
    const out: string[] = [];
    const feed = createSseParser((d) => out.push(d));
    feed('data: {"a"');
    feed(':1}\n');
    feed('\ndata: second\r\n\r\n: comment\n\nevent: x\ndata: third\n\n');
    expect(out).toEqual(['{"a":1}', 'second', 'third']);
  });
  it('joins multi-line data and handles "data:" without a space', () => {
    const out: string[] = [];
    const feed = createSseParser((d) => out.push(d));
    feed('data:line1\ndata: line2\n\n');
    expect(out).toEqual(['line1\nline2']);
  });
});

describe('parseChatDelta', () => {
  it('extracts content deltas', () => {
    expect(parseChatDelta('{"choices":[{"delta":{"content":"Hi"}}]}')).toEqual({ done: false, text: 'Hi' });
    expect(parseChatDelta('{"choices":[{"delta":{"role":"assistant"}}]}')).toEqual({ done: false, text: '' });
  });
  it('recognises [DONE] and ignores junk', () => {
    expect(parseChatDelta('[DONE]')).toEqual({ done: true });
    expect(parseChatDelta('not json')).toEqual({ done: false, text: '' });
  });
  it('throws on provider errors', () => {
    expect(() => parseChatDelta('{"error":{"message":"quota"}}')).toThrow(LlmError);
  });
});

describe('SentenceChunker', () => {
  const run = (tokens: string[], c = new SentenceChunker()): string[] => [...tokens.flatMap((t) => c.push(t)), ...c.flush()];

  it('emits sentences as soon as they complete', () => {
    const c = new SentenceChunker(5);
    expect(c.push('Hello there friend. How')).toEqual(['Hello there friend.']);
    expect(c.push(' are you? ')).toEqual(['How are you?']);
    expect(c.flush()).toEqual([]);
  });
  it('does not split decimals', () => {
    expect(run(['Version 3.5 is out now! ', 'Yay.'], new SentenceChunker(5))).toEqual(['Version 3.5 is out now!', 'Yay.']);
  });
  it('merges very short sentences', () => {
    expect(run(['Hi! Oh wow. That is really cool. '], new SentenceChunker(18))).toEqual(['Hi! Oh wow. That is really cool.']);
  });
  it('splits overly long text at a comma or space', () => {
    const long = `${'word '.repeat(30)}, and ${'more '.repeat(30)}`;
    const parts = run([long], new SentenceChunker(10, 100));
    expect(parts.length).toBeGreaterThan(1);
    parts.forEach((p) => expect(p.length).toBeLessThanOrEqual(100));
  });
  it('flushes the remainder', () => {
    expect(run(['no terminator here'])).toEqual(['no terminator here']);
  });
});

describe('extractEmotions / speakable', () => {
  it('strips emotion tags and returns them', () => {
    expect(extractEmotions('[happy] Hello chat! *laughs* nice')).toEqual({ text: 'Hello chat! nice', emotions: ['happy', 'happy'] });
    expect(extractEmotions('[Surprised] whoa')).toEqual({ text: 'whoa', emotions: ['surprised'] });
  });
  it('removes unknown tags without reporting them', () => {
    expect(extractEmotions('[waves] hi')).toEqual({ text: 'hi', emotions: [] });
  });
  it('makes text TTS-friendly', () => {
    expect(speakable('Check **this** out: https://x.y/z  now')).toBe('Check this out: a link now');
  });
});
