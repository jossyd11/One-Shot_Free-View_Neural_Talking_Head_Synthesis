import { describe, expect, it, vi } from 'vitest';
import { ChatHub, localMessage } from '../../src/chat/ChatHub';
import type { ChatSource } from '../../src/chat/types';

describe('ChatHub', () => {
  it('de-duplicates by id and notifies listeners', () => {
    const hub = new ChatHub();
    const fn = vi.fn();
    hub.onMessage(fn);
    const m = localMessage('hi');
    hub.push(m);
    hub.push(m);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(hub.history).toHaveLength(1);
  });

  it('bounds history', () => {
    const hub = new ChatHub(3);
    for (let i = 0; i < 5; i++) hub.push(localMessage(`m${i}`));
    expect(hub.history.map((m) => m.text)).toEqual(['m2', 'm3', 'm4']);
    expect(hub.recent(2).map((m) => m.text)).toEqual(['m3', 'm4']);
  });

  it('replaces a source of the same platform and detaches cleanly', () => {
    const hub = new ChatHub();
    const make = (): ChatSource => ({ platform: 'twitch', state: 'idle', connect: vi.fn(), disconnect: vi.fn() });
    const a = make();
    const b = make();
    hub.attach(a);
    hub.attach(b);
    expect(a.disconnect).toHaveBeenCalled();
    expect(b.connect).toHaveBeenCalled();
    hub.detach('twitch');
    expect(b.disconnect).toHaveBeenCalled();
  });

  it('routes source state events with the platform', () => {
    const hub = new ChatHub();
    const fn = vi.fn();
    hub.onState(fn);
    hub.eventsFor('youtube').onState('connected', 'ok');
    expect(fn).toHaveBeenCalledWith('youtube', 'connected', 'ok');
  });

  it('localMessage builds host or viewer messages', () => {
    expect(localMessage('x').isHost).toBe(true);
    expect(localMessage('x', 'Viewer', false)).toMatchObject({ isHost: false, isMod: false, user: 'Viewer', platform: 'local' });
  });
});
