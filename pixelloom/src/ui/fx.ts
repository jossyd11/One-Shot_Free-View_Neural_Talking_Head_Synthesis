/**
 * Small interaction effects for the design layer (src/premium.css):
 *  - cursor light: interactive surfaces get a soft spot of light under the pointer;
 *  - theme reveal: switching light/dark wipes in as a circle from the toggle.
 * Both are skipped for touch screens or reduced motion, and cost nothing when idle
 * (one delegated pointermove listener, batched to one style write per frame).
 */

const LIT = '.card, .btn, .pp-game, .pp-lvl, .pp-mode, .dock-btn, .icon-btn, .track, .vibe-card';

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function setupFx(root: Document = document): void {
  if (typeof matchMedia !== 'function' || !matchMedia('(pointer: fine)').matches || reducedMotion()) return;
  let target: HTMLElement | null = null;
  let x = 0;
  let y = 0;
  let queued = false;
  const flush = (): void => {
    queued = false;
    if (!target) return;
    const r = target.getBoundingClientRect();
    target.style.setProperty('--mx', `${x - r.left}px`);
    target.style.setProperty('--my', `${y - r.top}px`);
  };
  root.addEventListener(
    'pointermove',
    (e) => {
      const el = (e.target as Element | null)?.closest?.(LIT) as HTMLElement | null;
      if (el && !el.classList.contains('fx-light')) el.classList.add('fx-light');
      target = el;
      x = e.clientX;
      y = e.clientY;
      if (el && !queued) {
        queued = true;
        requestAnimationFrame(flush);
      }
    },
    { passive: true },
  );
}

/**
 * Runs a theme change as a circular reveal centred on (x, y), where supported (Chrome, Edge,
 * Safari 18). Elsewhere, or with reduced motion, the change simply happens.
 */
export function revealTheme(change: () => void, x?: number, y?: number): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (!doc.startViewTransition || reducedMotion()) return change();
  const el = document.documentElement;
  el.style.setProperty('--vt-x', `${x ?? innerWidth - 60}px`);
  el.style.setProperty('--vt-y', `${y ?? 30}px`);
  doc.startViewTransition(change);
}
