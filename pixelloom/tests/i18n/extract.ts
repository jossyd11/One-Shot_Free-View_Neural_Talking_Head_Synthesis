/**
 * Collects the English interface strings the same way src/i18n translates them: text nodes and
 * labels (title, placeholder, aria-label, alt) of both pages, plus every t('...') call in src/.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');
export const PAGES = ['index.html', 'pixpako/index.html'];
const SKIP_TAGS = new Set(['script', 'style', 'svg', 'symbol', 'code', 'kbd', 'textarea']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'use', 'path', 'circle', 'rect']);
const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];

export const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();

const decode = (s: string): string =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&middot;/g, '·')
    .replace(/&times;/g, '×')
    .replace(/&hellip;/g, '…')
    .replace(/&rarr;/g, '→')
    .replace(/&larr;/g, '←')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));

/** Keys of elements translated as a whole (data-i18n-html="key"), with their English HTML. */
export function htmlBlocks(file: string): Map<string, string> {
  const html = readFileSync(join(ROOT, file), 'utf8');
  const out = new Map<string, string>();
  const re = /<([a-z][\w-]*)([^>]*?)\sdata-i18n-html="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/g;
  for (let m = re.exec(html); m; m = re.exec(html)) out.set(m[3]!, norm(m[5]!));
  return out;
}

/** Context keys (data-i18n="key") on one page. */
export function contextKeys(file: string): string[] {
  const html = readFileSync(join(ROOT, file), 'utf8');
  return [...html.matchAll(/\sdata-i18n="([^"]+)"/g)].map((m) => m[1]!);
}

/** Strings on one HTML page (only the <body>; the <head> is handled by the share-card tags). */
export function htmlStrings(file: string): string[] {
  const html = readFileSync(join(ROOT, file), 'utf8');
  const body = html.slice(html.indexOf('<body'));
  const out = new Set<string>();
  const stack: string[] = [];
  let skip = 0;
  let noI18n = 0;
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g;
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const [tok, tag, attrs, text] = m;
    if (text !== undefined) {
      if (skip || noI18n) continue;
      const s = norm(decode(text));
      if (/[A-Za-z]/.test(s)) out.add(s);
      continue;
    }
    if (!tag || tok.startsWith('<!--')) continue;
    const name = tag.toLowerCase();
    if (tok.startsWith('</')) {
      const i = Math.max(stack.lastIndexOf(name), stack.lastIndexOf(`${name}!`));
      if (i >= 0) {
        for (const popped of stack.splice(i)) {
          if (SKIP_TAGS.has(popped)) skip--;
          if (popped.endsWith('!')) noI18n--;
        }
      }
      continue;
    }
    if (!skip && !noI18n) {
      for (const a of ATTRS) {
        const am = new RegExp(`\\s${a}="([^"]*)"`).exec(attrs ?? '');
        if (am && /[A-Za-z]/.test(am[1]!)) out.add(norm(decode(am[1]!)));
      }
    }
    if (VOID.has(name) || tok.endsWith('/>')) continue;
    const marker = /\sdata-(no-i18n|i18n-html|i18n)[\s=>]/.test(`${attrs ?? ''} `) ? `${name}!` : name;
    stack.push(marker);
    if (SKIP_TAGS.has(name)) skip++;
    if (marker.endsWith('!')) noI18n++;
  }
  return [...out];
}

function walk(dir: string, files: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, files);
    else if (/\.ts$/.test(f) && !/\.worker\.ts$/.test(f)) files.push(p);
  }
  return files;
}

/** English strings passed to tr() in the source (single, double or back quotes without ${}). */
export function codeStrings(): { text: string; file: string }[] {
  const out: { text: string; file: string }[] = [];
  const re = /\btr\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g;
  for (const file of walk(join(ROOT, 'src'))) {
    if (file.includes(`${'i18n'}`)) continue;
    const src = readFileSync(file, 'utf8');
    for (let m = re.exec(src); m; m = re.exec(src)) {
      const raw = m[1] ?? m[2] ?? m[3] ?? '';
      const text = raw.replace(/\\(['"`\\])/g, '$1').replace(/\\n/g, '\n');
      out.push({ text, file: file.slice(ROOT.length + 1) });
    }
  }
  return out;
}

/** Strings that are the same in every language (brand names, units, symbols). */
export const UNTRANSLATED = new Set([
  'PIXELLOOM',
  'PIXPAKO',
  'PIX',
  'PAKO',
  'LOOM',
  'PIXEL',
  'Loomie',
  'Chagy',
  'Pizzarophuges',
  'Twitch',
  'YouTube',
  'TikTok',
  'Facebook',
  'OBS',
  'IPFS',
  'VRM',
  'GLB',
  'WHIP',
  'MediaPipe',
  'BPM',
  'FPS',
  'OK',
  // OpenAI voice ids, model names and plain technical labels.
  'alloy',
  'ash',
  'coral',
  'echo',
  'fable',
  'nova',
  'onyx',
  'sage',
  'shimmer',
  'gpt-4o-mini · llama3.2 · …',
  '-- fps',
  'Xbox / PS / Switch',
  'Krampus',
  'Prime',
  // Chat commands and sample names that viewers type exactly.
  'join',
  'viewer1',
]);
