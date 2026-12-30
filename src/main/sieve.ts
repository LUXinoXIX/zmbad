/** Presmerovania vo filtroch používateľa. Číta tvar, v akom filtre ukladá Zimbra; vypnuté pravidlá vynechá. */
export interface Redirect { rule: string; to: string; copy: boolean }

export function redirects(script: string): Redirect[] {
  const out: Redirect[] = [];
  let rule = ''; let disabled = false;
  for (const raw of script.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#')) { rule = line.slice(1).trim(); disabled = false; continue; }
    if (/^disabled_if\b/.test(line)) disabled = true;
    else if (/^if\b/.test(line)) disabled = false;
    const m = /^redirect\s+(:copy\s+)?"((?:[^"\\]|\\.)*)"/.exec(line);
    if (m && !disabled) out.push({ rule, to: m[2]!.replace(/\\(.)/g, '$1'), copy: !!m[1] });
  }
  // „keep“ alebo uloženie do priečinka v tom istom pravidle znamená, že kópia v schránke ostáva.
  return out.map((r) => ({ ...r, copy: r.copy || keeps(script, r.rule) }));
}
function keeps(script: string, rule: string): boolean {
  let inside = rule === '';
  for (const raw of script.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#')) { inside = line.slice(1).trim() === rule; continue; }
    if (inside && /^(keep|fileinto)\b/.test(line)) return true;
  }
  return false;
}
