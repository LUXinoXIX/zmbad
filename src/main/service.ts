/** Spája nastavenia, certifikát a prihlásenie. Nezávisí od Electronu, preto sa dá testovať samostatne. */
import type { JournalEntry, MailboxResult, QueueOp, Shares, ProbeResult, SessionInfo } from '../shared/types';
import { Bulk } from './bulk';
import { Diagnostics } from './diagnostics';
import { Edits, REASON } from './edits';
import { AppFault } from './errors';
import type { Journal } from './journal';
import { SoapClient } from './soap';
import { parseAddress, type Store } from './store';
import { probe, type Target } from './tls';
import { Zimbra } from './zimbra';

export interface MailboxWindow { url: string; origin: string; host: string; pin: string | undefined; email: string }
const QUEUE_TITLE: Record<QueueOp, string> = { hold: 'Fronta: zadržanie', release: 'Fronta: uvoľnenie', requeue: 'Fronta: zaradenie znova', delete: 'Fronta: zmazanie' };
export const EDIT_MINUTES = 30;

export class Service {
  readonly diag = new Diagnostics();
  private checked: ProbeResult | null = null;
  private zimbra: Zimbra | null = null;
  private writer: Edits | null = null;
  private batch: Bulk | null = null;
  private soap: SoapClient | null = null;
  private until = 0;
  constructor(readonly store: Store, readonly journal: Journal) {}

  /** Úpravy sa samy vypnú po 30 minútach. Rozhoduje hlavný proces, nie rozhranie. */
  get editsUntil(): number | null { return this.zimbra && Date.now() < this.until ? this.until : null; }
  setEdits(on: boolean): number | null {
    void this.api;
    this.until = on ? Date.now() + EDIT_MINUTES * 60_000 : 0;
    return this.editsUntil;
  }
  get edits(): Edits { void this.api; return this.writer!; }
  get bulk(): Bulk { void this.api; return this.batch!; }

  async probe(address: string): Promise<ProbeResult> {
    const t: Target = parseAddress(address);
    this.checked = null;
    const { valid, cert } = await probe(t);
    return this.check(t, valid, cert);
  }

  /** Potvrdiť sa dá len presne ten odtlačok, ktorý sa pred chvíľou ukázal. */
  trust(fingerprint: string): true {
    const c = this.checked;
    if (!c || c.cert.fingerprint !== fingerprint) throw new AppFault('CERT_UNTRUSTED', 'Odtlačok sa nezhoduje s overovaným serverom.');
    this.store.setPin(c.host, c.port, fingerprint);
    this.checked = { ...c, state: 'pinned' };
    return true;
  }

  async login(adminName: string, password: string): Promise<SessionInfo> {
    const c = this.checked;
    if (!c || c.state === 'new' || c.state === 'changed') throw new AppFault('CERT_UNTRUSTED', 'Najprv overte certifikát servera.');
    if (!adminName.trim() || !password) throw new AppFault('BAD_LOGIN', 'Zadajte správcovské konto aj heslo.');
    this.logout();
    this.diag.clear();
    const soap = new SoapClient({ host: c.host, port: c.port }, this.store.pin(c.host, c.port), this.diag);
    soap.editsAllowed = () => this.zimbra === z && this.editsUntil !== null;
    const z = new Zimbra(soap);
    await z.login(adminName.trim(), password);
    this.zimbra = z;
    this.soap = soap;
    this.writer = new Edits(soap, z, this.journal, { server: c.host, admin: adminName.trim() });
    this.batch = new Bulk(this.writer, soap, z);
    this.store.remember({ host: c.host, port: c.port, adminName: adminName.trim() });
    return { host: c.host, adminName: adminName.trim(), version: z.version };
  }

  private check(t: Target, valid: boolean, cert: ProbeResult['cert']): ProbeResult {
    const known = this.store.pin(t.host, t.port);
    const state = known ? (known === cert.fingerprint ? 'pinned' : 'changed') : valid ? 'trusted' : 'new';
    this.checked = { ...t, state, cert, ...(state === 'changed' ? { previousFingerprint: known } : {}) };
    return this.checked;
  }

  /** Otvorí schránku v samostatnom okne; okno vytvára hlavný proces cez `show`. */
  async openMailbox(id: string, reason: string, show: (m: MailboxWindow) => void): Promise<MailboxResult> {
    const z = this.api; const soap = this.soap!;
    if (!soap.editsAllowed()) throw new AppFault('EDITS_OFF', 'Úpravy sú vypnuté. Zapnite ich a skúste to znova.');
    const why = this.edits.reason(reason);
    const f = await z.fresh(id);
    if (f.isSystem) throw new AppFault('PROTECTED', 'Systémové schránky program neotvára.');
    if (f.own.zimbraAccountStatus === 'maintenance') throw new AppFault('MAINTENANCE', 'Konto je v režime údržby, schránka sa nedá otvoriť.');
    const origin = await z.webmail(id);
    const u = new URL(origin);
    const t: Target = { host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port || 443) };
    let seen;
    try { seen = await probe(t); } catch (e) { throw new AppFault('WEBMAIL', `Webmail na adrese ${u.host} nie je z tohto počítača dostupný. ${e instanceof AppFault ? e.message : ''}`.trim()); }
    const p = this.check(t, seen.valid, seen.cert);
    if (p.state === 'new' || p.state === 'changed') return { state: 'cert', probe: p };
    const entry = this.journal.start({ server: soap.target.host, admin: this.store.settings.adminName, title: 'Otvorenie schránky', target: f.email, rows: [{ label: REASON, before: '', after: why }] });
    try {
      const token = await soap.delegate(id);
      show({ url: `${origin}/service/preauth?authtoken=${encodeURIComponent(token)}&isredirect=1&adminPreAuth=1`, origin, host: t.host, pin: this.store.pin(t.host, t.port), email: f.email });
      this.journal.end(entry, 'done');
    } catch (e) { this.journal.end(entry, 'failed', e instanceof AppFault ? e.message : undefined); throw e; }
    return { state: 'opened' };
  }

  async shares(id: string): Promise<Shares> {
    const z = this.api; const f = await z.fresh(id);
    if (f.isSystem) throw new AppFault('PROTECTED', 'Systémové schránky program neotvára.');
    if (f.own.zimbraAccountStatus === 'maintenance') throw new AppFault('MAINTENANCE', 'Konto je v režime údržby, zdieľanie sa nedá načítať.');
    return z.shares(await this.soap!.delegate(id));
  }

  async queueAction(name: string, op: QueueOp, ids: string[]): Promise<JournalEntry> {
    const z = this.api;
    const known = new Map((await z.queue(name)).items.map((i) => [i.id, i]));
    const items = ids.map((i) => known.get(i)).filter((i) => i !== undefined);
    if (!items.length) throw new AppFault('GONE', 'Vybrané správy už vo fronte nie sú, zrejme sa medzitým doručili.');
    const server = await z.queueServer();
    return this.logged(QUEUE_TITLE[op], `${items.length} ${items.length === 1 ? 'správa' : items.length < 5 ? 'správy' : 'správ'}`, items.slice(0, 20).map((i) => ({ label: i.id, before: '', after: `${i.from || 'systémová správa'} pre ${i.to}` })), async () => {
      await this.soap!.queueAction(server, name, op, items.map((i) => i.id));
      if (op === 'requeue') return true;
      const left = new Set((await z.queue(name)).items.map((i) => i.id));
      return !items.some((i) => left.has(i.id));
    });
  }
  async queueFlush(): Promise<JournalEntry> {
    const server = await this.api.queueServer();
    return this.logged('Fronta: doručiť hneď', 'celá fronta', [], async () => { await this.soap!.queueFlush(server); return true; });
  }
  private async logged(title: string, target: string, rows: JournalEntry['rows'], run: () => Promise<boolean>): Promise<JournalEntry> {
    if (!this.soap!.editsAllowed()) throw new AppFault('EDITS_OFF', 'Úpravy sú vypnuté. Zapnite ich a skúste to znova.');
    const host = this.soap!.target.host;
    const id = this.journal.start({ server: host, admin: this.store.settings.adminName, title, target, rows });
    try { const ok = await run(); this.journal.end(id, ok ? 'done' : 'unsure', ok ? undefined : 'Niektoré správy sú vo fronte stále. Obnovte ju a skontrolujte.'); } catch (e) {
      const f = e instanceof AppFault ? e : new AppFault('UNKNOWN', 'Nastala neočakávaná chyba programu.');
      this.journal.end(id, /^(account|service)\.|EDITS_OFF|NOT_ALLOWED/.test(f.code) ? 'failed' : 'unsure', f.message);
      throw f;
    }
    return this.journal.list(host).find((x) => x.id === id)!;
  }

  async backup(id: string, file: string): Promise<number> {
    const f = await this.api.fresh(id);
    const entry = this.journal.start({ server: this.soap!.target.host, admin: this.store.settings.adminName, title: 'Záloha schránky', target: f.email, rows: [{ label: 'Záloha', before: '', after: 'uložená do počítača správcu' }] });
    try { const n = await this.soap!.backup(f.email, file); this.journal.end(entry, 'done', n === 0 ? 'Schránka je prázdna, súbor sa nevytvoril.' : undefined); return n; } catch (e) { this.journal.end(entry, 'failed', e instanceof AppFault ? e.message : undefined); throw e; }
  }

  logout(): true { this.batch?.clear(); this.batch = null; this.soap = null; this.zimbra = null; this.writer = null; this.until = 0; return true; }
  get api(): Zimbra {
    if (!this.zimbra) throw new AppFault('service.AUTH_REQUIRED', 'Najprv sa prihláste.');
    return this.zimbra;
  }
  diagnosticsText(appVersion: string): string { return this.diag.text(appVersion, this.zimbra?.version ?? ''); }
}
