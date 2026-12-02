import { describe, expect, it } from 'vitest';
import { nextTheme, resolveTheme } from '../../src/ui/theme';
import { DEFAULTS, SettingsStore } from '../../src/app/settings';

describe('theme', () => {
  it('defaults to the light (white and black) theme', () => {
    expect(DEFAULTS.theme).toBe('light');
    expect(resolveTheme(DEFAULTS.theme, true)).toBe('light');
  });

  it('explicit choices ignore the OS preference', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('system follows the OS preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('the toggle flips between explicit light and dark', () => {
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('light');
  });

  it('persists the choice like any other setting', () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    } as unknown as Storage;
    new SettingsStore(storage, 'k').set('theme', 'dark');
    expect(new SettingsStore(storage, 'k').value.theme).toBe('dark');
  });
});
