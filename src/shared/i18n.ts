/**
 * Jazyk programu. Základ je slovenčina priamo v kóde, ostatné jazyky sú slovníky.
 * Jazyk sa nastaví raz pri štarte, prv než sa načítajú ostatné moduly; zmena sa prejaví po novom spustení.
 */
import { EN } from './en';

export type Lang = 'sk' | 'en';
export const LANGS: readonly Lang[] = ['sk', 'en'];
export const asLang = (v: unknown): Lang => (v === 'en' ? 'en' : 'sk');
let current: Lang = 'sk';
export const setLang = (l: Lang) => { current = l; };
export const lang = () => current;
export const locale = () => (current === 'en' ? 'en-GB' : 'sk-SK');

/** tr('text') alebo tr`text s ${hodnotou}`. Kľúč v slovníku má namiesto hodnôt {0}, {1}… a nemá medzery na krajoch. */
export function tr(s: string | TemplateStringsArray, ...v: unknown[]): string {
  const raw = typeof s === 'string' ? s : s.reduce((a, x, i) => `${a}{${i - 1}}${x}`);
  let out = raw;
  if (current !== 'sk') { const key = raw.trim(); const hit = EN[key]; if (hit !== undefined && key) out = raw.replace(key, () => hit); }
  return v.length ? out.replace(/\{(\d+)\}/g, (m, i: string) => (Number(i) < v.length ? String(v[Number(i)]) : m)) : out;
}
