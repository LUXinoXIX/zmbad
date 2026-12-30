import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { EN } from '../src/shared/en';
import { setLang, tr } from '../src/shared/i18n';

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !/(i18n|\ben|\.d)\.ts$/.test(f) ? [p] : []; });

/** Nájde kľúče všetkých tr('…') a tr`…` aj vnorených. */
function keys(src: string): string[] {
  const out: string[] = [];
  const template = (i: number): number => { // i je za úvodným `; vráti miesto za koncovým `
    let k = ''; let n = 0;
    while (src[i] !== '`') {
      if (src[i] === '\\') { k += src[i + 1] === 'n' ? '\n' : src[i + 1]; i += 2; } else if (src.startsWith('${', i)) {
        k += `{${n++}}`; i += 2;
        for (let depth = 1; depth;) { const c = src[i]!; if (c === "'") { i++; while (src[i] !== "'") i += src[i] === '\\' ? 2 : 1; i++; } else if (c === '`') i = template(i + 1).valueOf(); else { if (c === '{') depth++; if (c === '}') depth--; i++; } }
      } else k += src[i++];
    }
    last = k; return i + 1;
  };
  let last = '';
  for (const m of src.matchAll(/\btr(\('|`)/g)) {
    let i = m.index + m[0].length;
    if (m[1] === '`') { template(i); out.push(last.trim()); continue; }
    let k = '';
    while (src[i] !== "'") { if (src[i] === '\\') { k += src[i + 1] === 'n' ? '\n' : src[i + 1]; i += 2; } else k += src[i++]; }
    out.push(k.trim());
  }
  return out;
}
const used = walk('src').flatMap((f) => keys(readFileSync(f, 'utf8')));
const slots = (s: string) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join();

afterEach(() => setLang('sk'));
test('každý text v programe má anglický preklad s rovnakými hodnotami', () => {
  expect(used.length).toBeGreaterThan(1500);
  expect([...new Set(used)].filter((k) => k && EN[k] === undefined)).toEqual([]);
  for (const [k, v] of Object.entries(EN)) expect(slots(v), k).toBe(slots(k));
  expect(Object.values(EN).filter((v) => /[áäčďéíĺľňóôŕšťúýž]/i.test(v))).toEqual([]);
});
test('preklad zachová medzery a dosadí hodnoty, slovenčina ostáva bez zmeny', () => {
  expect(tr(' z ')).toBe(' z ');
  expect(tr`Doména ${'a{0}'} na serveri neexistuje.`).toBe('Doména a{0} na serveri neexistuje.');
  setLang('en');
  expect(tr(' z ')).toBe(' of ');
  expect(tr`Doména ${'a{0}$&'} na serveri neexistuje.`).toBe('Domain a{0}$& does not exist on the server.');
  expect(tr('text, ktorý v slovníku nie je')).toBe('text, ktorý v slovníku nie je');
});
