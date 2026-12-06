import type { SecretKey, SecretStore, Settings, SettingsStore } from '../app/settings';
import { $$ } from './dom';
import { tr } from '../i18n';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * Declarative two-way binding between markup and the settings store:
 *  - [data-setting="key"]       inputs, selects, textareas, checkboxes, ranges
 *  - [data-out="key"]           live value readouts (optional data-unit suffix)
 *  - [data-seg="key"] > [data-value] segmented controls
 *  - [data-show="key=value"]    conditional sections
 *  - [data-secret="key"]        session-only secrets (never touch localStorage)
 */
export function bindSettings(store: SettingsStore, secrets: SecretStore): void {
  const fields = $$<Field>('[data-setting]');
  const segs = $$('[data-seg]');
  const shows = $$('[data-show]');
  const outs = $$<HTMLOutputElement>('[data-out]');

  const sync = (): void => {
    const s = store.value as unknown as Record<string, unknown>;
    for (const el of fields) {
      if (document.activeElement === el && el.type !== 'checkbox' && el.type !== 'range') continue; // don't fight the caret
      const val = s[el.dataset.setting!];
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = Boolean(val);
      else if (el.value !== String(val)) el.value = String(val);
    }
    for (const o of outs) {
      const val = s[o.dataset.out!];
      if (typeof val === 'number') o.textContent = `${Number.isInteger(val) ? val : val.toFixed(2)}${o.dataset.unit ?? ''}`;
    }
    for (const seg of segs) {
      for (const b of $$('[data-value]', seg)) b.classList.toggle('active', b.dataset.value === String(s[seg.dataset.seg!]));
    }
    for (const el of shows) {
      const [k, v] = el.dataset.show!.split('=');
      el.hidden = String(s[k!]) !== v;
    }
  };

  for (const el of fields) {
    const key = el.dataset.setting as keyof Settings;
    const isText = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ['text', 'url', 'password'].includes(el.type));
    const handler = (): void => {
      let v: unknown;
      if (el instanceof HTMLInputElement && el.type === 'checkbox') v = el.checked;
      else if (el instanceof HTMLInputElement && el.type === 'range') v = Number(el.value);
      else v = el.value;
      store.set(key, v as never);
    };
    // Text: commit on input (persist as you type) but sync back only on blur.
    el.addEventListener(isText || el.type === 'range' ? 'input' : 'change', handler);
    if (isText) el.addEventListener('blur', sync);
  }
  for (const seg of segs) {
    seg.setAttribute('role', 'radiogroup');
    for (const b of $$('[data-value]', seg)) {
      b.setAttribute('type', 'button');
      b.addEventListener('click', () => store.set(seg.dataset.seg as keyof Settings, b.dataset.value as never));
    }
  }
  for (const el of $$<HTMLInputElement>('[data-secret]')) {
    const key = el.dataset.secret as SecretKey;
    el.value = secrets.get(key);
    el.addEventListener('input', () => secrets.set(key, el.value.trim()));
  }
  store.subscribe(sync);
  sync();
}

export function bindTabs(onChange?: (tab: string) => void): (tab: string) => void {
  const tabs = $$('.tab');
  const select = (name: string): void => {
    for (const t of tabs) {
      const on = t.dataset.tab === name;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', String(on));
    }
    $$('.tab-body').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
    onChange?.(name);
  };
  for (const tab of tabs) tab.addEventListener('click', () => select(tab.dataset.tab!));
  return select;
}

const METERS: [string, string][] = [
  ['jawOpen', tr('Mouth open')],
  ['mouthSmile', tr('Smile')],
  ['eyeBlink', tr('Blink')],
  ['browInnerUp', tr('Brows up')],
  ['mouthPucker', tr('Pucker')],
  ['cheekPuff', tr('Cheek puff')],
];

export class Meters {
  private bars = new Map<string, { fill: HTMLElement; val: HTMLElement }>();

  constructor(host: HTMLElement) {
    for (const [key, label] of METERS) {
      const row = document.createElement('div');
      row.className = 'meter';
      const name = document.createElement('span');
      name.textContent = label;
      const bar = document.createElement('div');
      bar.className = 'bar';
      const fill = document.createElement('i');
      bar.appendChild(fill);
      const val = document.createElement('span');
      val.className = 'val';
      val.textContent = '0';
      row.append(name, bar, val);
      host.appendChild(row);
      this.bars.set(key, { fill, val });
    }
  }

  update(b: Record<string, number>): void {
    const get = (k: string): number => {
      if (k === 'mouthSmile') return ((b.mouthSmileLeft ?? 0) + (b.mouthSmileRight ?? 0)) / 2;
      if (k === 'eyeBlink') return ((b.eyeBlinkLeft ?? 0) + (b.eyeBlinkRight ?? 0)) / 2;
      return b[k] ?? 0;
    };
    for (const [k, { fill, val }] of this.bars) {
      const v = Math.min(1, get(k));
      fill.style.width = `${(v * 100).toFixed(0)}%`;
      val.textContent = v.toFixed(2);
    }
  }
}
