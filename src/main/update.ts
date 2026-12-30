/**
 * Kontrola novej verzie. Raz za deň prečíta verejný zoznam vydaní na GitHube.
 * Neposiela nič o Zimbre, o konte ani o nainštalovanej verzii. Program nič nesťahuje ani neinštaluje.
 */
import type { UpdateInfo } from '../shared/types';
import { AppFault } from './errors';
import type { Store } from './store';
import { tr } from '../shared/i18n';

const REPO = 'LUXinoXIX/zmbad';
export const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const DAY = 86_400_000;
const VERSION = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
/** Vráti stav odpovede a jej text. Skutočné spojenie robí index.ts, v testoch je vymyslené. */
export type Get = (url: string) => Promise<{ status: number; text: string }>;

const parts = (v: string) => VERSION.exec(v)?.slice(1).map(Number) ?? null;
export function newer(a: string, b: string): boolean {
  const x = parts(a); const y = parts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
}
/** Adresa sa skladá z overeného čísla verzie, nie z odpovede. */
export const pageOf = (version: string) => { if (!VERSION.test(version)) throw new AppFault('NO_UPDATE', tr('Nová verzia nie je známa.')); return `https://github.com/${REPO}/releases/tag/v${version.replace(/^v/, '')}`; };

export class Updates {
  constructor(private readonly store: Store, private readonly current: string, private readonly get: Get) {}

  info(): UpdateInfo {
    const u = this.store.updates;
    return { current: this.current, enabled: u.enabled, checkedAt: u.checkedAt, latest: u.enabled && u.latest && newer(u.latest, this.current) ? u.latest : null };
  }
  set(enabled: boolean): UpdateInfo { this.store.setUpdates({ ...this.store.updates, enabled }); return this.info(); }

  /** Tichá kontrola po prihlásení: najviac raz za deň a len keď je zapnutá. Chyba sa nehlási. */
  async daily(now = Date.now()): Promise<UpdateInfo> {
    const u = this.store.updates;
    if (u.enabled && !(u.triedAt !== null && now - u.triedAt >= 0 && now - u.triedAt < DAY)) { try { await this.check(now); } catch { /* skúsi sa zajtra */ } }
    return this.info();
  }
  /** Kontrola na požiadanie, funguje aj pri vypnutej automatickej kontrole. */
  async check(now = Date.now()): Promise<UpdateInfo> {
    this.store.setUpdates({ ...this.store.updates, triedAt: now });
    let r: { status: number; text: string };
    try { r = await this.get(LATEST); } catch { throw new AppFault('UPDATE', tr('GitHub nie je dostupný. Skúste to neskôr.')); }
    let latest: string | null = null;
    // 404 = zatiaľ nie je vydaná žiadna ostrá verzia.
    if (r.status !== 404) {
      let tag: unknown;
      try { tag = r.status === 200 && r.text.length < 1_000_000 ? (JSON.parse(r.text) as { tag_name?: unknown }).tag_name : undefined; } catch { tag = undefined; }
      if (typeof tag !== 'string' || !VERSION.test(tag)) throw new AppFault('UPDATE', tr('Kontrola novej verzie sa nepodarila. Skúste to neskôr.'));
      latest = tag.replace(/^v/, '');
    }
    this.store.setUpdates({ ...this.store.updates, latest, checkedAt: now });
    const i = this.info();
    return { ...i, latest: latest && newer(latest, this.current) ? latest : null };
  }
  page(): string { const l = this.store.updates.latest; if (!l || !newer(l, this.current)) throw new AppFault('NO_UPDATE', tr('Nová verzia nie je známa.')); return pageOf(l); }
}
