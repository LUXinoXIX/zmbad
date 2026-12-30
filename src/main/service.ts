/** Spája nastavenia, certifikát a prihlásenie. Nezávisí od Electronu, preto sa dá testovať samostatne. */
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream';
import type { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import type { LogConnect, LogFilter, LogInfo, LogSetup, Reindex, TrashPage, JournalEntry, MailboxResult, QueueOp, Shares, ProbeResult, SessionInfo } from '../shared/types';
import { Bulk } from './bulk';
import { Diagnostics } from './diagnostics';
import { Edits, REASON } from './edits';
import { AppFault } from './errors';
import type { Journal } from './journal';
import { DIR, MailLog, RESULT } from './maillog';
import { SoapClient } from './soap';
import { newKey, run as sshRun, setupScript } from './ssh';
import { parseAddress, type Store } from './store';
import { probe, type Target } from './tls';
import { Zimbra } from './zimbra';
import { locale, tr } from '../shared/i18n';

export interface MailboxWindow { url: string; origin: string; host: string; pin: string | undefined; email: string }
const QUEUE_TITLE: Record<QueueOp, string> = { hold: tr('Fronta: zadržanie'), release: tr('Fronta: uvoľnenie'), requeue: tr('Fronta: zaradenie znova'), delete: tr('Fronta: zmazanie') };
export const EDIT_MINUTES = 30;
/** Šifrovanie kľúča SSH na disku. V programe ho robí Windows. */
export interface Vault { seal(s: string): string; open(s: string): string }

export class Service {
  readonly diag = new Diagnostics();
  private checked: ProbeResult | null = null;
  private zimbra: Zimbra | null = null;
  private writer: Edits | null = null;
  private batch: Bulk | null = null;
  private soap: SoapClient | null = null;
  private until = 0;
  private log: MailLog | null = null;
  private seenKey = '';
  private dump: { id: string; email: string; token: string; enabled: boolean } | null = null;
  constructor(readonly store: Store, readonly journal: Journal, private readonly vault: Vault = { seal: (s) => Buffer.from(s).toString('base64'), open: (s) => Buffer.from(s, 'base64').toString() }) {}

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
    if (!c || c.cert.fingerprint !== fingerprint) throw new AppFault('CERT_UNTRUSTED', tr('Odtlačok sa nezhoduje s overovaným serverom.'));
    this.store.setPin(c.host, c.port, fingerprint);
    this.checked = { ...c, state: 'pinned' };
    return true;
  }

  async login(adminName: string, password: string): Promise<SessionInfo> {
    const c = this.checked;
    if (!c || c.state === 'new' || c.state === 'changed') throw new AppFault('CERT_UNTRUSTED', tr('Najprv overte certifikát servera.'));
    if (!adminName.trim() || !password) throw new AppFault('BAD_LOGIN', tr('Zadajte správcovské konto aj heslo.'));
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
    if (!soap.editsAllowed()) throw new AppFault('EDITS_OFF', tr('Úpravy sú vypnuté. Zapnite ich a skúste to znova.'));
    const why = this.edits.reason(reason);
    const f = await z.fresh(id);
    if (f.isSystem) throw new AppFault('PROTECTED', tr('Systémové schránky program neotvára.'));
    if (f.own.zimbraAccountStatus === 'maintenance') throw new AppFault('MAINTENANCE', tr('Konto je v režime údržby, schránka sa nedá otvoriť.'));
    const origin = await z.webmail(id);
    const u = new URL(origin);
    const t: Target = { host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port || 443) };
    let seen;
    try { seen = await probe(t); } catch (e) { throw new AppFault('WEBMAIL', tr`Webmail na adrese ${u.host} nie je z tohto počítača dostupný. ${e instanceof AppFault ? e.message : ''}`.trim()); }
    const p = this.check(t, seen.valid, seen.cert);
    if (p.state === 'new' || p.state === 'changed') return { state: 'cert', probe: p };
    const entry = this.journal.start({ server: soap.target.host, admin: this.store.settings.adminName, title: tr('Otvorenie schránky'), target: f.email, rows: [{ label: REASON, before: '', after: why }] });
    try {
      const token = await soap.delegate(id);
      show({ url: `${origin}/service/preauth?authtoken=${encodeURIComponent(token)}&isredirect=1&adminPreAuth=1`, origin, host: t.host, pin: this.store.pin(t.host, t.port), email: f.email });
      this.journal.end(entry, 'done');
    } catch (e) { this.journal.end(entry, 'failed', e instanceof AppFault ? e.message : undefined); throw e; }
    return { state: 'opened' };
  }

  async shares(id: string): Promise<Shares> {
    const z = this.api; const f = await z.fresh(id);
    if (f.isSystem) throw new AppFault('PROTECTED', tr('Systémové schránky program neotvára.'));
    if (f.own.zimbraAccountStatus === 'maintenance') throw new AppFault('MAINTENANCE', tr('Konto je v režime údržby, zdieľanie sa nedá načítať.'));
    return z.shares(await this.soap!.delegate(id));
  }

  async queueAction(name: string, op: QueueOp, ids: string[]): Promise<JournalEntry> {
    const z = this.api;
    const known = new Map((await z.queue(name)).items.map((i) => [i.id, i]));
    const items = ids.map((i) => known.get(i)).filter((i) => i !== undefined);
    if (!items.length) throw new AppFault('GONE', tr('Vybrané správy už vo fronte nie sú, zrejme sa medzitým doručili.'));
    const server = await z.queueServer();
    return this.logged(QUEUE_TITLE[op], `${items.length} ${items.length === 1 ? tr('správa') : items.length < 5 ? tr('správy') : tr('správ')}`, items.slice(0, 20).map((i) => ({ label: i.id, before: '', after: tr`${i.from || tr('systémová správa')} pre ${i.to}` })), async () => {
      await this.soap!.queueAction(server, name, op, items.map((i) => i.id));
      if (op === 'requeue') return true;
      const left = new Set((await z.queue(name)).items.map((i) => i.id));
      return !items.some((i) => left.has(i.id));
    });
  }
  async queueFlush(): Promise<JournalEntry> {
    const server = await this.api.queueServer();
    return this.logged(tr('Fronta: doručiť hneď'), tr('celá fronta'), [], async () => { await this.soap!.queueFlush(server); return true; });
  }
  private async logged(title: string, target: string, rows: JournalEntry['rows'], run: () => Promise<boolean>): Promise<JournalEntry> {
    if (!this.soap!.editsAllowed()) throw new AppFault('EDITS_OFF', tr('Úpravy sú vypnuté. Zapnite ich a skúste to znova.'));
    const host = this.soap!.target.host;
    const id = this.journal.start({ server: host, admin: this.store.settings.adminName, title, target, rows });
    try { const ok = await run(); this.journal.end(id, ok ? 'done' : 'unsure', ok ? undefined : tr('Niektoré správy sú vo fronte stále. Obnovte ju a skontrolujte.')); } catch (e) {
      const f = e instanceof AppFault ? e : new AppFault('UNKNOWN', tr('Nastala neočakávaná chyba programu.'));
      this.journal.end(id, /^(account|service)\.|EDITS_OFF|NOT_ALLOWED/.test(f.code) ? 'failed' : 'unsure', f.message);
      throw f;
    }
    return this.journal.list(host).find((x) => x.id === id)!;
  }

  async backup(id: string, file: string): Promise<number> {
    const f = await this.api.fresh(id);
    const entry = this.journal.start({ server: this.soap!.target.host, admin: this.store.settings.adminName, title: tr('Záloha schránky'), target: f.email, rows: [{ label: tr('Záloha'), before: '', after: tr('uložená do počítača správcu') }] });
    try { const n = await this.soap!.backup(f.email, file); this.journal.end(entry, 'done', n === 0 ? tr('Schránka je prázdna, súbor sa nevytvoril.') : undefined); return n; } catch (e) { this.journal.end(entry, 'failed', e instanceof AppFault ? e.message : undefined); throw e; }
  }

  // --- Oprava schránky ---
  async repair(id: string, op: 'counts' | 'reindex' | 'cancel'): Promise<JournalEntry> {
    const f = await this.api.fresh(id);
    const title = { counts: tr('Oprava schránky: prepočet správ'), reindex: tr('Oprava schránky: nový index'), cancel: tr('Oprava schránky: zastavenie indexu') }[op];
    if (!title) throw new AppFault('BAD_INPUT', tr('Neplatná hodnota.'));
    return this.logged(title, f.email, [], async () => { await this.soap!.repair(id, op === 'reindex' ? 'start' : op); return true; });
  }
  repairStatus(id: string): Promise<Reindex> { return this.api.reindex(id); }

  // --- Zmazané správy ---
  async trashOpen(id: string, reason: string): Promise<TrashPage> {
    const z = this.api; const why = this.edits.reason(reason);
    if (!this.soap!.editsAllowed()) throw new AppFault('EDITS_OFF', tr('Úpravy sú vypnuté. Zapnite ich a skúste to znova.'));
    const a = await z.account(id);
    if (a.isSystem) throw new AppFault('PROTECTED', tr('Systémové schránky program neotvára.'));
    if (a.status === 'maintenance') throw new AppFault('MAINTENANCE', tr('Konto je v režime údržby, schránka sa nedá otvoriť.'));
    await this.logged(tr('Prehliadanie zmazaných správ'), a.email, [{ label: REASON, before: '', after: why }], async () => { this.dump = { id, email: a.email, token: await this.soap!.delegate(id), enabled: a.eff.zimbraDumpsterEnabled === 'TRUE' }; return true; });
    return this.trashSearch('', 0);
  }
  async trashSearch(text: string, offset: number): Promise<TrashPage> {
    const d = this.dump;
    if (!d) throw new AppFault('GONE', tr('Otvorte zmazané správy znova.'));
    return { ...(await this.api.trash(d.token, text, offset)), enabled: d.enabled };
  }
  async trashRecover(ids: string[]): Promise<JournalEntry> {
    const d = this.dump;
    if (!d) throw new AppFault('GONE', tr('Otvorte zmazané správy znova.'));
    return this.logged(tr('Obnova zmazaných správ'), d.email, [{ label: tr('Obnovené správy'), before: '', after: tr`${ids.length}, do priečinka Doručené` }], async () => { await this.soap!.recover(d.token, ids); return true; });
  }
  trashClose(): true { this.dump = null; return true; }

  // --- Poštový záznam ---
  logSetup(): LogSetup {
    const l = this.store.log;
    return l ? { host: l.host, port: l.port, user: l.user, publicKey: l.publicKey, hostKey: l.hostKey, ready: l.hostKey !== '' } : { host: this.store.settings.host, port: 22, user: 'orbitalog', publicKey: '', hostKey: '', ready: false };
  }
  logPrepare(host: string, port: number, user: string): string {
    void this.api;
    const h = host.trim();
    if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(h)) throw new AppFault('BAD_ADDRESS', tr('Adresa servera nie je správna.'));
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new AppFault('BAD_ADDRESS', tr('Port nie je správny. Zvyčajne je 22.'));
    const old = this.store.log;
    const key = old ? null : newKey();
    const publicKey = old?.publicKey ?? key!.publicKey;
    const script = setupScript(user, publicKey);
    this.store.setLog({ host: h, port, user, publicKey, secret: old?.secret ?? this.vault.seal(key!.secret), hostKey: old && old.host === h && old.port === port ? old.hostKey : '' });
    return script;
  }
  private access() {
    void this.api;
    const l = this.store.log;
    if (!l) throw new AppFault('NO_LOG', tr('Pripojenie k záznamu ešte nie je nastavené.'));
    let secret: string;
    try { secret = this.vault.open(l.secret); } catch { throw new AppFault('NO_LOG', tr('Kľúč sa na tomto počítači nedá otvoriť. Zrušte pripojenie a nastavte ho znova.')); }
    return { l, secret };
  }
  async logConnect(): Promise<LogConnect> {
    const { l, secret } = this.access();
    this.seenKey = '';
    try {
      const said = await sshRun(l, secret, 'test', (f) => { this.seenKey = f; return l.hostKey === f; }, async (o) => { let s = ''; for await (const c of o) s += String(c).slice(0, 200); return s.trim(); });
      if (said !== 'OK') throw new AppFault('LOG_READ', said === 'NECITATELNY' ? tr('Používateľ na serveri nesmie súbor /var/log/zimbra.log čítať. Súboru treba pridať právo na čítanie.') : tr('Server odpovedal inak, ako mal. Spustite na ňom prípravné príkazy znova.'));
      return { state: 'ok' };
    } catch (e) {
      if (e instanceof AppFault && e.code === 'SSH_HOST' && this.seenKey) return { state: 'key', fingerprint: this.seenKey, changed: l.hostKey !== '' };
      throw e;
    }
  }
  logTrust(fingerprint: string): true {
    const l = this.store.log;
    if (!l || !this.seenKey || fingerprint !== this.seenKey) throw new AppFault('CERT_UNTRUSTED', tr('Odtlačok sa nezhoduje s overovaným serverom.'));
    this.store.setLog({ ...l, hostKey: fingerprint });
    return true;
  }
  logForget(): true { this.store.setLog(undefined); return true; }

  async logSsh(days: number): Promise<LogInfo> {
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new AppFault('BAD_INPUT', tr('Neplatný počet dní.'));
    const { l, secret } = this.access();
    if (!l.hostKey) throw new AppFault('NO_LOG', tr('Najprv overte kľúč servera.'));
    // O jeden súbor viac: záznam sa na serveri strieda v noci, nie presne o polnoci.
    return this.readLog(tr`${days === 1 ? tr('dnes') : tr`${days} dní`}, cez SSH`, 'ssh', [() => sshRun(l, secret, String(Math.min(99, days + 1)), (f) => f === l.hostKey, (o) => this.feed(o, true))]);
  }
  async logFiles(files: string[]): Promise<LogInfo> {
    void this.api;
    const first = await Promise.all(files.map(async (f) => {
      const h = await open(f, 'r').catch(() => { throw new AppFault('FILE', tr('Súbor sa nepodarilo otvoriť.')); });
      try { const b = Buffer.alloc(2); await h.read(b, 0, 2, 0); return { f, gz: b[0] === 0x1f && b[1] === 0x8b, m: (await h.stat()).mtimeMs }; } finally { await h.close(); }
    }));
    first.sort((a, b) => a.m - b.m);
    return this.readLog(files.length === 1 ? tr('zo súboru') : tr`zo súborov: ${files.length}`, 'súbor', first.map((x) => () => this.feed(createReadStream(x.f), x.gz)));
  }
  private next: MailLog | null = null;
  private async feed(from: Readable, gz: boolean): Promise<void> {
    const log = this.next!;
    let broken: unknown = null;
    const src = gz ? pipeline(from, createGunzip(), (e) => { if (e) broken = e; }) : from;
    const lines = createInterface({ input: src, crlfDelay: Infinity });
    try { for await (const line of lines) if (line.length < 20_000) log.line(line); } catch (e) { broken = e; }
    if (broken) throw broken instanceof AppFault ? broken : new AppFault('LOG_READ', tr('Záznam sa nepodarilo prečítať celý. Skúste to znova.'));
  }
  private async readLog(source: string, from: 'ssh' | 'súbor', parts: (() => Promise<void>)[]): Promise<LogInfo> {
    if (this.next) throw new AppFault('BUSY', tr('Záznam sa už načítava.'));
    const domains = new Set((await this.api.editOptions()).domains);
    const log = this.next = new MailLog(domains);
    try {
      for (const p of parts) await p();
      log.finish();
      this.diag.setLog(from, true, log.summary());
      if (!log.matched) throw new AppFault('LOG_READ', log.read ? tr('V zázname nie sú žiadne riadky o prenose pošty.') : tr('Záznam je prázdny.'));
      this.journal.end(this.journal.start({ server: this.soap!.target.host, admin: this.store.settings.adminName, title: tr('Zobrazenie záznamu pošty'), target: source, rows: [] }), 'done');
      this.log = log;
      return { source, rows: log.size, lines: log.read, from: log.range?.from ?? null, to: log.range?.to ?? null, truncated: log.truncated };
    } catch (e) {
      // Pri prázdnom alebo cudzom súbore ostanú počty, tie povedia viac než kód chyby.
      if (!(e instanceof AppFault && e.code === 'LOG_READ' && !log.matched && log.read)) this.diag.setLog(from, false, e instanceof AppFault ? e.code : 'UNKNOWN');
      throw e;
    } finally { this.next = null; }
  }
  get mailLog(): MailLog { void this.api; if (!this.log) throw new AppFault('NO_LOG', tr('Najprv načítajte záznam.')); return this.log; }
  /** Export sa zapíše do denníka aj s použitým filtrom. */
  logExported(f: LogFilter, count: number) {
    const day = (t: number | null) => (t === null ? '' : new Date(t).toLocaleString(locale()));
    const rows = ([[tr('Hľadanie'), f.text], [tr('Odosielateľ'), f.from], [tr('Príjemca'), f.to], [tr('Výsledok'), f.result && RESULT[f.result]], [tr('Smer'), f.dir && DIR[f.dir]], [tr('Od'), day(f.since)], [tr('Do'), day(f.until)]] as const).filter(([, v]) => v).map(([label, v]) => ({ label, before: '', after: String(v) }));
    this.journal.end(this.journal.start({ server: this.soap!.target.host, admin: this.store.settings.adminName, title: tr('Export záznamu pošty'), target: tr`${count} riadkov`, rows }), 'done');
  }

  logout(): true { this.log = null; this.dump = null; this.batch?.clear(); this.batch = null; this.soap = null; this.zimbra = null; this.writer = null; this.until = 0; return true; }
  get api(): Zimbra {
    if (!this.zimbra) throw new AppFault('service.AUTH_REQUIRED', tr('Najprv sa prihláste.'));
    return this.zimbra;
  }
  diagnosticsText(appVersion: string): string { return this.diag.text(appVersion, this.zimbra?.version ?? ''); }
}
