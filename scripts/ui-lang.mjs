// Preloží texty z testu rozhrania do angličtiny slovníkom programu, aby jeden test overil oba jazyky.
import { readFileSync } from 'node:fs';
import { transform } from 'esbuild';

// Regulárne výrazy z testu a ich anglická podoba.
const RX = {
  'Adresa servera': /Server address/, 'Heslo': /Password/, '^Heslo': /^Password/, 'Dôverovať': /^Trust/, 'Úpravy zapnuté do': /Editing on until/, 'Uložených záznamov': /Saved records/, 'Záloha je uložená': /The backup is saved/,
  '^Adresy': /^Addresses, one/, '^Celá cesta správy': /^Full message path/, '^Do ': /^Until /, '^Dôvod': /^Reason/, '^Na potvrdenie': /^To confirm/, '^Pozvánky': /^Invitations/, '^Presmerovať na': /^Forward to/, '^Raz za deň': /^Check for a new version/,
  '^Text odpovede': /^Reply text/, '^Uchovávať na obnovu': /^Keep for recovery/, '^Viem': /^I understand/, '^Všetky správy': /^All messages/, '^Zahodiť od': /^Discard from/, '^verzia \\d': /^version \d/, '60,5 GB': /60\.5 GB/, 'Odložené 2': /Deferred 2/, 'Odložené 3': /Deferred 3/, '^Procesor': /^Processor/,
};
// Texty zložené z viacerých častí alebo zapísané v slovenskom tvare čísla a dátumu.
const EXTRA = {
  'Inštalujem novú verziu': 'Installing the new version',
  'Prvé pripojenie': 'First connection', 'Zobraziť: Schránky zaplnené': 'Show: Mailboxes over', 'Verejnosť': 'Public (anyone', 'Nájdené adresy: 2': 'Addresses found: 2', 'Pozvánky nikto nevybaví automaticky': 'No one will handle invitations', 'Pozvánky nikto nevybavuje': 'No one handles invitations', 'VŠETKY správy staršie': 'ALL messages older', 'Adresy mimo firmy: niekto@inde.example': 'Addresses outside the company: niekto@inde.example',
  '60,5 GB': '60.5 GB', '6. 1. 2027': '06/01/2027', '15. 3. 2028': '15 Mar 2028', 'Pondelok od': 'Monday from', '1 adresa už neexistuje': '1 address no longer exists', '3 kontá posielajú': '3 accounts forward', 'Zmení sa 2 kontá': 'To be changed: 2 accounts',
  'OK GetMailQueue ': 'OK GetMailQueue ', 'OK    Záznam pošty (súbor)': 'OK    Mail log (file)', 'Záznam pošty': 'Mail log', 'Program vymyslel heslá': 'The program generated passwords', 'Heslá sú uložené': 'The passwords are saved', 'Heslá ste ešte neuložili': 'You have not saved the passwords yet',
  'Nová verzia 9.0.0': 'New version 9.0.0', 'Prihlásenie vypršalo': 'Your sign-in has expired', 'Automatická odpoveď je zapnutá': 'Automatic reply is on', 'mimo firmy: kolega@inde.example': 'leave the company: kolega@inde.example', 'Kontrolujú sa služby': 'Services, disks',
};
export async function translator() {
  const { code } = await transform(readFileSync('src/shared/en.ts', 'utf8'), { loader: 'ts', format: 'esm' });
  const { EN } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const forms = Object.keys(EN).filter((k) => /\{\d+\}/.test(k)).map((k) => ({ k, order: [...k.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])), re: new RegExp(`^${k.split(/\{\d+\}/).map(esc).join('(.+?)')}$`) }));
  forms.sort((a, b) => b.k.length - a.k.length);
  const parts = Object.keys(EN).filter((k) => !/\{\d+\}/.test(k)).sort((a, b) => b.length - a.length);
  const word = /[\p{L}\d]/u;
  const text = (s) => {
    if (s === 'Zrušiť ') return 'Zrušiť';
    if (s in EXTRA) return EXTRA[s];
    if (s in EN) return EN[s];
    for (const f of forms) { const m = f.re.exec(s); if (m) { const v = []; f.order.forEach((n, i) => { v[n] = text(m[i + 1]); }); return EN[f.k].replace(/\{(\d+)\}/g, (_, n) => v[Number(n)]); } }
    // Zložený text: postupne sa nahradia známe časti, údaje (mená, adresy, čísla) ostanú.
    let out = ''; let i = 0;
    while (i < s.length) {
      const start = i === 0 || !word.test(s[i - 1]);
      const k = start && parts.find((p) => (p.length > 1 || p === 'z') && s.startsWith(p, i) && !(word.test(p.at(-1)) && word.test(s[i + p.length] ?? '')));
      if (k) { out += EN[k]; i += k.length; } else out += s[i++];
    }
    return out;
  };
  const any = (x) => { if (/^(Prepnúť do|Prepnúť a|Slovenčina)/.test(x)) return x; if (typeof x === 'string') return text(x); if (x instanceof RegExp) { const r = RX[x.source]; if (!r) throw new Error(`V ui-lang.mjs chýba preklad výrazu ${x}`); return r; } return x; };
  text.any = any;
  // Krátke anglické slová (On, Edit, Name) bývajú súčasťou iných textov, preto sa hľadajú presne.
  const short = (p, a, b) => { const n = p === 'getByRole' ? b?.name : any(a); return typeof n === 'string' && (p === 'getByRole' ? n.length < 8 : p === 'getByLabel' && n === 'On') ? { ...b, exact: true } : b; };
  const wrap = (o) => new Proxy(o, { get(t, p) {
    const v = t[p]; if (typeof v !== 'function') return v;
    if (/^getBy(Text|Label|Role|Title)$/.test(p)) return (a, b) => wrap(t[p](p === 'getByRole' ? a : any(a), short(p, a, p === 'getByRole' && b?.name ? { ...b, name: any(b.name) } : b)));
    if (/^(locator|first|nth|filter)$/.test(p)) return (...a) => wrap(v.apply(t, a));
    return v.bind(t);
  } });
  return Object.assign(text, { page: wrap });
}
