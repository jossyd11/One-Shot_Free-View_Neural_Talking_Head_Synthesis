import { describe, expect, it } from 'vitest';
import { DE } from '../../src/i18n/de';
import { ES } from '../../src/i18n/es';
import { FR } from '../../src/i18n/fr';
import { LANGUAGES, pickLanguage, tr, useDictionary, type Dict } from '../../src/i18n';
import { PT } from '../../src/i18n/pt';
import { codeStrings, contextKeys, htmlBlocks, htmlStrings, PAGES, UNTRANSLATED } from './extract';

/** Keys looked up with a variable (tr(move), tr(mood)...), so the source scan can't see them. */
export const DYNAMIC = [
  // Camera moves (src/pixpako/input/motion.ts MoveName), shown as live feedback.
  'Left', 'Right', 'Run', 'Jump', 'Squat', 'Duck', 'Kick', 'Punch', 'Block', 'Dance',
  // Song moods and key modes (src/music/analysis.ts).
  'Upbeat', 'Intense', 'Chill', 'Moody', 'major', 'minor',
];

const DICTS: Record<string, Dict> = { es: ES, pt: PT, fr: FR, de: DE };

/** Every English string the interface can show. */
function allKeys(): string[] {
  const keys = new Set<string>();
  for (const page of PAGES) {
    for (const s of htmlStrings(page)) keys.add(s);
    for (const k of htmlBlocks(page).keys()) keys.add(k);
    for (const k of contextKeys(page)) keys.add(k);
  }
  for (const { text } of codeStrings()) keys.add(text);
  for (const k of DYNAMIC) keys.add(k);
  // Brand names, numbers, URLs and code-like strings stay as they are.
  return [...keys].filter((k) => !UNTRANSLATED.has(k) && /[A-Za-z]{2}/.test(k) && !/^(https?|wss?|ipfs):\/\//.test(k) && !/^[\w-]+\.(glb|vrm|png|js|json)$/.test(k));
}

const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
const tags = (s: string): string[] => [...s.matchAll(/<\/?([a-z]+)/g)].map((m) => m[1]!).sort();

describe('interface languages', () => {
  const keys = allKeys();

  it('finds the strings of both pages and the code', () => {
    expect(keys.length).toBeGreaterThan(700);
    expect(keys).toContain('Choose a game');
    expect(keys).toContain('Krampus Raid');
    expect(keys).toContain('pp.headline');
    expect(keys).toContain('hero:hint');
    expect(keys).toContain('Play (game)');
  });

  for (const [code, dict] of Object.entries(DICTS)) {
    describe(code, () => {
      it('translates every interface string', () => {
        const missing = keys.filter((k) => dict[k] === undefined);
        expect(missing, `${missing.length} missing in ${code}`).toEqual([]);
      });

      it('keeps the same {placeholders} and HTML tags as the English', () => {
        const blocks = new Map<string, string>();
        for (const page of PAGES) for (const [k, v] of htmlBlocks(page)) blocks.set(k, v);
        const bad: string[] = [];
        for (const [k, v] of Object.entries(dict)) {
          const english = blocks.get(k) ?? k;
          if (placeholders(english).join() !== placeholders(v).join()) bad.push(`${k} → ${v} (placeholders)`);
          if (tags(english).join() !== tags(v).join()) bad.push(`${k} → ${v} (tags)`);
        }
        expect(bad).toEqual([]);
      });

      it('has no leftover entries for strings that no longer exist', () => {
        const known = new Set(keys);
        expect(Object.keys(dict).filter((k) => !known.has(k))).toEqual([]);
      });
    });
  }

  it('picks the saved language, then the browser language, then English', () => {
    expect(pickLanguage('de', ['es-ES'])).toBe('de');
    expect(pickLanguage(null, ['pt-BR', 'en'])).toBe('pt');
    expect(pickLanguage('xx', ['ja-JP', 'fr-CA'])).toBe('fr');
    expect(pickLanguage(null, ['ja-JP'])).toBe('en');
    expect(LANGUAGES.map((l) => l.code)).toEqual(['en', 'es', 'pt', 'fr', 'de']);
  });

  it('fills placeholders and falls back to English', () => {
    useDictionary('es', { 'Hello {name}': 'Hola {name}' });
    expect(tr('Hello {name}', { name: 'Ana' })).toBe('Hola Ana');
    expect(tr('Not translated {n}', { n: 3 })).toBe('Not translated 3');
    useDictionary('en', {});
    expect(tr('Hello {name}', { name: 'Ana' })).toBe('Hello Ana');
  });
});
