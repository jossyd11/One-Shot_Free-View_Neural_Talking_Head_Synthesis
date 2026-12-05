import type { SettingsStore, ThemePref } from '../app/settings';
import { revealTheme } from './fx';

export type ResolvedTheme = 'light' | 'dark';

/** Turns the user's preference into the theme to render. */
export const resolveTheme = (pref: ThemePref, systemPrefersDark: boolean): ResolvedTheme =>
  pref === 'system' ? (systemPrefersDark ? 'dark' : 'light') : pref;

/** The explicit theme the toggle button switches to from the current one. */
export const nextTheme = (current: ResolvedTheme): ResolvedTheme => (current === 'dark' ? 'light' : 'dark');

const META_COLOR: Record<ResolvedTheme, string> = { light: '#ffffff', dark: '#0a0a0a' };

/**
 * Applies the theme to <html data-theme> and keeps it in sync with settings and, in "system"
 * mode, with the OS preference. index.html runs a tiny inline copy of this before first paint
 * so there is no flash of the wrong theme.
 */
export function bindTheme(store: SettingsStore, toggle: HTMLElement | null): { toggle: () => void } {
  const mql = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  const current = (): ResolvedTheme => resolveTheme(store.value.theme, !!mql?.matches);

  const apply = (): void => {
    const theme = current();
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META_COLOR[theme]);
    if (toggle) {
      const label = `Switch to ${nextTheme(theme)} mode (T)`;
      toggle.title = label;
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('aria-pressed', String(theme === 'dark'));
    }
  };

  store.subscribe((_s, key) => key === 'theme' && apply());
  mql?.addEventListener('change', () => store.value.theme === 'system' && apply());
  // The reveal starts from the toggle (or from where it was clicked).
  const flip = (e?: MouseEvent): void => {
    const r = toggle?.getBoundingClientRect();
    const x = e && e.clientX ? e.clientX : r ? r.left + r.width / 2 : undefined;
    const y = e && e.clientY ? e.clientY : r ? r.top + r.height / 2 : undefined;
    revealTheme(() => store.set('theme', nextTheme(current())), x, y);
  };
  toggle?.addEventListener('click', (e) => flip(e));
  apply();
  return { toggle: () => flip() };
}
