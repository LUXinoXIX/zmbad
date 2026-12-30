/** Údaje zo servera prevedené do tvaru, s ktorým pracuje rozhranie. */
import { isMulti, settingsOf, type SettingsOf } from '../shared/settings';
import type { CertRow, Entity, Graphs, Point, ServerSettings, ZimletRow, TrashPage, Reindex, ListAttr, ListDetail, ListRow, Member, Resource, ResourceAttr, Sender, Grant, MailFlow, Shares, DeleteInfo, EditAttr, EditOptions, ForwardRow, AccountDetail, AccountRow, AccountStatus, DiskRow, Listing, Overview, Part, QueueCount, QueueList, ServerInfo, ServiceRow } from '../shared/types';
import { AppFault } from './errors';
import { redirects } from './sieve';
import { LIST_WRITE_ATTRS, MULTI_ATTRS, RESOURCE_WRITE_ATTRS, WRITE_ATTRS, type J, type SoapClient } from './soap';
import { lang, tr } from '../shared/i18n';

const PAGE = 500;
const DAY = 86_400_000;
export const FULL_PERCENT = 95;
export const INACTIVE_DAYS = 180;

export const list = <T = J>(v: T | T[] | undefined | null): T[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const num = (v: unknown): number | null => { const n = Number(v); return v === undefined || v === null || v === '' || !Number.isFinite(n) ? null : n; };
const text_ = (v: J): string => text(v);
const text = (v: J): string => String(typeof v === 'object' && v !== null ? (list(v)[0]?._content ?? '') : v ?? '');

/** Atribúty prídu ako pole {n, _content} alebo ako objekt _attrs. */
export function attrs(o: J): Map<string, string[]> {
  const m = new Map<string, string[]>();
  const add = (k: string, v: unknown) => { const a = m.get(k); if (a) a.push(String(v)); else m.set(k, [String(v)]); };
  for (const a of list(o?.a)) if (a?.n) add(String(a.n), a._content ?? '');
  for (const [k, v] of Object.entries(o?._attrs ?? {})) for (const x of list(v as J)) add(k, x);
  return m;
}
const one = (m: Map<string, string[]>, k: string) => m.get(k)?.[0] ?? '';
const flag = (m: Map<string, string[]>, k: string) => (m.has(k) ? one(m, k).toUpperCase() === 'TRUE' : null);

/** 20261229170000Z alebo 20261229170000.123Z */
export function ldapTime(s: string): number | null {
  const x = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:\.\d+)?Z$/.exec(s);
  return x ? Date.UTC(+x[1]!, +x[2]! - 1, +x[3]!, +x[4]!, +x[5]!, +x[6]!) : null;
}

const STATUSES = new Set(['active', 'lockout', 'locked', 'closed', 'maintenance', 'pending']);
const status = (s: string): AccountStatus => (STATUSES.has(s) ? (s as AccountStatus) : 'unknown');
export const percent = (a: AccountRow): number | null => (a.usedBytes !== null && a.quotaBytes ? (a.usedBytes / a.quotaBytes) * 100 : null);

export const EDIT_ATTRS: readonly EditAttr[] = [...WRITE_ATTRS] as EditAttr[];
const forwards = (m: Map<string, string[]>) => (m.get('zimbraPrefMailForwardingAddress') ?? []).flatMap((x) => x.split(',')).map((x) => x.trim()).filter(Boolean);
/** Hodnoty uložené priamo na konte, bez hodnôt z triedy. */
export interface Fresh { id: string; email: string; own: Record<EditAttr, string>; aliases: string[]; isAdmin: boolean; isSystem: boolean; tokenValue: number }

const LIST_ATTRS = ['displayName', 'zimbraAccountStatus', 'zimbraCOSId', 'zimbraLastLogonTimestamp', 'zimbraCreateTimestamp', 'zimbraIsAdminAccount', 'zimbraIsSystemAccount', 'zimbraIsSystemResource', 'zimbraMailQuota'];

/** Prihlásenie vypršalo → chyba patrí celej obrazovke, nie jej časti. */
const isAuth = (e: unknown) => e instanceof AppFault && /AUTH_|CERT_/.test(e.code);
async function part<T>(f: () => Promise<T>): Promise<Part<T>> {
  try { return { ok: true, data: await f() }; } catch (e) {
    if (isAuth(e)) throw e;
    return { ok: false, error: e instanceof AppFault ? e.message : tr('Údaj sa nepodarilo načítať.') };
  }
}

export class Zimbra {
  version = '';
  private ownId = '';
  private cos: Map<string, string> | null = null;
  private serverName = '';
  private cache: { at: number; rows: Promise<AccountRow[]> } | null = null;
  constructor(private readonly soap: SoapClient) {}

  async login(name: string, password: string): Promise<void> {
    await this.soap.login(name, password);
    const info = list((await this.soap.call('GetVersionInfo')).info)[0] ?? {};
    // Overuje sa len číslo verzie, nie celý popis zostavenia.
    this.version = /\d+\.\d+\.\d+/.exec(`${info.version ?? ''} ${info.release ?? ''}`)?.[0] ?? '';
    try { const me = list((await this.soap.call('GetAccount', { account: { by: 'name', _content: name } })).account)[0]; this.ownId = String(me?.id ?? ''); this.ownEmail = String(me?.name ?? name).toLowerCase(); } catch (e) { if (isAuth(e)) throw e; }
  }

  /** Ak sa vlastné konto nedá zistiť, za vlastné sa z opatrnosti považuje každý správca. */
  isOwn(a: { id: string; isAdmin: boolean }): boolean { return this.ownId ? a.id === this.ownId : a.isAdmin; }

  async fresh(id: string): Promise<Fresh> {
    const o = list((await this.soap.call('GetAccount', { applyCos: 0, account: { by: 'id', _content: id } })).account)[0];
    if (!o) throw new AppFault('BAD_REPLY', tr('Server konto nevrátil.'));
    const m = attrs(o);
    return {
      id: String(o.id), email: String(o.name), aliases: m.get('zimbraMailAlias') ?? [], isAdmin: flag(m, 'zimbraIsAdminAccount') === true,
      isSystem: flag(m, 'zimbraIsSystemAccount') === true || flag(m, 'zimbraIsSystemResource') === true, tokenValue: num(one(m, 'zimbraAuthTokenValidityValue')) ?? 0,
      own: Object.fromEntries(EDIT_ATTRS.map((k) => [k, MULTI_ATTRS.has(k) ? [...(m.get(k) ?? [])].sort().join(',') : one(m, k)])) as Record<EditAttr, string>,
    };
  }

  async editOptions(): Promise<EditOptions> {
    const classes = [...(await this.cosNames())].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, lang()));
    return { classes, domains: (await this.domains()).filter((d) => !d.alias).map((d) => d.name) };
  }
  private domainCache: { at: number; rows: { name: string; alias: boolean }[] } | null = null;
  private async domains(): Promise<{ name: string; alias: boolean }[]> {
    if (!this.domainCache || Date.now() - this.domainCache.at > 60_000) {
      const rows = list((await this.soap.call('GetAllDomains')).domain).map((d: J) => ({ name: String(d.name).toLowerCase(), alias: one(attrs(d), 'zimbraDomainType') === 'alias' }));
      this.domainCache = { at: Date.now(), rows: rows.sort((a, b) => a.name.localeCompare(b.name)) };
    }
    return this.domainCache.rows;
  }
  /** Adresa mimo všetkých domén tohto servera. */
  async isExternal(email: string): Promise<boolean> {
    const d = email.split('@').pop()!.toLowerCase();
    return !(await this.domains()).some((x) => x.name === d);
  }

  /** Všetky presmerovania: nastavené na kontách aj vo filtroch používateľov. */
  async forwards(): Promise<ForwardRow[]> {
    const out: ForwardRow[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const r = await this.soap.call('SearchDirectory', { query: '(|(zimbraPrefMailForwardingAddress=*)(zimbraMailForwardingAddress=*)(zimbraMailSieveScript=*))', types: 'accounts', limit: PAGE, offset, sortBy: 'name', sortAscending: 1, attrs: 'displayName,zimbraPrefMailForwardingAddress,zimbraMailForwardingAddress,zimbraPrefMailLocalDeliveryDisabled,zimbraFeatureMailForwardingEnabled,zimbraMailSieveScript' });
      const got = list(r.account);
      for (const o of got) {
        const m = attrs(o);
        const base = { id: String(o.id), email: String(o.name), displayName: one(m, 'displayName'), keepsCopy: flag(m, 'zimbraPrefMailLocalDeliveryDisabled') !== true, allowed: flag(m, 'zimbraFeatureMailForwardingEnabled') !== false };
        for (const to of forwards(m)) out.push({ ...base, to, kind: 'user', rule: '', external: await this.isExternal(to) });
        for (const to of m.get('zimbraMailForwardingAddress') ?? []) out.push({ ...base, to, kind: 'hidden', rule: '', external: await this.isExternal(to) });
        for (const f of redirects(one(m, 'zimbraMailSieveScript'))) out.push({ ...base, to: f.to, kind: 'filter', rule: f.rule, keepsCopy: f.copy, external: await this.isExternal(f.to) });
      }
      if (!got.length || !(r.more === true || r.more === 1 || r.more === '1')) break;
    }
    return out.sort((a, b) => Number(b.external) - Number(a.external) || a.email.localeCompare(b.email, lang()));
  }

  async deleteInfo(id: string): Promise<DeleteInfo> {
    const a = await this.account(id);
    const own = new Set([a.email, ...a.aliases]);
    const from = await part(async () => [...new Set((await this.forwards()).filter((f) => f.id !== id && own.has(f.to.toLowerCase())).map((f) => f.email))]);
    return { email: a.email, displayName: a.displayName, usedBytes: a.usedBytes, lastLogin: a.lastLogin, aliases: a.aliases, lists: a.lists?.map((l) => l.name) ?? null, forwardedFrom: from.ok ? from.data : null };
  }

  /** Priečinky, ktoré sú zdieľané, a všetky kalendáre. */
  async shares(token: string): Promise<Shares> {
    const r = await this.soap.folders(token);
    const out: Shares = { folders: [], mounted: [] };
    const walk = (f: J, path: string) => {
      const grants = list(list(f.acl)[0]?.grant).map((g: J): Grant => ({ zid: String(g.zid ?? ''), gt: String(g.gt ?? ''), name: String(g.d ?? ''), perm: String(g.perm ?? '') }));
      const view = String(f.view ?? '');
      if (path && (grants.length || view === 'appointment')) out.folders.push({ id: String(f.id), path, view, grants });
      for (const l of list(f.link)) out.mounted.push({ path: `${path}${path ? '/' : ''}${String(l.name)}`, view: String(l.view ?? ''), owner: String(l.owner ?? ''), perm: String(l.perm ?? '') });
      for (const c of list(f.folder)) walk(c, `${path}${path ? '/' : ''}${String(c.name)}`);
    };
    for (const root of list(r.folder)) walk(root, '');
    return out;
  }

  /** Prejde všetky strany hľadania v adresári. */
  private async *search(types: string, wanted: string): AsyncGenerator<J> {
    for (let offset = 0; ; offset += PAGE) {
      const r = await this.soap.call('SearchDirectory', { query: '', types, limit: PAGE, offset, sortBy: 'name', sortAscending: 1, attrs: wanted });
      const got = [...list(r.account), ...list(r.alias), ...list(r.dl), ...list(r.calresource)];
      yield* got;
      if (!got.length || !(r.more === true || r.more === 1 || r.more === '1')) return;
    }
  }

  private known: { at: number; all: Promise<Set<string>> } | null = null;
  /** Všetky adresy na serveri: kontá, ďalšie adresy, zoznamy aj zdroje. */
  addresses(refresh = false): Promise<Set<string>> {
    if (!refresh && this.known && Date.now() - this.known.at < 5 * 60_000) return this.known.all;
    const all = (async () => { const out = new Set<string>(); for await (const o of this.search('accounts,aliases,distributionlists,dynamicgroups,resources', 'zimbraId')) out.add(String(o.name).toLowerCase()); return out; })();
    const mine = { at: Date.now(), all };
    this.known = mine;
    all.catch(() => { if (this.known === mine) this.known = null; });
    return all;
  }
  forgetAddresses() { this.known = null; }

  /** Kam adresa patrí. V zástupnej doméne sa existencia overiť nedá, preto sa berie ako platná. */
  async whereIs(emails: string[]): Promise<Member[]> {
    const domains = new Map((await this.domains()).map((d) => [d.name, d.alias]));
    let known: Set<string> | null = null;
    try { if (emails.length) known = await this.addresses(); } catch (e) { if (isAuth(e)) throw e; }
    return emails.map((email) => {
      const e = email.toLowerCase(); const alias = domains.get(e.split('@').pop()!);
      return { email, where: alias === undefined ? 'out' : alias || !known || known.has(e) ? 'in' : 'missing' };
    });
  }

  private listRow(o: J): ListRow {
    const m = attrs(o);
    return { id: String(o.id), email: String(o.name), displayName: one(m, 'displayName'), dynamic: o.dynamic === true || o.dynamic === 1 || o.dynamic === '1', hidden: flag(m, 'zimbraHideInGal') === true, receives: one(m, 'zimbraMailStatus') !== 'disabled' };
  }
  async lists(): Promise<ListRow[]> {
    const out: ListRow[] = [];
    for await (const o of this.search('distributionlists,dynamicgroups', LIST_WRITE_ATTRS.join(','))) out.push(this.listRow(o));
    return out.sort((a, b) => a.email.localeCompare(b.email, lang()));
  }

  /** Zoznam bez dopĺňania podrobností o členoch; používa sa aj na kontrolu pred zmenou a po nej. */
  async rawList(by: 'id' | 'name', key: string): Promise<{ row: ListRow; aliases: string[]; members: string[]; owners: { zid: string; gt: string; name: string }[]; byRule: boolean; own: Record<ListAttr, string> }> {
    const o = list((await this.soap.call('GetDistributionList', { limit: 0, offset: 0, dl: { by, _content: key } })).dl)[0];
    if (!o) throw new AppFault('BAD_REPLY', tr('Server zoznam nevrátil.'));
    const m = attrs(o); const row = this.listRow(o); const url = one(m, 'memberURL');
    return {
      row, aliases: (m.get('zimbraMailAlias') ?? []).filter((x) => x.toLowerCase() !== row.email.toLowerCase()), members: list(o.dlm).map(text).filter(Boolean),
      owners: list(o.owners).flatMap((x: J) => list(x.owner)).map((x: J) => ({ zid: String(x.id ?? ''), gt: String(x.type ?? 'usr'), name: String(x.name ?? '') })),
      byRule: url !== '' && !url.startsWith('ldap:///??sub?(|(zimbraMemberOf='),
      own: Object.fromEntries(LIST_WRITE_ATTRS.map((k) => [k, one(m, k)])) as Record<ListAttr, string>,
    };
  }
  async senders(id: string): Promise<Sender[]> {
    return list((await this.soap.call('GetGrants', { target: { type: 'dl', by: 'id', _content: id } })).grant).flatMap((g: J) => {
      const right = list(g.right)[0]; const who = list(g.grantee)[0];
      return text(right) === 'sendToDistList' && who ? [{ zid: String(who.id ?? ''), gt: String(who.type ?? ''), name: String(who.name ?? ''), deny: right?.deny === true || right?.deny === 1 || right?.deny === '1' }] : [];
    });
  }
  async list(id: string): Promise<ListDetail> {
    const r = await this.rawList('id', id);
    const senders = await part(() => this.senders(id));
    const enforced = await part(async () => list((await this.soap.call('GetAllServers')).server).some((x: J) => flag(attrs(x), 'zimbraMilterServerEnabled') === true));
    return { ...r.row, aliases: r.aliases, members: await this.whereIs(r.members), owners: r.owners, byRule: r.byRule, own: r.own, senders: senders.ok ? senders.data : null, enforced: enforced.ok ? enforced.data : null };
  }

  async reindex(id: string): Promise<Reindex> {
    const r = await this.soap.repair(id, 'status'); const p = list(r.progress)[0] ?? {};
    return { running: r.status === 'running', done: num(p.numSucceeded) ?? 0, left: num(p.numRemaining) ?? 0, failed: num(p.numFailed) ?? 0 };
  }
  async trash(token: string, text: string, offset: number): Promise<Omit<TrashPage, 'enabled'>> {
    const r = await this.soap.trash(token, text, offset);
    return { more: r.more === true || r.more === 1 || r.more === '1', items: list(r.m).map((m: J) => { const f = list(m.e).find((e: J) => e.t === 'f'); return { id: String(m.id), at: num(m.d), from: String(f?.a ?? ''), subject: text_(m.su), sizeBytes: num(m.s) }; }) };
  }

  private values(of: SettingsOf, m: Map<string, string[]>): Record<string, string> {
    return Object.fromEntries(settingsOf(of).map((s) => {
      const v = m.get(s.attr) ?? [];
      return [s.attr, s.kind === 'rbl' ? v.map((x) => /^reject_rbl_client\s+(\S+)$/.exec(x.trim())?.[1]).filter(Boolean).sort().join('\n') : isMulti(s.kind) ? [...v].sort().join('\n') : v[0] ?? ''];
    }));
  }
  /** Meno prihláseného konta; podľa neho sa chráni vlastná doména. */
  ownEmail = '';
  async settings(): Promise<ServerSettings> {
    const rows = await this.accounts().catch((e: unknown) => { if (isAuth(e)) throw e; return null; });
    const cos = list((await this.soap.call('GetAllCos')).cos); const domains = list((await this.soap.call('GetAllDomains')).domain);
    const config = attrs(await this.soap.call('GetAllConfig'));
    this.cos = new Map(cos.map((c: J) => [String(c.id), String(c.name)])); this.domainCache = null;
    return {
      domains: domains.map((d: J): Entity => { const name = String(d.name).toLowerCase(); const m = attrs(d); return { id: String(d.id), name, values: this.values('domain', m), accounts: rows ? rows.filter((a) => a.email.toLowerCase().endsWith(`@${name}`)).length : null, protected: name === this.ownEmail.split('@').pop(), alias: one(m, 'zimbraDomainType') === 'alias' }; }).sort((a, b) => a.name.localeCompare(b.name)),
      classes: cos.map((c: J): Entity => ({ id: String(c.id), name: String(c.name), values: this.values('cos', attrs(c)), accounts: rows ? rows.filter((a) => a.cos === String(c.name)).length : null, protected: /^default(External)?$/i.test(String(c.name)), alias: false })).sort((a, b) => a.name.localeCompare(b.name, lang())),
      config: { id: 'config', name: tr('Celý server'), values: this.values('config', config), accounts: null, protected: false, alias: false },
    };
  }
  /** Ostatné obmedzenia príjmu, ktoré program needituje a musí ich zachovať. */
  async otherRestrictions(): Promise<string[]> { return (attrs(await this.soap.call('GetAllConfig')).get('zimbraMtaRestriction') ?? []).filter((x) => !/^reject_rbl_client\s+\S+$/.test(x.trim())); }
  forgetClasses() { this.cos = null; this.domainCache = null; }

  async zimlets(): Promise<ZimletRow[]> {
    const yes = (v: unknown) => v === true || v === 'true' || v === '1' || v === 1;
    return list(list((await this.soap.call('GetZimletStatus')).zimlets)[0]?.zimlet).map((z: J): ZimletRow => ({ name: String(z.name), on: z.status === 'enabled', system: yes(z.extension) })).sort((a, b) => a.name.localeCompare(b.name));
  }
  private certCache: { at: number; rows: CertRow[] } | null = null;
  /** Server ich číta príkazmi, čo chvíľu trvá, preto sa výsledok hodinu pamätá. */
  async certs(refresh = false): Promise<CertRow[]> {
    if (!refresh && this.certCache && Date.now() - this.certCache.at < 3_600_000) return this.certCache.rows;
    const id = String(list((await this.soap.call('GetAllServers')).server)[0]?.id ?? '');
    const rows = list((await this.soap.call('GetCert', { server: id, type: 'all' })).cert).map((c: J): CertRow => ({ service: String(c.type ?? ''), server: String(c.server ?? ''), subject: text(c.subject), issuer: text(c.issuer), validTo: text(c.notAfter), names: text(c.SubjectAltName) }));
    this.certCache = { at: Date.now(), rows };
    return rows;
  }
  async graphs(days: number): Promise<Graphs> {
    if (![1, 7, 30].includes(days)) throw new AppFault('BAD_INPUT', tr('Neplatné obdobie.'));
    const end = Math.floor(Date.now() / 1000); const hn = await this.server();
    const load = async (name: string) => list(list(list((await this.soap.call('GetLoggerStats', { hostname: { hn }, stats: { name }, startTime: { time: String(end - days * 86_400) }, endTime: { time: String(end) } })).hostname)[0]?.stats)[0]?.values).map((v: J) => ({ t: (num(v.t) ?? 0) * 1000, v: new Map(list(v.stat).map((s: J) => [String(s.name), num(s.value)])) })).sort((a, b) => a.t - b.t);
    const get = async (name: string) => { const r = await part(() => load(name)); return r.ok ? r.data : []; };
    const mail = await get('zmmtastats'); const cpu = await get('cpu.csv'); const vm = await get('vm.csv');
    let step = Infinity; for (let i = 1; i < mail.length; i++) { const d = mail[i]!.t - mail[i - 1]!.t; if (d > 0 && d < step) step = d; }
    if (!Number.isFinite(step)) step = 300_000;
    const size = days === 1 ? 3_600_000 : days === 7 ? 6 * 3_600_000 : 86_400_000;
    // Počty sa sčítajú, vyťaženie sa priemeruje. Prázdny úsek sa vynechá, nula by klamala.
    const bucket = (rows: { t: number; v: number | null }[], mean: boolean): Point[] => {
      const off = new Date().getTimezoneOffset() * 60_000; const m = new Map<number, number[]>();
      for (const r of rows) if (r.v !== null) { const k = Math.floor((r.t - off) / size) * size + off; const a = m.get(k); if (a) a.push(r.v); else m.set(k, [r.v]); }
      return [...m].sort((a, b) => a[0] - b[0]).map(([t, a]) => ({ t, v: a.reduce((x, y) => x + y, 0) / (mean ? a.length : 1) }));
    };
    const filtered = mail.some((x) => (x.v.get('filter_count') ?? 0) > 0);
    const times = (k: string) => mail.map((x) => { const v = x.v.get(k); return { t: x.t, v: v === undefined || v === null ? null : v * (step / 1000) }; });
    return {
      mail: bucket(times(filtered ? 'filter_count' : 'mta_count'), false), spam: bucket(times('filter_spam'), false),
      cpu: bucket(cpu.map((x) => { const i = x.v.get('cpu:idle') ?? null; return { t: x.t, v: i === null ? null : Math.max(0, 100 - i) }; }), true),
      memory: bucket(vm.map((x) => { const all = x.v.get('MemTotal'); const free = x.v.get('MemFree'); return { t: x.t, v: all && free !== null && free !== undefined ? Math.max(0, ((all - free - (x.v.get('Buffers') ?? 0) - (x.v.get('Cached') ?? 0)) / all) * 100) : null }; }), true),
    };
  }

  private resourceRow(o: J): Resource {
    const m = attrs(o);
    return { id: String(o.id), email: String(o.name), own: Object.fromEntries(RESOURCE_WRITE_ATTRS.map((k) => [k, MULTI_ATTRS.has(k) ? [...(m.get(k) ?? [])].sort().join(',') : one(m, k)])) as Record<ResourceAttr, string> };
  }
  async resources(): Promise<Resource[]> {
    const out: Resource[] = [];
    for await (const o of this.search('resources', RESOURCE_WRITE_ATTRS.join(','))) out.push(this.resourceRow(o));
    return out.sort((a, b) => (a.own.displayName || a.email).localeCompare(b.own.displayName || b.email, lang()));
  }
  async resource(by: 'id' | 'name', key: string): Promise<Resource> {
    const o = list((await this.soap.call('GetCalendarResource', { applyCos: 0, calresource: { by, _content: key } })).calresource)[0];
    if (!o) throw new AppFault('BAD_REPLY', tr('Server zdroj nevrátil.'));
    return this.resourceRow(o);
  }

  /** Nájde konto alebo zoznam na serveri. Neznámu adresu by Zimbra zdieľala ako hosťa mimo firmy. */
  async grantee(email: string): Promise<{ zid: string; gt: string; name: string }> {
    try {
      const o = list((await this.soap.call('GetAccount', { applyCos: 0, account: { by: 'name', _content: email } })).account)[0];
      if (o) return { zid: String(o.id), gt: 'usr', name: String(o.name) };
    } catch (e) { if (!(e instanceof AppFault) || e.code !== 'account.NO_SUCH_ACCOUNT') throw e; }
    try {
      const d = list((await this.soap.call('GetDistributionList', { limit: 1, dl: { by: 'name', _content: email } })).dl)[0];
      if (d) return { zid: String(d.id), gt: 'grp', name: String(d.name) };
    } catch (e) { if (!(e instanceof AppFault) || e.code !== 'account.NO_SUCH_DISTRIBUTION_LIST') throw e; }
    throw new AppFault('BAD_INPUT', tr`Konto ani zoznam ${email} na serveri neexistuje.`);
  }

  private flow = async (): Promise<MailFlow> => {
    const now = Math.floor(Date.now() / 1000);
    const r = await this.soap.call('GetLoggerStats', { hostname: { hn: await this.server() }, stats: { name: 'zmmtastats' }, startTime: { time: String(now - 86_400) }, endTime: { time: String(now) } });
    const rows = list(list(list(r.hostname)[0]?.stats)[0]?.values).map((v: J) => ({ t: num(v.t) ?? 0, v: new Map(list(v.stat).map((s: J) => [String(s.name), num(s.value)])) })).sort((a, b) => a.t - b.t);
    if (!rows.length) throw new AppFault('EMPTY', tr('Server počet správ nevrátil. Údaje dodáva služba logger.'));
    // Hodnoty sú priemer za sekundu, na počet sa násobia dĺžkou intervalu (rovnako ako v pôvodnej konzole).
    let step = Infinity;
    for (let i = 1; i < rows.length; i++) { const d = rows[i]!.t - rows[i - 1]!.t; if (d > 0 && d < step) step = d; }
    if (!Number.isFinite(step)) step = 300;
    const sum = (k: string) => Math.round(rows.reduce((s, x) => s + (x.v.get(k) ?? 0) * step, 0));
    // Správa kontrolovaná antispamom prejde poštovým serverom dvakrát, preto má prednosť počet z filtra.
    const last = rows.filter((x) => (x.v.get('mta_count') ?? 0) > 0 || (x.v.get('filter_count') ?? 0) > 0).pop();
    return { delivered: sum('filter_count') || sum('mta_count'), spam: sum('filter_spam'), virus: sum('filter_virus'), lastAt: last ? last.t * 1000 : null };
  };
  queueServer(): Promise<string> { return this.server(); }

  dropRow(id: string) {
    const c = this.cache;
    if (c) this.cache = { at: c.at, rows: c.rows.then((r) => r.filter((a) => a.id !== id)) };
  }

  /** Adresa webmailu pre konto, ako ju pozná server. */
  async webmail(id: string): Promise<string> {
    const r = await this.soap.call('GetAccountInfo', { account: { by: 'id', _content: id } });
    const raw = text(list(r.publicMailURL)[0]);
    let u: URL;
    try { u = new URL(raw || `https://${this.soap.target.host}`); } catch { throw new AppFault('BAD_REPLY', tr('Server nevrátil adresu webmailu.')); }
    // Prístup do schránky sa cez nešifrované spojenie neposiela.
    return u.protocol === 'https:' ? u.origin : `https://${u.hostname}`;
  }

  /** Po zmene načíta len dotknuté konto, nie celý zoznam. */
  async refreshRow(id: string): Promise<void> {
    const cache = this.cache;
    if (!cache) return;
    const o = list((await this.soap.call('GetAccount', { account: { by: 'id', _content: id } })).account)[0];
    if (!o) return;
    const rows = await cache.rows;
    const old = rows.find((a) => a.id === id);
    const row = { ...this.row(o, await this.cosNames(), new Map()), usedBytes: old ? old.usedBytes : 0 };
    const next = [...rows.filter((a) => a.id !== id), row].sort((a, b) => a.email.localeCompare(b.email, lang()));
    if (this.cache === cache) this.cache = { at: cache.at, rows: Promise.resolve(next) };
  }

  private async cosNames(): Promise<Map<string, string>> {
    if (!this.cos) {
      try { this.cos = new Map(list((await this.soap.call('GetAllCos')).cos).map((c: J) => [String(c.id), String(c.name)])); } catch (e) {
        if (isAuth(e)) throw e;
        return new Map();
      }
    }
    return this.cos;
  }

  private row(o: J, cos: Map<string, string>, used: Map<string, { used: number; limit: number }>): AccountRow {
    const m = attrs(o);
    const id = String(o.id);
    const q = used.get(id);
    const cosId = one(m, 'zimbraCOSId');
    return {
      id, email: String(o.name), displayName: one(m, 'displayName'), status: status(one(m, 'zimbraAccountStatus')),
      cos: cosId ? cos.get(cosId) ?? tr('neznáma') : tr('predvolená'),
      usedBytes: q?.used ?? null, quotaBytes: q?.limit ?? num(one(m, 'zimbraMailQuota')),
      lastLogin: ldapTime(one(m, 'zimbraLastLogonTimestamp')), created: ldapTime(one(m, 'zimbraCreateTimestamp')),
      isAdmin: flag(m, 'zimbraIsAdminAccount') === true,
      isSystem: flag(m, 'zimbraIsSystemAccount') === true || flag(m, 'zimbraIsSystemResource') === true,
    };
  }

  private async quotas(): Promise<Map<string, { used: number; limit: number }>> {
    const r = await this.soap.call('GetQuotaUsage');
    return new Map(list(r.account).map((a: J) => [String(a.id), { used: num(a.used) ?? 0, limit: num(a.limit) ?? 0 }]));
  }

  accounts(refresh = false): Promise<AccountRow[]> {
    if (!refresh && this.cache && Date.now() - this.cache.at < 5 * 60_000) return this.cache.rows;
    const rows = this.loadAccounts();
    this.cache = { at: Date.now(), rows };
    rows.catch(() => { if (this.cache?.rows === rows) this.cache = null; });
    return rows;
  }

  private async loadAccounts(): Promise<AccountRow[]> {
    const cos = await this.cosNames();
    let used = new Map<string, { used: number; limit: number }>();
    try { used = await this.quotas(); } catch (e) { if (isAuth(e)) throw e; }
    const out = new Map<string, AccountRow>();
    for (let offset = 0; ; offset += PAGE) {
      const r = await this.soap.call('SearchDirectory', { query: '', types: 'accounts', limit: PAGE, offset, sortBy: 'name', sortAscending: 1, attrs: LIST_ATTRS.join(',') });
      const got = list(r.account);
      for (const a of got) out.set(String(a.id), this.row(a, cos, used));
      if (!got.length || !(r.more === true || r.more === 1 || r.more === '1')) break;
    }
    return [...out.values()].sort((a, b) => a.email.localeCompare(b.email, lang()));
  }

  async account(id: string): Promise<AccountDetail> {
    const base = (await this.accounts()).find((a) => a.id === id);
    const o = list((await this.soap.call('GetAccount', { account: { by: 'id', _content: id } })).account)[0];
    if (!o) throw new AppFault('BAD_REPLY', tr('Server konto nevrátil.'));
    const m = attrs(o);
    const fresh = await this.fresh(id);
    const used = new Map(base && base.usedBytes !== null ? [[id, { used: base.usedBytes, limit: base.quotaBytes ?? 0 }]] : []);
    const lists = await part(async () => list((await this.soap.call('GetAccountMembership', { account: { by: 'id', _content: id } })).dl).map((d: J): Listing => ({ name: String(d.name), via: String(d.via ?? '') })));
    return {
      ...this.row(o, await this.cosNames(), used),
      aliases: m.get('zimbraMailAlias') ?? [],
      forwardUser: forwards(m), forwardAllowed: flag(m, 'zimbraFeatureMailForwardingEnabled'),
      forwardHidden: m.get('zimbraMailForwardingAddress') ?? [],
      keepsCopy: flag(m, 'zimbraPrefMailLocalDeliveryDisabled') !== true,
      imap: flag(m, 'zimbraImapEnabled'), pop3: flag(m, 'zimbraPop3Enabled'),
      lists: lists.ok ? lists.data : null, own: fresh.own, eff: Object.fromEntries(EDIT_ATTRS.map((k) => [k, (m.get(k) ?? []).join(',')])) as Record<EditAttr, string>, isOwn: this.isOwn(fresh),
    };
  }

  private services = async (): Promise<ServiceRow[]> => {
    const rows = list((await this.soap.call('GetServiceStatus')).status)
      .map((s: J): ServiceRow => ({ server: String(s.server ?? ''), service: String(s.service ?? ''), running: text(s) === '1' || s._content === 1 }));
    if (!rows.length) throw new AppFault('EMPTY', tr('Server stav služieb nevrátil. Údaje dodáva služba logger.'));
    return rows;
  };

  private async server(): Promise<string> {
    if (!this.serverName) {
      const all = list((await this.soap.call('GetAllServers')).server);
      const s = all.find((x: J) => attrs(x).get('zimbraServiceEnabled')?.includes('mta')) ?? all[0];
      if (!s?.name) throw new AppFault('EMPTY', tr('Server nevrátil svoj názov.'));
      this.serverName = String(s.name);
    }
    return this.serverName;
  }

  private queueCounts = async (): Promise<QueueCount[]> => {
    const r = await this.soap.call('GetMailQueueInfo', { server: { name: await this.server() } });
    const rows = list(list(r.server)[0]?.queue).map((q: J): QueueCount => ({ name: String(q.name), count: num(q.n) ?? 0 }));
    if (!rows.length) throw new AppFault('EMPTY', tr('Server stav fronty nevrátil.'));
    return rows;
  };

  async queue(name: string): Promise<QueueList> {
    if (!/^(deferred|incoming|active|hold|corrupt)$/.test(name)) throw new AppFault('BAD_QUEUE', tr('Neznáma fronta.'));
    const r = await this.soap.call('GetMailQueue', { server: { name: await this.server(), queue: { name, scan: 1, wait: 20, query: { offset: 0, limit: 200 } } } });
    const q = list(list(r.server)[0]?.queue)[0] ?? {};
    const items = list(q.qi).map((i: J) => {
      const t = num(i.time);
      return { id: String(i.id ?? ''), from: String(i.from ?? ''), to: String(i.to ?? '').split(',').join(', '), receivedAt: t === null ? null : t < 1e11 ? t * 1000 : t, sizeBytes: num(i.size), reason: String(i.reason ?? '') };
    });
    return { items, total: num(q.total) ?? items.length };
  }

  private disks = async (): Promise<DiskRow[]> => {
    const now = Math.floor(Date.now() / 1000);
    const r = await this.soap.call('GetLoggerStats', { hostname: { hn: await this.server() }, stats: { name: 'df.csv' }, startTime: { time: String(now - 3600) }, endTime: { time: String(now) } });
    const values = list(list(list(r.hostname)[0]?.stats)[0]?.values);
    // Stĺpce sa volajú „cesta::údaj“, napr. „/opt::disk_pct_used“. Riadky sú od najstaršieho, platí posledný vyplnený.
    const disks = new Map<string, Record<string, number>>();
    for (const v of values) for (const s of list(v.stat)) {
      const x = /^(.+)::(disk_pct_used|disk_use|disk_space)$/.exec(String(s.name ?? ''));
      const p = num(s.value);
      if (x && p !== null) disks.set(x[1]!, { ...disks.get(x[1]!), [x[2]!]: p });
    }
    // Obrazy balíkov snap a pripojené médiá sú vždy plné na 100 % a nič neznamenajú.
    const rows = [...disks].filter(([name, d]) => d.disk_pct_used !== undefined && !/^\/(snap|var\/lib\/snapd|run|dev|media|cdrom)(\/|$)/.test(name))
      .map(([name, d]): DiskRow => ({ name, usedPercent: d.disk_pct_used!, usedBytes: d.disk_use === undefined ? null : d.disk_use * 1024, totalBytes: d.disk_space === undefined ? null : d.disk_space * 1024 }))
      .sort((x, y) => y.usedPercent - x.usedPercent);
    if (!rows.length) throw new AppFault('EMPTY', tr('Server údaje o diskoch nevrátil. Dodáva ich služba logger.'));
    return rows;
  };

  async overview(refresh: boolean): Promise<Overview> {
    const rowsPart = await part(async () => (await this.accounts(refresh)).filter((a) => !a.isSystem));
    const [services, queue, disks] = [await part(this.services), await part(this.queueCounts), await part(this.disks)];
    const cert = this.soap.cert;
    if (!cert) throw new AppFault('NO_CERT', tr('Certifikát servera nie je známy.'));
    if (!rowsPart.ok) return { accounts: rowsPart, fullest: rowsPart, almostFull: rowsPart, services, queue, disks, cert };
    const rows = rowsPart.data;
    const byStatus: Record<string, number> = {};
    for (const a of rows) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
    const limit = Date.now() - INACTIVE_DAYS * DAY;
    const inactive = rows.filter((a) => a.status === 'active' && (a.lastLogin ?? a.created ?? Infinity) < limit);
    const hasUsage = rows.some((a) => a.usedBytes !== null);
    const noUsage: Part<never> = { ok: false, error: tr('Server zaplnenie schránok nevrátil.') };
    const withQuota = rows.filter((a) => percent(a) !== null).sort((a, b) => percent(b)! - percent(a)!);
    return {
      accounts: { ok: true, data: {
        total: rows.length, domains: new Set(rows.map((a) => a.email.split('@')[1])).size, byStatus,
        usedBytes: hasUsage ? rows.reduce((s, a) => s + (a.usedBytes ?? 0), 0) : null,
        inactive: { count: inactive.length, bytes: inactive.reduce((s, a) => s + (a.usedBytes ?? 0), 0) },
      } },
      fullest: hasUsage ? { ok: true, data: withQuota.slice(0, 5) } : noUsage,
      almostFull: hasUsage ? { ok: true, data: withQuota.filter((a) => percent(a)! >= FULL_PERCENT).length } : noUsage,
      services, queue, disks, cert,
    };
  }

  async serverInfo(): Promise<ServerInfo> {
    const services = await part(this.services);
    const queue = await part(this.queueCounts);
    const disks = await part(this.disks);
    const flow = await part(this.flow);
    if (!this.soap.cert) throw new AppFault('NO_CERT', tr('Certifikát servera nie je známy.'));
    const major = Number(this.version.split('.')[0]);
    return { version: this.version, unsupported: major > 0 && major < 10, cert: this.soap.cert, services, queue, disks, flow };
  }
}
