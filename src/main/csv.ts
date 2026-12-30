/** Čítanie CSV z Excelu: oddeľovač ; , alebo tabulátor, úvodzovky, prvý riadok sú názvy stĺpcov. */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '');
  const head = s.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].sort((a, b) => head.split(b).length - head.split(a).length)[0]!;
  const out: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  const end = () => { row.push(cell); cell = ''; };
  const line = () => { end(); if (row.some((c) => c.trim())) out.push(row); row = []; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && cell.trim() === '') { cell = ''; quoted = true; }
    else if (c === sep) end();
    else if (c === '\n') line();
    else if (c !== '\r') cell += c;
  }
  line();
  return out;
}
export const plainText = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
/** Bunka, ktorú Excel nespustí ako vzorec. */
export const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
