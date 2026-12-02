import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Speaker } from '../../src/audio/speech';
import type { ChatMessage } from '../../src/chat/types';

const streamMock = vi.fn<(...args: unknown[]) => AsyncGenerator<string>>();
vi.mock('../../src/llm/LlmClient', () => ({ streamChat: (...a: unknown[]) => streamMock(...a) }));

const { StreamerBrain, buildMessages, IDLE_PROMPT } = await import('../../src/llm/StreamerBrain');
type BrainConfig = import('../../src/llm/StreamerBrain').BrainConfig;

async function* tokens(...parts: string[]): AsyncGenerator<string> {
  for (const p of parts) yield p;
}

const msg = (text: string, o: Partial<ChatMessage> = {}): ChatMessage => ({
  id: Math.random().toString(36), platform: 'twitch', user: 'viewer', color: null, text, ts: Date.now(),
  isMod: false, isSub: false, isHost: false, ...o,
});

const config = (o: Partial<BrainConfig> = {}): BrainConfig => ({
  trigger: 'mention', commandPrefix: '!ask', personaName: 'Loomie', blocklist: ['forbidden'], ignoreUsers: [],
  systemPrompt: 'You are {name}.', cooldownMs: 5000, idleChatter: false, idleChatterMs: 60_000, ...o,
});

function setup(cfg: Partial<BrainConfig> = {}) {
  const spoken: string[] = [];
  const speaker = { enqueue: (t: string) => spoken.push(t), whenIdle: () => Promise.resolve(), cancel: vi.fn() } as unknown as Speaker;
  const states: string[] = [];
  const emotions: string[] = [];
  const brain = new StreamerBrain({
    config: () => config(cfg),
    endpoint: () => ({ url: '/api/llm', headers: {}, model: '' }),
    speaker,
    onState: (s) => states.push(s),
    onEmotion: (e) => emotions.push(e),
  });
  brain.setEnabled(true);
  return { brain, spoken, states, emotions, speaker };
}

beforeEach(() => {
  streamMock.mockReset();
});

describe('buildMessages', () => {
  it('fills the persona name and labels viewer chat as untrusted', () => {
    const m = buildMessages(config(), [], msg('hi', { user: 'Bob' }), 'hi');
    expect(m[0]).toEqual({ role: 'system', content: 'You are Loomie.' });
    expect(m.at(-1)!.content).toBe('[Viewer chat · twitch · Bob] hi');
  });
  it('labels the host and passes idle prompts through', () => {
    expect(buildMessages(config(), [], msg('x', { isHost: true }), 'x').at(-1)!.content).toMatch(/^\[Streamer/);
    expect(buildMessages(config(), [], null, IDLE_PROMPT).at(-1)!.content).toBe(IDLE_PROMPT);
  });
  it('includes bounded memory', () => {
    const memory = Array.from({ length: 30 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', content: `${i}` }));
    expect(buildMessages(config(), memory, null, 'q')).toHaveLength(1 + 12 + 1);
  });
});

describe('StreamerBrain', () => {
  it('ignores messages while disabled', () => {
    const { brain } = setup();
    brain.setEnabled(false);
    expect(brain.offer(msg('@Loomie hi'))).toBe(false);
  });

  it('answers a mention: streams, splits sentences, strips emotion tags', async () => {
    streamMock.mockImplementation(() => tokens('[happy] Hey there, ', 'great to see you! ', 'Welcome in.'));
    const { brain, spoken, emotions, states } = setup();
    expect(brain.offer(msg('@Loomie hi'))).toBe(true);
    brain.tick();
    await vi.waitFor(() => expect(states.at(-1)).toBe('listening'));
    expect(spoken).toEqual(['Hey there, great to see you!', 'Welcome in.']);
    expect(emotions).toEqual(['happy']);
    expect(states).toContain('thinking');
    expect(states).toContain('speaking');
  });

  it('respects cooldown between replies, but not for the host', async () => {
    streamMock.mockImplementation(() => tokens('Sure thing, friend.'));
    const { brain, spoken, states } = setup();
    brain.offer(msg('@Loomie one'));
    brain.tick();
    await vi.waitFor(() => expect(states.at(-1)).toBe('listening'));
    brain.offer(msg('@Loomie two'));
    brain.tick();
    expect(streamMock).toHaveBeenCalledTimes(1);
    brain.offer(msg('host question', { isHost: true }));
    brain.tick();
    await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(spoken).toHaveLength(2));
  });

  it('drops a reply that contains blocked words', async () => {
    streamMock.mockImplementation(() => tokens('This is fine to say. ', 'But this is forbidden content. ', 'And more.'));
    const { brain, spoken, states } = setup();
    brain.offer(msg('@Loomie go'));
    brain.tick();
    await vi.waitFor(() => expect(states.at(-1)).toBe('listening'));
    expect(spoken).toEqual(['This is fine to say.']);
  });

  it('reports errors and backs off', async () => {
    streamMock.mockImplementation(() => {
      throw new Error('AI request failed (500).');
    });
    const { brain, states } = setup();
    brain.offer(msg('@Loomie hi'));
    brain.tick();
    await vi.waitFor(() => expect(states).toContain('error'));
    brain.offer(msg('@Loomie again'));
    brain.tick();
    expect(streamMock).toHaveBeenCalledTimes(1);
  });

  it('idle chatter speaks up when chat is quiet', async () => {
    streamMock.mockImplementation(() => tokens('Anyone still here?'));
    const { brain, spoken } = setup({ idleChatter: true, idleChatterMs: 1000, cooldownMs: 0 });
    brain.tick(Date.now() + 5000);
    await vi.waitFor(() => expect(spoken).toEqual(['Anyone still here?']));
    const sentMessages = streamMock.mock.calls[0]![1] as { content: string }[];
    expect(sentMessages.at(-1)!.content).toBe(IDLE_PROMPT);
  });

  it('answer() forces a reply even without a trigger', async () => {
    streamMock.mockImplementation(() => tokens('Good question honestly.'));
    const { brain, spoken } = setup({ trigger: 'command' });
    brain.answer(msg('no prefix here'));
    brain.tick();
    await vi.waitFor(() => expect(spoken).toEqual(['Good question honestly.']));
  });

  it('stop() clears the queue and cancels speech', () => {
    const { brain, speaker } = setup();
    brain.offer(msg('@Loomie a'));
    brain.offer(msg('@Loomie b'));
    expect(brain.pending).toBe(2);
    brain.stop();
    expect(brain.pending).toBe(0);
    expect(speaker.cancel).toHaveBeenCalled();
  });
});
