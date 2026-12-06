import { tr } from '../i18n';
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`Missing element: ${sel}`);
  return el;
};

export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T[] =>
  Array.from(root.querySelectorAll<T>(sel));

export function toast(message: string, kind: 'info' | 'ok' | 'error' = 'info', ms = 3200): void {
  const host = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message; // textContent: messages may include untrusted server/error strings
  host.appendChild(el);
  while (host.children.length > 4) host.firstElementChild?.remove();
  setTimeout(() => el.remove(), ms);
}

export function friendlyError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError') return tr('Permission denied. Allow camera/microphone access in your browser and try again.');
    if (err.name === 'NotFoundError') return tr('No matching device found. Plug one in and try again.');
    if (err.name === 'NotReadableError') return tr('The device is busy in another app. Close it and retry.');
    if (err.name === 'OverconstrainedError') return tr('The selected device is unavailable. Pick another one.');
  }
  return err instanceof Error ? err.message : String(err);
}

export type ChipTone = '' | 'on' | 'warn' | 'busy' | 'err';

export function setChip(id: string, text: string, tone: ChipTone): void {
  const el = $(id);
  el.className = `chip ${tone}`.trim();
  const dot = document.createElement('i');
  dot.className = 'dot';
  el.replaceChildren(dot, text);
}

export function setStatus(id: string, text: string, tone: '' | 'on' | 'busy' | 'err'): void {
  const el = $(id);
  el.className = `status ${tone}`.trim();
  el.textContent = text;
}

/** Fill a <select> with options while keeping the first ("default") option. */
export function fillSelect(select: HTMLSelectElement, items: { value: string; label: string }[], current: string): void {
  select.length = 1;
  for (const it of items) select.add(new Option(it.label, it.value));
  select.value = items.some((i) => i.value === current) ? current : '';
}
