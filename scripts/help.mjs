// Z príručky v Markdowne urobí stránku Pomocníka: kapitoly, obsah a obrázky s popisom.
import { readFileSync } from 'node:fs';
import { marked } from 'marked';

const slug = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function help(md) {
  const toc = []; const used = new Set();
  const heading = (tag, title) => { let id = slug(title); while (used.has(id)) id += '-2'; used.add(id); return { id, title, html: `<${tag} id="${id}">${title}</${tag}>` }; };
  const html = md.split(/^## /m).slice(1).map((c) => {
    const [title, ...rest] = c.split('\n'); const h = heading('h1', title.trim()); const subs = []; toc.push({ ...h, subs });
    const body = marked.parse(rest.join('\n'))
      .replace(/<h3>(.*?)<\/h3>/g, (_, t) => { const s = heading('h2', t); subs.push(s); return s.html; })
      .replace(/<p>(<img [^>]*>)<\/p>\s*<p><em>(.*?)<\/em><\/p>/g, '<figure>$1<figcaption>$2</figcaption></figure>');
    return `<section>${h.html}\n${body}</section>`;
  }).join('\n');
  const a = (x) => `<a href="#${x.id}">${x.title}</a>`;
  return { html, toc: toc.map((c) => a(c) + (c.subs.length ? `<div class="subs">${c.subs.map(a).join('')}</div>` : '')).join('\n') };
}
export const helpPlugin = () => ({
  name: 'pomocnik',
  transformIndexHtml: { order: 'pre', handler(page, ctx) {
    const m = /pomocnik(-en)?\.html$/.exec(ctx.filename); if (!m) return page;
    const h = help(readFileSync(`src/renderer/help/prirucka${m[1] ? '.en' : ''}.md`, 'utf8')); const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
    return page.replace('<!--obsah-->', () => h.toc).replace('<!--prirucka-->', () => h.html).replace('<!--verzia-->', version);
  } },
});
