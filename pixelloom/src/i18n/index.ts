/**
 * Interface languages for the studio and PIXPAKO.
 *
 * English text is the key (gettext style): the HTML stays readable English, and code calls
 * tr('Loading {name}…', { name }). At startup, before any other module runs, `translatePage()`
 * swaps every known text node and label (title, placeholder, aria-label, alt) for the chosen
 * language. Unknown strings stay English, so a missing translation never breaks the page.
 * Changing the language saves it and reloads, so text the app sets at runtime is never reset.
 *
 * tests/i18n/i18n.test.ts checks every page string and every tr() call has a translation.
 * Only the chosen language's dictionary is downloaded (English needs none).
 */
export type Dict = Readonly<Record<string, string>>;

export interface Language {
  code: string;
  /** Name in its own language, for the picker. */
  name: string;
}

export const LANGUAGES: readonly Language[] = Object.freeze([
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Español' },
  { code: 'pt', name: 'Português (Brasil)' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
]);

const LOADERS: Record<string, () => Promise<Dict>> = {
  es: () => import('./es').then((m) => m.ES),
  pt: () => import('./pt').then((m) => m.PT),
  fr: () => import('./fr').then((m) => m.FR),
  de: () => import('./de').then((m) => m.DE),
};

export const STORAGE_KEY = 'pixelloom.lang';

/** Picks a supported language: the saved choice, then the browser's preferences, then English. */
export function pickLanguage(saved: string | null, preferred: readonly string[]): string {
  const known = (code: string | null | undefined): string | null => {
    if (!code) return null;
    const base = code.toLowerCase().split('-')[0]!;
    return LANGUAGES.some((l) => l.code === base) ? base : null;
  };
  return known(saved) ?? preferred.map(known).find((c): c is string => !!c) ?? 'en';
}

const readSaved = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

let current: Language = LANGUAGES[0]!;
let dict: Dict = {};

/** Same normalisation for page text and dictionary keys: collapsed whitespace, trimmed. */
export const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Fills {name} placeholders. */
function fill(s: string, vars?: Readonly<Record<string, string | number>>): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Translates an English string (falls back to the English), filling {placeholders}. */
export function tr(english: string, vars?: Readonly<Record<string, string | number>>): string {
  return fill(dict[english] ?? english, vars);
}

export const lang = (): Language => current;

export function setLanguage(code: string, reload = true): void {
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* private mode: the choice lasts this page view */
  }
  if (reload) location.reload();
}

/** Number formatting in the interface language (1,234 / 1.234 / 1 234). */
export const fmtNumber = (n: number, opts?: Intl.NumberFormatOptions): string => n.toLocaleString(current.code === 'pt' ? 'pt-BR' : current.code, opts);

const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'] as const;
const SKIP = new Set(['SCRIPT', 'STYLE', 'SVG', 'SYMBOL', 'CODE', 'KBD', 'TEXTAREA']);

/** Swaps known English text and labels under `root` for the current language. */
export function translatePage(root: ParentNode = document): number {
  if (!Object.keys(dict).length) return 0;
  let n = 0;
  const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const p = node.parentElement;
      if (!p || SKIP.has(p.tagName.toUpperCase()) || p.closest('[data-no-i18n], [data-i18n-html], [data-i18n], svg')) return NodeFilter.FILTER_REJECT;
      return /[A-Za-z]/.test(node.nodeValue ?? '') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const raw = node.nodeValue ?? '';
    const key = norm(raw);
    const tr = dict[key];
    if (tr === undefined) continue;
    // Keep the spacing around the text (it separates it from neighbouring <kbd>, <b>...).
    const lead = /^\s/.test(raw) ? ' ' : '';
    const trail = /\s$/.test(raw) ? ' ' : '';
    node.nodeValue = lead + tr + trail;
    n++;
  }
  const scope = root as ParentNode & { querySelectorAll: Document['querySelectorAll'] };
  for (const a of ATTRS) {
    for (const el of scope.querySelectorAll(`[${a}]`)) {
      const v = el.getAttribute(a);
      const tr = v ? dict[norm(v)] : undefined;
      if (tr !== undefined) {
        el.setAttribute(a, tr);
        n++;
      }
    }
  }
  // Context keys for words that mean different things on different pages ("Play" a song / a game):
  // <button data-i18n="Play (game)">…Play</button> replaces the element's own text.
  for (const el of scope.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const tr = dict[el.dataset.i18n!];
    const node = [...el.childNodes].find((c) => c.nodeType === 3 && /\S/.test(c.nodeValue ?? ''));
    if (tr !== undefined && node) {
      node.nodeValue = tr;
      n++;
    }
  }
  // Elements whose whole content is one sentence with markup (e.g. "Hold <kbd>S</kbd>, then jump").
  for (const el of scope.querySelectorAll<HTMLElement>('[data-i18n-html]')) {
    const key = el.dataset.i18nHtml!;
    const tr = dict[key];
    if (tr !== undefined) {
      el.innerHTML = tr; // trusted: our own dictionaries, never user input
      n++;
    }
  }
  return n;
}

async function init(code: string): Promise<void> {
  current = LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]!;
  try {
    dict = (await LOADERS[current.code]?.()) ?? {};
  } catch {
    // Offline before this language was ever downloaded: stay in English rather than fail.
    current = LANGUAGES[0]!;
    dict = {};
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = current.code === 'pt' ? 'pt-BR' : current.code;
    translatePage();
  }
}

/**
 * Runs once, on the first import of each page, before the app reads or sets any text: the
 * top-level await makes every module that imports this one wait for the dictionary.
 */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // Pages marked <html data-i18n-off> are English-only for now: no dictionary download, no mixed language.
  if (document.documentElement.hasAttribute('data-i18n-off')) await init('en');
  else await init(pickLanguage(readSaved(), navigator.languages ?? [navigator.language]));
}

/** For tests: use a dictionary directly. */
export function useDictionary(code: string, d: Dict): void {
  current = LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]!;
  dict = d;
}

/** Fills a <select> with the languages and switches (with a reload) on change. */
export function bindLanguagePicker(select: HTMLSelectElement | null): void {
  if (!select) return;
  select.replaceChildren(...LANGUAGES.map((l) => Object.assign(document.createElement('option'), { value: l.code, textContent: l.name })));
  select.value = current.code;
  select.addEventListener('change', () => setLanguage(select.value));
}
