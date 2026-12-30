import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
// @ts-expect-error skript bez typov
import { help } from '../scripts/help.mjs';
import { fold, foldMap } from '../src/renderer/help/search';

const md = readFileSync('src/renderer/help/prirucka.md', 'utf8');
test('príručka má kapitoly, jedinečné odkazy a všetky obrázky s popisom', () => {
  const h = help(md) as { html: string; toc: string };
  const ids = [...h.html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(ids).size).toBe(ids.length);
  expect([...h.toc.matchAll(/href="#([^"]+)"/g)].map((m) => m[1])).toEqual(ids);
  const imgs = [...md.matchAll(/^!\[.+\]\(\.\/(.+)\)$/gm)].map((m) => m[1]!);
  expect(h.html.match(/<figure>/g)?.length).toBe(imgs.length);
  for (const f of imgs) expect(existsSync(`src/renderer/${f}`), f).toBe(true);
});
test('hľadanie nehľadí na diakritiku a vie, kde v texte je', () => {
  expect(fold(' Žiadosť ')).toBe('ziadost');
  const m = foldMap('Keď Šéf'); expect(m.text).toBe('ked sef'); expect(m.at[m.text.indexOf('sef')]).toBe(4);
});
