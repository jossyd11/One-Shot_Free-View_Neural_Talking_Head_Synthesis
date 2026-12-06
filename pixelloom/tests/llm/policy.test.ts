import { describe, expect, it } from 'vitest';
import { classify, containsBlocked, pickNext, priorityOf, type Pending, type PolicyConfig } from '../../src/llm/policy';
import type { ChatMessage } from '../../src/chat/types';

const msg = (text: string, o: Partial<ChatMessage> = {}): ChatMessage => ({
  id: Math.random().toString(36), platform: 'twitch', user: 'viewer', color: null, text, ts: 0,
  isMod: false, isSub: false, isHost: false, ...o,
});
const cfg = (o: Partial<PolicyConfig> = {}): PolicyConfig => ({
  trigger: 'mention', commandPrefix: '!ask', personaName: 'Loomie', blocklist: [], ignoreUsers: ['nightbot'], ...o,
});

describe('containsBlocked', () => {
  it('matches whole words case-insensitively', () => {
    expect(containsBlocked('You are BADWORD!', ['badword'])).toBe(true);
    expect(containsBlocked('notbadwordish', ['badword'])).toBe(false);
  });
  it('catches simple obfuscation', () => {
    expect(containsBlocked('b4dw0rd', ['badword'])).toBe(true);
  });
  it('escapes regex metacharacters in entries', () => {
    expect(containsBlocked('a+b', ['a+b'])).toBe(true);
    expect(containsBlocked('anything', [])).toBe(false);
  });
});

describe('classify', () => {
  it('mention mode needs the persona name as a word', () => {
    expect(classify(msg('hi @Loomie!'), cfg())).toMatchObject({ accept: true, prompt: 'hi @Loomie!' });
    expect(classify(msg('loomie what up'), cfg())).toMatchObject({ accept: true });
    expect(classify(msg('Loomiesque vibes'), cfg())).toEqual({ accept: false, reason: 'not-triggered' });
    expect(classify(msg('hello chat'), cfg())).toEqual({ accept: false, reason: 'not-triggered' });
  });
  it('command mode strips the prefix', () => {
    const c = cfg({ trigger: 'command' });
    expect(classify(msg('!ask what is your favourite game?'), c)).toMatchObject({ accept: true, prompt: 'what is your favourite game?' });
    expect(classify(msg('!ask'), c)).toEqual({ accept: false, reason: 'empty' });
    expect(classify(msg('what?'), c)).toEqual({ accept: false, reason: 'not-triggered' });
  });
  it('all mode accepts anything', () => {
    expect(classify(msg('hello chat'), cfg({ trigger: 'all' }))).toMatchObject({ accept: true });
  });
  it('host messages bypass triggers and the ignore list', () => {
    expect(classify(msg('tell a joke', { isHost: true, user: 'nightbot' }), cfg({ trigger: 'command' }))).toMatchObject({ accept: true, priority: 3 });
  });
  it('rejects ignored users, blocked words and empty text', () => {
    expect(classify(msg('@Loomie hi', { user: 'NightBot' }), cfg())).toEqual({ accept: false, reason: 'ignored-user' });
    expect(classify(msg('@Loomie slur', {}), cfg({ blocklist: ['slur'] }))).toEqual({ accept: false, reason: 'blocked' });
    expect(classify(msg('   '), cfg())).toEqual({ accept: false, reason: 'empty' });
  });
  it('truncates long prompts', () => {
    const d = classify(msg(`@Loomie ${'x'.repeat(500)}`), cfg({ maxPromptChars: 50 }));
    expect(d.accept && d.prompt.length).toBe(51);
  });
});

describe('priority & pickNext', () => {
  it('ranks host > mod > sub > viewer', () => {
    expect(priorityOf(msg('', { isHost: true }))).toBe(3);
    expect(priorityOf(msg('', { isMod: true }))).toBe(2);
    expect(priorityOf(msg('', { isSub: true }))).toBe(1);
    expect(priorityOf(msg(''))).toBe(0);
  });
  it('picks highest priority, then oldest, and drops stale items', () => {
    const p = (text: string, priority: number, queuedAt: number, isHost = false): Pending => ({ msg: msg(text, { isHost }), prompt: text, priority, queuedAt });
    const q = [p('old-viewer', 0, 1000), p('new-viewer', 0, 5000), p('mod', 2, 6000), p('stale', 3, -200_000), p('stale-host', 3, -200_000, true)];
    const { next, rest } = pickNext(q, 10_000);
    expect(next!.prompt).toBe('stale-host'); // host items never go stale
    expect(rest.map((r) => r.prompt)).toEqual(['mod', 'old-viewer', 'new-viewer']);
    expect(pickNext([], 0)).toEqual({ next: null, rest: [] });
  });
});
