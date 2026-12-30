/**
 * Kontrola novej verzie. Raz za deň prečíta verejný zoznam vydaní na GitHube.
 * Neposiela nič o Zimbre, o konte ani o nainštalovanej verzii.
 * Inštalátor sťahuje až po súhlase správcu, len z vydania v tomto repozitári, a spustí ho,
 * len keď sedí veľkosť aj odtlačok SHA-256, ktoré k nemu uvádza GitHub.
 */
import { createHash } from 'node:crypto';
import { createWriteStream, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import type { UpdateInfo, UpdateProgress } from '../shared/types';
import { AppFault } from './errors';
import type { Store, UpdateFile } from './store';
import { tr } from '../shared/i18n';

const REPO = 'LUXinoXIX/zmbad';
export const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const DAY = 86_400_000;
const VERSION = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
/** Vráti stav odpovede a jej text. Skutočné spojenie robí index.ts, v testoch je vymyslené. */
export type Get = (url: string) => Promise<{ status: number; text: string }>;

/** Skutočné sťahovanie a spustenie robí index.ts. dir sa pred sťahovaním aj po štarte programu vyprázdni. */
export interface Installer { dir: string; fetch: (url: string, signal: AbortSignal) => Promise<{ status: number; body: AsyncIterable<Uint8Array> }>; run: (file: string) => Promise<void> }
const MAX_FILE = 500 * 1024 * 1024;
const STALL = 60_000;
const fileName = (v: string) => `OrbitaAdmin-Setup-${v}.exe`;
const fileUrl = (v: string) => `https://github.com/${REPO}/releases/download/v${v}/${fileName(v)}`;
function asset(version: string, assets: unknown): UpdateFile | null {
  const a = Array.isArray(assets) ? (assets as Record<string, unknown>[]).find((x) => x?.name === fileName(version)) : undefined;
  const sha = /^sha256:([0-9a-f]{64})$/.exec(String(a?.digest ?? ''))?.[1];
  return a && sha && typeof a.size === 'number' && a.size > 0 && a.size <= MAX_FILE ? { version, size: a.size, sha256: sha } : null;
}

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
  private progress: UpdateProgress = { phase: 'idle', done: 0, total: 0 };
  private abort: AbortController | null = null;
  private failed: string | null = null;
  constructor(private readonly store: Store, private readonly current: string, private readonly get: Get, private readonly installer?: Installer) {
    // Po reštarte: buď už beží nová verzia, alebo sa inštalácia nepodarila.
    const p = store.updates.pending;
    if (p) { if (newer(p, current)) this.failed = p; store.setUpdates({ ...store.updates, pending: null }); }
    this.clean();
  }
  private clean() { if (this.installer) try { rmSync(this.installer.dir, { recursive: true, force: true }); } catch { /* inštalátor ešte môže dobiehať */ } }
  private file(): UpdateFile | null { const u = this.store.updates; return this.installer && u.file && u.file.version === u.latest && newer(u.file.version, this.current) ? u.file : null; }

  info(): UpdateInfo {
    const u = this.store.updates;
    return { current: this.current, enabled: u.enabled, checkedAt: u.checkedAt, latest: u.enabled && u.latest && newer(u.latest, this.current) ? u.latest : null, available: u.latest && newer(u.latest, this.current) ? u.latest : null, canInstall: !!this.file(), failed: this.failed };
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
    let latest: string | null = null; let file: UpdateFile | null = null;
    // 404 = zatiaľ nie je vydaná žiadna ostrá verzia.
    if (r.status !== 404) {
      let tag: unknown; let assets: unknown;
      try { if (r.status === 200 && r.text.length < 1_000_000) ({ tag_name: tag, assets } = JSON.parse(r.text) as { tag_name?: unknown; assets?: unknown }); } catch { tag = undefined; }
      if (typeof tag !== 'string' || !VERSION.test(tag)) throw new AppFault('UPDATE', tr('Kontrola novej verzie sa nepodarila. Skúste to neskôr.'));
      latest = tag.replace(/^v/, '');
      file = asset(latest, assets);
    }
    this.store.setUpdates({ ...this.store.updates, latest, file, checkedAt: now });
    const i = this.info();
    return { ...i, latest: latest && newer(latest, this.current) ? latest : null };
  }
  page(): string { const l = this.store.updates.latest; if (!l || !newer(l, this.current)) throw new AppFault('NO_UPDATE', tr('Nová verzia nie je známa.')); return pageOf(l); }

  status(): UpdateProgress { return this.progress; }
  cancel(): true { if (this.progress.phase === 'download') this.abort?.abort(); return true; }

  /** busy = práve beží zmena na serveri; vtedy sa program nesmie zatvoriť. */
  async install(busy: () => boolean): Promise<void> {
    const to = this.installer;
    if (!to) throw new AppFault('UPDATE', tr('Túto verziu treba nainštalovať ručne zo stránky vydania.'));
    if (this.progress.phase !== 'idle') throw new AppFault('BUSY', tr('Aktualizácia už prebieha.'));
    this.progress = { phase: 'download', done: 0, total: 0 };
    const abort = this.abort = new AbortController();
    try {
      await this.check(); // odtlačok vždy čerstvý z GitHubu, nie z uložených nastavení
      const f = this.file();
      if (!f) throw new AppFault('UPDATE', tr('Túto verziu treba nainštalovať ručne zo stránky vydania.'));
      this.progress = { phase: 'download', done: 0, total: f.size };
      const file = await this.download(to, f, abort);
      if (busy()) throw new AppFault('BUSY', tr('Na serveri práve prebieha zmena. Počkajte, kým sa dokončí, a skúste to znova.'));
      this.progress = { phase: 'install', done: f.size, total: f.size };
      this.store.setUpdates({ ...this.store.updates, pending: f.version });
      try { await to.run(file); } catch { this.store.setUpdates({ ...this.store.updates, pending: null }); throw new AppFault('UPDATE', tr('Inštalátor sa nepodarilo spustiť. Stiahnite novú verziu zo stránky vydania.')); }
    } catch (e) { this.clean(); this.progress = { phase: 'idle', done: 0, total: 0 }; throw e; } finally { this.abort = null; }
  }

  private async download(to: Installer, f: UpdateFile, abort: AbortController): Promise<string> {
    this.clean(); mkdirSync(to.dir, { recursive: true });
    const file = path.join(to.dir, fileName(f.version));
    const broken = () => new AppFault('UPDATE', tr('Novú verziu sa nepodarilo stiahnuť. Skúste to znova.'));
    let timer = setTimeout(() => abort.abort(), STALL);
    const hash = createHash('sha256'); const out = createWriteStream(file, { mode: 0o600 });
    const failed = new Promise<never>((_, no) => out.once('error', no)); failed.catch(() => undefined);
    let bytes = 0; let stalled = false;
    try {
      if (abort.signal.aborted) throw broken();
      const r = await to.fetch(fileUrl(f.version), abort.signal);
      if (r.status !== 200) throw broken();
      for await (const c of r.body) {
        clearTimeout(timer); timer = setTimeout(() => { stalled = true; abort.abort(); }, STALL);
        if (abort.signal.aborted) throw broken();
        bytes += c.byteLength; if (bytes > f.size) throw broken();
        hash.update(c); this.progress = { phase: 'download', done: bytes, total: f.size };
        if (!out.write(c)) await Promise.race([once(out, 'drain'), failed]);
      }
      out.end(); await Promise.race([once(out, 'close'), failed]);
    } catch (e) {
      out.destroy();
      if (abort.signal.aborted && !stalled) throw new AppFault('CANCELLED', tr('Aktualizácia sa zrušila. Nič sa nezmenilo.'));
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw new AppFault('UPDATE', tr('Na disku nie je dosť miesta.'));
      throw broken();
    } finally { clearTimeout(timer); }
    if (bytes !== f.size) throw broken();
    if (hash.digest('hex') !== f.sha256) throw new AppFault('UPDATE', tr('Stiahnutý súbor nesedí s tým, čo je na GitHube, preto sa nespustil. Skúste to neskôr.'));
    return file;
  }
}
