import { tr } from '../i18n';
/**
 * Keeps both pages usable when the browser or the device misbehaves:
 *  - Graphics resets: phones (iOS Safari especially) drop the WebGL context when a tab is
 *    backgrounded or memory runs low. three.js rebuilds everything on "webglcontextrestored";
 *    this adds the missing UX (a notice while paused, and a reload button if it never comes back).
 *  - Unexpected errors: one calm toast instead of a silently broken page.
 */

const RESTORE_WAIT_MS = 5000;

export interface GpuGuardOptions {
  /** Called when the context is lost / restored (e.g. pause recording, re-apply quality). */
  onLost?: () => void;
  onRestored?: () => void;
}

function notice(): HTMLElement {
  let el = document.getElementById('gpu-notice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gpu-notice';
    el.className = 'gpu-notice';
    el.setAttribute('role', 'alert');
    el.hidden = true;
    document.body.appendChild(el);
  }
  return el;
}

/** Watches one canvas for WebGL context loss. Returns a function that stops watching. */
export function guardGpu(canvas: HTMLCanvasElement, opts: GpuGuardOptions = {}): () => void {
  let timer = 0;
  const onLost = (e: Event): void => {
    // three.js also calls preventDefault (that's what allows a restore); doing it here too is harmless.
    e.preventDefault();
    const el = notice();
    el.replaceChildren(Object.assign(document.createElement('b'), { textContent: tr('Graphics paused') }), document.createTextNode(tr(' The device reset the 3D view. Restoring…')));
    el.hidden = false;
    opts.onLost?.();
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: tr('Reload') });
      btn.addEventListener('click', () => location.reload());
      el.replaceChildren(Object.assign(document.createElement('b'), { textContent: tr('Graphics stopped') }), document.createTextNode(tr(' The device did not give the 3D view back. Your settings are saved.')), btn);
    }, RESTORE_WAIT_MS);
  };
  const onRestored = (): void => {
    clearTimeout(timer);
    notice().hidden = true;
    opts.onRestored?.();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  return () => {
    clearTimeout(timer);
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
  };
}

/** Errors that are expected or harmless and should never reach the user. */
export function isNoise(reason: unknown): boolean {
  const name = reason instanceof Error || reason instanceof DOMException ? reason.name : '';
  const msg = reason instanceof Error || reason instanceof DOMException ? reason.message : String(reason ?? '');
  if (name === 'AbortError') return true; // cancelled downloads, superseded avatar loads
  if (/ResizeObserver loop/i.test(msg)) return true;
  if (/play\(\) request was interrupted|NotAllowedError.*play/i.test(`${name} ${msg}`)) return true; // autoplay rules
  if (/^Script error\.?$/.test(msg)) return true; // cross-origin script, no details
  return false;
}

/**
 * Reports uncaught errors and rejected promises with one toast at a time (at most one every
 * 8 s), and keeps the last few in `window.__pixelloomErrors` for support.
 */
export function reportUnexpectedErrors(toast: (message: string, kind: 'error', ms: number) => void, now: () => number = () => Date.now()): (reason: unknown) => boolean {
  const log: string[] = [];
  (window as unknown as { __pixelloomErrors: string[] }).__pixelloomErrors = log;
  let last = -Infinity;
  const report = (reason: unknown): boolean => {
    if (isNoise(reason)) return false;
    const msg = reason instanceof Error ? reason.message : String(reason);
    log.push(`${new Date(now()).toISOString()} ${msg}`.slice(0, 300));
    if (log.length > 20) log.shift();
    console.error(reason);
    if (now() - last < 8000) return false;
    last = now();
    toast(tr("Something went wrong: {v}. If the page misbehaves, reload it. Your settings are saved.", { v: msg.slice(0, 140) }), 'error', 7000);
    return true;
  };
  window.addEventListener('error', (e) => {
    // Resource load errors (img/script) bubble here without an error object; they're handled where loaded.
    if (e.error || e.message) report(e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e) => report(e.reason));
  return report;
}
