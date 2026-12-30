// Obsah vzniká pri zostavení z prirucka.md (anglicky prirucka.en.md), tu sa len prepínajú kapitoly a hľadá sa.
import '../lang';
import '@fontsource/inter/latin-400.css'; import '@fontsource/inter/latin-ext-400.css';
import '@fontsource/inter/latin-500.css'; import '@fontsource/inter/latin-ext-500.css';
import '@fontsource/inter/latin-600.css'; import '@fontsource/inter/latin-ext-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css'; import '@fontsource/plus-jakarta-sans/latin-ext-700.css';
import './pomocnik.css';
import { fold, foldMap } from './search';
import { tr } from '../../shared/i18n';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const main = document.querySelector('main')!; const q = $<HTMLInputElement>('q'); const toc = $('toc'); const hits = $('hits');
const sections = [...main.querySelectorAll('section')];

function open(id: string) {
  const el = document.getElementById(id); const s = el?.closest('section');
  if (!el || !s) return;
  for (const x of sections) x.classList.toggle('on', x === s);
  for (const a of document.querySelectorAll<HTMLAnchorElement>('aside a')) { const h = a.hash.slice(1); const on = h === id || h === s.querySelector('h1')!.id; a.classList.toggle('on', on); if (h === id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
  if (el.tagName === 'H1') main.scrollTop = 0; else el.scrollIntoView();
  mark();
}

/** Časti príručky: nadpis a všetko po ďalší nadpis. */
const parts = [...main.querySelectorAll('h1,h2')].map((h) => {
  let text = ''; for (let n = h.nextElementSibling; n && n.tagName !== 'H2'; n = n.nextElementSibling) text += ` ${n.textContent}`;
  return { id: h.id, title: h.textContent!, chapter: h.closest('section')!.querySelector('h1')!.textContent!, text: fold(`${h.textContent} ${text}`) };
});

function mark() {
  CSS.highlights.delete('najdene');
  const words = fold(q.value).split(/\s+/).filter((x) => x.length > 1); const s = main.querySelector('section.on');
  if (!words.length || !s) return;
  const ranges: Range[] = []; const walk = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const { text, at } = foldMap(n.nodeValue!);
    for (const w of words) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) { const r = new Range(); r.setStart(n, at[i]!); r.setEnd(n, at[i + w.length]!); ranges.push(r); }
  }
  CSS.highlights.set('najdene', new Highlight(...ranges));
}

function search() {
  const words = fold(q.value).split(/\s+/).filter(Boolean);
  toc.hidden = words.length > 0; hits.hidden = !words.length;
  hits.replaceChildren();
  if (words.length) {
    const found = parts.filter((p) => words.every((x) => p.text.includes(x))).sort((a, b) => Number(words.every((x) => fold(b.title).includes(x))) - Number(words.every((x) => fold(a.title).includes(x))));
    for (const p of found) { const a = document.createElement('a'); a.href = `#${p.id}`; a.textContent = p.title; if (p.chapter !== p.title) { const c = document.createElement('small'); c.textContent = p.chapter; a.append(c); } hits.append(a); }
    if (!found.length) { const e = document.createElement('p'); e.textContent = tr('Nič sa nenašlo. Skúste iné slovo.'); hits.append(e); }
  }
  mark();
}

document.addEventListener('click', (e) => { const a = (e.target as Element).closest('a'); if (a) { e.preventDefault(); if (a.hash) open(a.hash.slice(1)); } });
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); q.focus(); q.select(); } if (e.key === 'Escape' && q.value) { q.value = ''; search(); } });
q.addEventListener('input', search);
q.addEventListener('keydown', (e) => { if (e.key === 'Enter') hits.querySelector('a')?.click(); });
$('print').addEventListener('click', () => window.print());
open(parts[0]!.id);
