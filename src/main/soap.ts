/** Administrátorské SOAP rozhranie Zimbry. Čítanie ide vo formáte JSON, zápis v XML ako v pôvodnej konzole. */
import { AppFault, soapFault } from './errors';
import { shapeOf, type Diagnostics } from './diagnostics';
import { download, LONG_TIMEOUT, request, type Target } from './tls';
import { SETTINGS, settingsOf, type SettingsOf } from '../shared/settings';
import type { CertInfo, ListAttr, ResourceAttr } from '../shared/types';
import { tr } from '../shared/i18n';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type J = any;

/** Jediné volania na čítanie, ktoré program smie odoslať. Všetko ostatné sa zastaví ešte pred spojením. */
export const READ_ONLY_CALLS: ReadonlySet<string> = new Set([
  'Auth', 'GetVersionInfo', 'SearchDirectory', 'GetAccount', 'GetAccountMembership', 'GetAccountInfo', 'GetDistributionList', 'GetGrants', 'GetCalendarResource', 'GetAllConfig', 'GetZimletStatus', 'GetCert', 'GetAllCos', 'GetAllDomains', 'GetAllServers',
  'GetQuotaUsage', 'GetServiceStatus', 'GetMailQueueInfo', 'GetMailQueue', 'GetLoggerStats',
]);

/** Jediné volania, ktoré smú server zmeniť, a ich povolené polia. Prejdú len so zapnutými úpravami. */
export const WRITE_CALLS: Readonly<Record<string, readonly string[]>> = {
  ModifyAccount: ['id'], SetPassword: ['id', 'newPassword'], CreateAccount: ['name', 'password'],
  RenameAccount: ['id', 'newName'], AddAccountAlias: ['id', 'alias'], RemoveAccountAlias: ['id', 'alias'], DeleteAccount: ['id'],
  CreateDistributionList: ['name', 'dynamic'], ModifyDistributionList: ['id'], RenameDistributionList: ['id', 'newName'], DeleteDistributionList: ['id'],
  AddDistributionListAlias: ['id', 'alias'], RemoveDistributionListAlias: ['id', 'alias'],
  CreateCalendarResource: ['name', 'password'], ModifyCalendarResource: ['id'], RenameCalendarResource: ['id', 'newName'], DeleteCalendarResource: ['id'],
};
/** Jediné vlastnosti konta, ktoré program mení. */
export const WRITE_ATTRS: ReadonlySet<string> = new Set(['displayName', 'zimbraCOSId', 'zimbraMailQuota', 'zimbraAccountStatus', 'zimbraPasswordMustChange',
  'zimbraPrefMailForwardingAddress', 'zimbraMailForwardingAddress', 'zimbraPrefMailLocalDeliveryDisabled', 'zimbraFeatureMailForwardingEnabled',
  'zimbraPrefOutOfOfficeReplyEnabled', 'zimbraPrefOutOfOfficeFromDate', 'zimbraPrefOutOfOfficeUntilDate', 'zimbraPrefOutOfOfficeReply',
  'zimbraImapEnabled', 'zimbraPop3Enabled',
  'givenName', 'sn', 'title', 'company', 'ou', 'telephoneNumber', 'mobile', 'physicalDeliveryOfficeName', 'street', 'l', 'postalCode', 'zimbraNotes',
  'zimbraPrefCalendarAutoAddInvites', 'zimbraPrefCalendarAllowForwardedInvite', 'zimbraPrefCalendarSendInviteDeniedAutoReply', 'zimbraPrefCalendarFirstDayOfWeek', 'zimbraPrefCalendarWorkingHours', 'zimbraPrefCalendarForwardInvitesTo',
  'zimbraFeatureCalendarEnabled', 'zimbraFeatureContactsEnabled', 'zimbraFeatureTasksEnabled', 'zimbraFeatureBriefcasesEnabled', 'zimbraFeatureSharingEnabled', 'zimbraFeatureFiltersEnabled', 'zimbraFeatureOutOfOfficeReplyEnabled', 'zimbraFeatureSignaturesEnabled', 'zimbraFeatureIdentitiesEnabled', 'zimbraFeatureReadReceiptsEnabled', 'zimbraFeatureGalEnabled', 'zimbraFeatureChangePasswordEnabled', 'zimbraFeatureImportFolderEnabled', 'zimbraFeatureExportFolderEnabled', 'zimbraFeatureOptionsEnabled', 'zimbraDumpsterEnabled']);
export const LIST_WRITE_ATTRS: readonly ListAttr[] = ['displayName', 'zimbraHideInGal', 'zimbraMailStatus'];
export const RESOURCE_WRITE_ATTRS: readonly ResourceAttr[] = ['displayName', 'zimbraCalResType', 'zimbraAccountStatus', 'zimbraCalResLocationDisplayName', 'zimbraCalResBuilding', 'zimbraCalResFloor', 'zimbraCalResRoom', 'zimbraCalResCapacity',
  'zimbraCalResContactName', 'zimbraCalResContactEmail', 'zimbraCalResContactPhone', 'zimbraCalResAutoAcceptDecline', 'zimbraCalResAutoDeclineIfBusy', 'zimbraCalResAutoDeclineRecurring', 'zimbraPrefCalendarForwardInvitesTo'];
/** Ktoré vlastnosti smie dané volanie niesť. Ostatné volania žiadne. */
const ATTRS_OF: Readonly<Record<string, ReadonlySet<string>>> = {
  ModifyAccount: new Set([...WRITE_ATTRS, 'zimbraAuthTokenValidityValue']), CreateAccount: WRITE_ATTRS,
  ModifyDistributionList: new Set(LIST_WRITE_ATTRS), CreateDistributionList: new Set([...LIST_WRITE_ATTRS, 'memberURL', 'zimbraIsACLGroup']),
  ModifyCalendarResource: new Set(RESOURCE_WRITE_ATTRS), CreateCalendarResource: new Set(RESOURCE_WRITE_ATTRS),
};
/** Vlastnosti s viacerými hodnotami; v programe sú spojené čiarkou. */
export const MULTI_ATTRS: ReadonlySet<string> = new Set(['zimbraMailForwardingAddress', 'zimbraPrefCalendarForwardInvitesTo']);

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function xml(s: string): string {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(s)) throw new AppFault('BAD_INPUT', tr('Text obsahuje nepovolené znaky.'));
  return s.replace(/[&<>"']/g, (c) => ESC[c]!);
}

export class SoapClient {
  /** Nastaví ju Service; bez nej sú zápisy vždy zakázané. */
  editsAllowed: () => boolean = () => false;
  private token = '';
  cert: CertInfo | null = null;
  constructor(readonly target: Target, private readonly pin: string | undefined, private readonly diag: Diagnostics) {}

  async login(name: string, password: string): Promise<void> {
    const r = await this.call('Auth', { name, password });
    const token = r.authToken?.[0]?._content ?? r.authToken?._content ?? r.authToken;
    if (typeof token !== 'string' || !token) throw new AppFault('NO_TOKEN', tr('Server nevrátil prihlásenie.'));
    this.token = token;
  }

  async call(name: string, body: Record<string, unknown> = {}): Promise<J> {
    if (!READ_ONLY_CALLS.has(name)) throw new AppFault('READ_ONLY', tr('Program je len na čítanie, táto operácia nie je povolená.'));
    return this.record(name, () => this.send(name, this.envelope(name, body)));
  }

  async write(name: string, fields: Record<string, string>, attrs: Record<string, string> = {}): Promise<J> {
    const allowed = Object.hasOwn(WRITE_CALLS, name) ? WRITE_CALLS[name]! : null;
    if (!allowed || Object.keys(fields).some((k) => !allowed.includes(k)) || Object.keys(attrs).some((k) => !Object.hasOwn(ATTRS_OF, name) || !ATTRS_OF[name]!.has(k))) {
      throw new AppFault('NOT_ALLOWED', tr('Táto zmena nie je v programe povolená.'));
    }
    this.needEdits();
    const body = `<${name}Request xmlns="urn:zimbraAdmin"${Object.entries(fields).map(([k, v]) => ` ${k}="${xml(v)}"`).join('')}>${Object.entries(attrs).flatMap(([k, v]) => (MULTI_ATTRS.has(k) ? v.split(',') : [v]).map((x) => `<a n="${k}">${xml(x)}</a>`)).join('')}</${name}Request>`;
    return this.sendXml(name, body);
  }

  private needEdits() { if (!this.editsAllowed()) throw new AppFault('EDITS_OFF', tr('Úpravy sú vypnuté. Zapnite ich a skúste to znova.')); }

  async members(op: 'Add' | 'Remove', listId: string, emails: string[]): Promise<void> {
    this.needEdits();
    if (!/^(Add|Remove)$/.test(op) || !emails.length || emails.length > 2000) throw new AppFault('NOT_ALLOWED', tr('Táto zmena nie je v programe povolená.'));
    const name = `${op}DistributionListMember`;
    await this.sendXml(name, `<${name}Request xmlns="urn:zimbraAdmin" id="${xml(listId)}">${emails.map((e) => `<dlm>${xml(e)}</dlm>`).join('')}</${name}Request>`);
  }
  /** Jediné práva, ktoré program prideľuje: písať do distribučného zoznamu a spravovať ho. */
  async sender(op: 'Grant' | 'Revoke', listId: string, g: { zid: string; gt: string }, right: 'sendToDistList' | 'ownDistList' = 'sendToDistList'): Promise<void> {
    this.needEdits();
    if (!/^(sendToDistList|ownDistList)$/.test(right) || (right === 'ownDistList' && !/^(usr|grp)$/.test(g.gt)) || !/^(Grant|Revoke)$/.test(op) || !/^(usr|grp|all|gst|dom|edom|pub)$/.test(g.gt)) throw new AppFault('NOT_ALLOWED', tr('Táto zmena nie je v programe povolená.'));
    const grantee = g.gt === 'all' || g.gt === 'pub' ? `<grantee type="${g.gt}"/>` : `<grantee type="${g.gt}" by="${/^(usr|grp|dom)$/.test(g.gt) ? 'id' : 'name'}">${xml(g.zid)}</grantee>`;
    await this.sendXml(`${op}Right`, `<${op}RightRequest xmlns="urn:zimbraAdmin"><target type="dl" by="id">${xml(listId)}</target>${grantee}<right>${right}</right></${op}RightRequest>`);
  }

  /** Oprava schránky: prepočet správ alebo nový index na vyhľadávanie. */
  async repair(accountId: string, op: 'counts' | 'start' | 'status' | 'cancel'): Promise<J> {
    if (op !== 'status') this.needEdits();
    const mbox = `<mbox id="${xml(accountId)}"/>`;
    if (op === 'counts') return this.sendXml('RecalculateMailboxCounts', `<RecalculateMailboxCountsRequest xmlns="urn:zimbraAdmin">${mbox}</RecalculateMailboxCountsRequest>`);
    if (!/^(start|status|cancel)$/.test(op)) throw new AppFault('NOT_ALLOWED', tr('Táto zmena nie je v programe povolená.'));
    return this.sendXml('ReIndex', `<ReIndexRequest xmlns="urn:zimbraAdmin" action="${op}">${mbox}</ReIndexRequest>`);
  }
  /** Zmazané správy (dumpster). Načítajú sa len odosielateľ, predmet a čas, nie obsah. */
  async trash(token: string, text: string, offset: number): Promise<J> {
    this.needEdits();
    const words = text.replace(/["\\]/g, ' ').trim();
    return this.sendXml('Search', `<SearchRequest xmlns="urn:zimbraMail" types="message" inDumpster="1" sortBy="dateDesc" limit="100" offset="${Math.max(0, Math.trunc(offset))}"><query>-in:/Junk${words ? ` &quot;${xml(words)}&quot;` : ''}</query></SearchRequest>`, token);
  }
  async recover(token: string, ids: string[]): Promise<void> {
    this.needEdits();
    if (!ids.length || ids.length > 500 || ids.some((i) => !/^\d{1,10}$/.test(i))) throw new AppFault('NOT_ALLOWED', tr('Táto zmena nie je v programe povolená.'));
    await this.sendXml('ItemAction', `<ItemActionRequest xmlns="urn:zimbraMail"><action op="recover" id="${ids.join(',')}" l="2"/></ItemActionRequest>`, token);
  }

  /** Domény, triedy a globálne nastavenia. Prejdú len vlastnosti opísané v settings.ts. */
  async settings(of: SettingsOf, id: string, attrs: Record<string, string[]>): Promise<void> {
    this.needEdits();
    const allowed = new Set(Object.hasOwn(SETTINGS, of) ? settingsOf(of).map((x) => x.attr) : []);
    if (!Object.keys(attrs).length || Object.keys(attrs).some((k) => !allowed.has(k))) throw new AppFault('NOT_ALLOWED', tr('Táto zmena nie je v programe povolená.'));
    const a = Object.entries(attrs).flatMap(([k, v]) => (v.length ? v : ['']).map((x) => `<a n="${k}">${xml(x)}</a>`)).join('');
    const name = { domain: 'ModifyDomain', cos: 'ModifyCos', config: 'ModifyConfig' }[of];
    await this.sendXml(name, `<${name}Request xmlns="urn:zimbraAdmin"${of === 'domain' ? ` id="${xml(id)}"` : ''}>${of === 'cos' ? `<id>${xml(id)}</id>` : ''}${a}</${name}Request>`);
  }
  /** Triedy služieb majú údaje v prvkoch, nie vo vlastnostiach. */
  async cos(op: { copy: string; name: string } | { rename: string; name: string } | { remove: string }): Promise<void> {
    this.needEdits();
    const [name, body] = 'copy' in op ? ['CopyCos', `<name>${xml(op.name)}</name><cos by="id">${xml(op.copy)}</cos>`] : 'rename' in op ? ['RenameCos', `<id>${xml(op.rename)}</id><newName>${xml(op.name)}</newName>`] : ['DeleteCos', `<id>${xml(op.remove)}</id>`];
    await this.sendXml(name, `<${name}Request xmlns="urn:zimbraAdmin">${body}</${name}Request>`);
  }
  async domain(op: { create: string; cosId: string } | { remove: string }): Promise<void> {
    this.needEdits();
    if ('create' in op) await this.sendXml('CreateDomain', `<CreateDomainRequest xmlns="urn:zimbraAdmin" name="${xml(op.create)}">${op.cosId ? `<a n="zimbraDomainDefaultCOSId">${xml(op.cosId)}</a>` : ''}</CreateDomainRequest>`);
    else await this.sendXml('DeleteDomain', `<DeleteDomainRequest xmlns="urn:zimbraAdmin" id="${xml(op.remove)}"></DeleteDomainRequest>`);
  }
  async zimlet(name: string, on: boolean): Promise<void> {
    this.needEdits();
    await this.sendXml('ModifyZimlet', `<ModifyZimletRequest xmlns="urn:zimbraAdmin"><zimlet name="${xml(name)}"><status value="${on ? 'enabled' : 'disabled'}"/></zimlet></ModifyZimletRequest>`);
  }

  /** Fronta: čísla správ idú na serveri do príkazu, preto sa prijmú len písmená a číslice. */
  async queueAction(server: string, queue: string, op: string, ids: string[]): Promise<void> {
    this.needEdits();
    if (!/^(hold|release|requeue|delete)$/.test(op) || !/^(deferred|incoming|active|hold|corrupt)$/.test(queue) || !ids.length || ids.length > 500 || ids.some((i) => !/^[A-Za-z0-9]{6,30}$/.test(i))) throw new AppFault('NOT_ALLOWED', tr('Táto zmena nie je v programe povolená.'));
    await this.sendXml('MailQueueAction', `<MailQueueActionRequest xmlns="urn:zimbraAdmin"><server name="${xml(server)}"><queue name="${queue}"><action op="${op}" by="id">${ids.join(',')}</action></queue></server></MailQueueActionRequest>`);
  }
  async queueFlush(server: string): Promise<void> {
    this.needEdits();
    await this.sendXml('MailQueueFlush', `<MailQueueFlushRequest xmlns="urn:zimbraAdmin"><server name="${xml(server)}"/></MailQueueFlushRequest>`);
  }

  /** Priečinky a ich zdieľanie čítané s prístupom do schránky. Obsah správ sa nečíta. */
  async folders(token: string): Promise<J> {
    this.needEdits();
    return this.sendXml('GetFolder', '<GetFolderRequest xmlns="urn:zimbraMail"/>', token);
  }
  async share(token: string, folderId: string, g: { zid: string; gt: string }, perm: string): Promise<void> {
    this.needEdits();
    if (!/^\d{1,10}$/.test(folderId) || !/^[rwidxapfc]{0,9}$/.test(perm) || !/^[a-z]{2,5}$/.test(g.gt)) throw new AppFault('NOT_ALLOWED', tr('Táto zmena nie je v programe povolená.'));
    const action = perm ? `<action id="${folderId}" op="grant"><grant perm="${perm}" gt="${g.gt}" zid="${xml(g.zid)}"/></action>` : `<action id="${folderId}" op="!grant" zid="${xml(g.zid)}"/>`;
    await this.sendXml('FolderAction', `<FolderActionRequest xmlns="urn:zimbraMail">${action}</FolderActionRequest>`, token);
  }

  /** Jednorazový prístup do schránky na hodinu. Server si zapíše, ktorý správca oň požiadal. */
  async delegate(accountId: string): Promise<string> {
    this.needEdits();
    const r = await this.sendXml('DelegateAuth', `<DelegateAuthRequest xmlns="urn:zimbraAdmin" duration="3600"><account by="id">${xml(accountId)}</account></DelegateAuthRequest>`);
    const token = r.authToken?.[0]?._content;
    if (typeof token !== 'string' || !token) throw new AppFault('NO_TOKEN', tr('Server prístup do schránky nevydal.'));
    return token;
  }

  /** Záloha celej schránky (.tgz) cez port správy. */
  async backup(email: string, file: string): Promise<number> {
    this.needEdits();
    const started = Date.now();
    try {
      const n = await download(this.target, this.pin, `/home/${encodeURIComponent(email)}/?fmt=tgz`, `ZM_ADMIN_AUTH_TOKEN=${this.token}`, file);
      this.diag.add({ call: tr('Záloha'), ok: true, ms: Date.now() - started });
      return n;
    } catch (e) {
      this.diag.add({ call: tr('Záloha'), ok: false, ms: Date.now() - started, code: e instanceof AppFault ? e.code : 'UNKNOWN' });
      throw e;
    }
  }

  private sendXml(name: string, body: string, token = this.token): Promise<J> {
    const envelope = `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Header><context xmlns="urn:zimbra"><authToken>${xml(token)}</authToken><format type="js"/><userAgent name="OrbitaAdmin"/></context></soap:Header><soap:Body>${body}</soap:Body></soap:Envelope>`;
    return this.record(name, () => this.send(name, envelope));
  }

  private async record(name: string, run: () => Promise<J>): Promise<J> {
    const started = Date.now();
    try {
      const data = await run();
      this.diag.add({ call: name, ok: true, ms: Date.now() - started, shape: name === 'Auth' || name === 'DelegateAuth' ? undefined : shapeSafe(data) });
      return data;
    } catch (e) {
      this.diag.add({ call: name, ok: false, ms: Date.now() - started, code: e instanceof AppFault ? e.code : 'UNKNOWN' });
      throw e;
    }
  }

  private envelope(name: string, body: Record<string, unknown>): string {
    return JSON.stringify({
      Header: { context: { _jsns: 'urn:zimbra', ...(this.token ? { authToken: { _content: this.token } } : {}), format: { type: 'js' }, userAgent: { name: 'OrbitaAdmin' } } },
      Body: { [`${name}Request`]: { _jsns: 'urn:zimbraAdmin', ...body } },
    });
  }

  private async send(name: string, envelope: string): Promise<J> {
    const r = await request(this.target, this.pin, `/service/admin/soap/${name}Request`, envelope, /^Delete(Account|CalendarResource)$/.test(name) ? LONG_TIMEOUT : undefined);
    this.cert = r.cert;
    let json: J;
    try { json = JSON.parse(r.body); } catch {
      throw r.status === 404
        ? new AppFault('NOT_ZIMBRA', tr('Na tejto adrese nie je správa Zimbry. Skontrolujte adresu a port.'))
        : new AppFault('BAD_REPLY', tr`Server vrátil odpoveď, ktorej program nerozumie (stav ${r.status}).`);
    }
    const fault = json?.Body?.Fault;
    if (fault) throw soapFault(String(fault.Detail?.Error?.Code ?? ''));
    const reply = json?.Body?.[`${name}Response`];
    if (!reply) throw new AppFault('BAD_REPLY', tr('Server vrátil neúplnú odpoveď.'));
    return reply;
  }
}

const shapeSafe = (d: J) => shapeOf(d).slice(0, 1500);
