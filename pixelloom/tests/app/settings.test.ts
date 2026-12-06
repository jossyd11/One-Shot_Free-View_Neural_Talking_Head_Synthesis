import { describe, expect, it, vi } from 'vitest';
import { DEFAULTS, SecretStore, SettingsStore, parseList } from '../../src/app/settings';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length(): number { return this.m.size; }
  clear(): void { this.m.clear(); }
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string): void { this.m.delete(k); }
  setItem(k: string, v: string): void { this.m.set(k, v); }
}

describe('SettingsStore', () => {
  it('starts from defaults and persists changes', () => {
    const storage = new MemoryStorage();
    const a = new SettingsStore(storage, 'k');
    expect(a.value).toEqual(DEFAULTS);
    a.set('zoom', 1.5);
    expect(new SettingsStore(storage, 'k').value.zoom).toBe(1.5);
  });

  it('rejects persisted values of the wrong type and survives corrupt JSON', () => {
    const storage = new MemoryStorage();
    storage.setItem('k', JSON.stringify({ zoom: 'huge', mirror: false, unknownKey: 1 }));
    const s = new SettingsStore(storage, 'k');
    expect(s.value.zoom).toBe(DEFAULTS.zoom);
    expect(s.value.mirror).toBe(false);
    expect('unknownKey' in s.value).toBe(false);
    storage.setItem('k', '{not json');
    expect(new SettingsStore(storage, 'k').value).toEqual(DEFAULTS);
  });

  it('notifies subscribers only on real changes, and reset restores defaults', () => {
    const s = new SettingsStore(new MemoryStorage(), 'k');
    const fn = vi.fn();
    const off = s.subscribe(fn);
    s.set('zoom', DEFAULTS.zoom);
    expect(fn).not.toHaveBeenCalled();
    s.set('zoom', 2);
    expect(fn).toHaveBeenCalledWith(s.value, 'zoom');
    s.reset();
    expect(s.value.zoom).toBe(DEFAULTS.zoom);
    off();
    s.set('zoom', 3);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('never persists secrets', () => {
    const storage = new MemoryStorage();
    new SettingsStore(storage, 'k').set('zoom', 1.2);
    expect(storage.getItem('k')).not.toMatch(/key|token/i);
  });

  it('works without storage', () => {
    const s = new SettingsStore(null);
    s.set('zoom', 2);
    expect(s.value.zoom).toBe(2);
  });
});

describe('SecretStore', () => {
  it('stores, reads and removes secrets', () => {
    const storage = new MemoryStorage();
    const s = new SecretStore(storage);
    s.set('aiKey', 'sk-123');
    expect(s.get('aiKey')).toBe('sk-123');
    s.set('aiKey', '');
    expect(storage.length).toBe(0);
    expect(new SecretStore(null).get('aiKey')).toBe('');
  });
});

describe('parseList', () => {
  it('splits on commas/newlines, trims and lowercases', () => {
    expect(parseList(' NightBot, streamelements\n\n Foo ,')).toEqual(['nightbot', 'streamelements', 'foo']);
  });
});
