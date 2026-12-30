/** Nastavenia v počítači správcu. Heslo ani prihlasovací token sa neukladajú. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Settings } from '../shared/types';
import { AppFault } from './errors';
import { tr, type Lang } from '../shared/i18n';

/** Prístup k poštovému záznamu cez SSH. secret je zašifrovaný systémom Windows pre prihláseného používateľa. */
export interface LogAccess { host: string; port: number; user: string; secret: string; publicKey: string; hostKey: string }
export interface UpdateState { enabled: boolean; triedAt: number | null; checkedAt: number | null; latest: string | null; file?: UpdateFile | null; pending?: string | null }
/** Inštalátor vydanej verzie. Odtlačok a veľkosť hlási GitHub. */
export interface UpdateFile { version: string; size: number; sha256: string }
interface Data extends Settings { pins: Record<string, string>; log?: LogAccess; updates?: Partial<UpdateState>; language?: Lang }
const EMPTY: Data = { host: '', port: 7071, adminName: '', pins: {} };

export function parseAddress(raw: string): { host: string; port: number } {
  const s = raw.trim();
  if (!s) throw new AppFault('BAD_ADDRESS', tr('Zadajte adresu servera.'));
  let u: URL;
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`); } catch { throw new AppFault('BAD_ADDRESS', tr('Adresa servera nie je správna. Príklad: mail.firma.sk')); }
  if (u.protocol !== 'https:') throw new AppFault('BAD_ADDRESS', tr('Pripojenie funguje len cez https.'));
  return { host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port || 7071) };
}

export class Store {
  private data: Data;
  constructor(private readonly file: string) {
    try {
      const d = JSON.parse(readFileSync(file, 'utf8')) as Partial<Data>;
      this.data = { ...EMPTY, ...d, pins: { ...(d.pins ?? {}) } };
    } catch { this.data = { ...EMPTY, pins: {} }; }
  }
  get settings(): Settings { const { host, port, adminName } = this.data; return { host, port, adminName }; }
  pin(host: string, port: number): string | undefined { return this.data.pins[`${host}:${port}`]; }
  setPin(host: string, port: number, fingerprint: string) { this.data.pins[`${host}:${port}`] = fingerprint; this.save(); }
  get log(): LogAccess | undefined { return this.data.log; }
  setLog(l: LogAccess | undefined) { if (l) this.data.log = l; else delete this.data.log; this.save(); }
  setLanguage(l: Lang) { this.data.language = l; this.save(); }
  get updates(): UpdateState { return { enabled: true, triedAt: null, checkedAt: null, latest: null, ...this.data.updates }; }
  setUpdates(u: UpdateState) { this.data.updates = u; this.save(); }
  remember(s: Settings) { Object.assign(this.data, s); this.save(); }
  private save() {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }
}
