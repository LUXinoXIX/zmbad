/** Čo na serveri vyžaduje pozornosť. Hranice sú na jednom mieste, aby sa dali ľahko zmeniť. */
import type { CertRow, Overview } from './types';

export type AlertTarget = 'server' | 'certs' | 'full' | 'lockout' | 'inactive';
/** bad = treba riešiť hneď, warn = čoskoro, info = na vedomie */
export interface Alert { level: 'bad' | 'warn' | 'info'; n: string; title: string; note: string; to: AlertTarget }
export interface Alerts { items: Alert[]; unknown: string[] }
export const LIMITS = { certBad: 7, certWarn: 30, diskBad: 95, diskWarn: 85, queueWarn: 50 };
const DAY = 86_400_000;
const days = (n: number) => `${n} ${n === 1 ? 'deň' : n > 1 && n < 5 ? 'dni' : 'dní'}`;

/** certs: null = zistiť sa nepodarilo, undefined = ešte sa načítavajú */
export function alerts(o: Overview, certs: CertRow[] | null | undefined, now = Date.now()): Alerts {
  const items: Alert[] = []; const unknown: string[] = [];
  const add = (level: Alert['level'], n: string, title: string, note: string, to: AlertTarget) => items.push({ level, n, title, note, to });

  if (!o.services.ok) unknown.push('služby');
  else { const off = o.services.data.filter((x) => !x.running); if (off.length) add('bad', String(off.length), 'Služby, ktoré nebežia', off.map((x) => x.service).join(', '), 'server'); }

  if (!o.disks.ok) unknown.push('disky');
  else for (const d of o.disks.data) if (d.usedPercent >= LIMITS.diskWarn) { const bad = d.usedPercent >= LIMITS.diskBad; add(bad ? 'bad' : 'warn', `${Math.round(d.usedPercent)} %`, `Zaplnený disk ${d.name}`, bad ? 'Po zaplnení prestane server prijímať poštu' : 'Miesta ubúda, uvoľnite ho alebo disk zväčšite', 'server'); }

  const seen = new Map<number, string[]>();
  const cert = (name: string, validTo: string) => { const t = Date.parse(validTo); if (Number.isNaN(t)) return false; const a = seen.get(t); if (a) a.push(name); else seen.set(t, [name]); return true; };
  if (!cert('správa', o.cert.validTo)) unknown.push('certifikát správy');
  if (certs === null) unknown.push('certifikáty ostatných služieb');
  else for (const c of certs ?? []) if (!cert(c.service, c.validTo)) unknown.push(`certifikát ${c.service}`);
  for (const [t, names] of [...seen].sort((a, b) => a[0] - b[0])) {
    const left = Math.floor((t - now) / DAY);
    if (left >= LIMITS.certWarn) continue;
    add(left < LIMITS.certBad ? 'bad' : 'warn', left < 0 ? '!' : String(left), left < 0 ? 'Certifikát už neplatí' : 'Certifikát čoskoro skončí', `${left < 0 ? 'Vymeňte ho na serveri' : `Zostáva ${days(left)}`}. Týka sa: ${names.join(', ')}`, 'certs');
  }

  if (!o.almostFull.ok) unknown.push('zaplnenie schránok');
  else if (o.almostFull.data) add('warn', String(o.almostFull.data), 'Schránky zaplnené nad 95 %', 'Čoskoro prestanú prijímať poštu', 'full');

  if (!o.queue.ok) unknown.push('poštová fronta');
  else {
    const n = o.queue.data.find((q) => q.name === 'deferred')?.count ?? 0;
    if (n) add(n >= LIMITS.queueWarn ? 'warn' : 'info', String(n), 'Odložené správy vo fronte', n >= LIMITS.queueWarn ? 'Fronta je dlhá, pozrite dôvod. Môže ísť o výpadok alebo zneužité konto' : 'Nepodarilo sa ich doručiť na prvý pokus', 'server');
  }

  if (!o.accounts.ok) unknown.push('kontá');
  else {
    const lock = o.accounts.data.byStatus.lockout ?? 0; const idle = o.accounts.data.inactive.count;
    if (lock) add('warn', String(lock), 'Kontá uzamknuté po zlých heslách', 'Server ich odomkne sám po nastavenom čase', 'lockout');
    if (idle) add('info', String(idle), 'Aktívne kontá bez prihlásenia 180 dní', 'Zvážte ich zatvorenie', 'inactive');
  }
  const order = { bad: 0, warn: 1, info: 2 };
  return { items: items.sort((a, b) => order[a.level] - order[b.level]), unknown };
}
