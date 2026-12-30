// Falošná správa Zimbry na testovanie. VŠETKY údaje sú vymyslené, nič nepochádza zo skutočného servera.
import https from 'node:https';
import { generate } from 'selfsigned';

export const ADMIN = 'spravca@firma.sk';
export const PASSWORD = 'skusobne-heslo';
const GB = 1024 ** 3;
const SERVER = 'mail.firma.sk';
const COS = () => { const base = { zimbraMailQuota: String(10 * GB), zimbraMailTrashLifetime: '30d', zimbraMailSpamLifetime: '30d', zimbraMailMessageLifetime: '0', zimbraPasswordMinLength: '6', zimbraPasswordLockoutEnabled: 'FALSE', zimbraPasswordLockoutMaxFailures: '10', zimbraPasswordLockoutDuration: '1h', zimbraPasswordLockoutFailureLifetime: '1h', zimbraAuthTokenLifetime: '2d', zimbraImapEnabled: 'TRUE', zimbraPop3Enabled: 'FALSE', zimbraFeatureCalendarEnabled: 'TRUE' }; return [{ id: 'cos-1', name: 'default', attrs: { ...base } }, { id: 'cos-2', name: 'Vedenie', attrs: { ...base, zimbraMailQuota: String(50 * GB) } }, { id: 'cos-3', name: 'Štandard', attrs: { ...base } }, { id: 'cos-4', name: 'Stará', attrs: { ...base } }]; };
const stamp = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().replace(/[-:T]/g, '').replace(/\.\d+Z/, 'Z');

const PEOPLE = [
  ['jana.vzorova', 'Jana Vzorová', 'active', 'cos-2', 48.5, 50, 1], ['adam.priklad', 'Adam Príklad', 'active', 'cos-3', 3.1, 10, 0.2],
  ['eva.ukazkova', 'Eva Ukážková', 'active', 'cos-3', 7.4, 10, 0.1], ['jan.skusobny', 'Ján Skúšobný', 'lockout', 'cos-3', 1.2, 10, 2],
  ['nina.testovacia', 'Nina Testovacia', 'locked', 'cos-3', 5, 10, 40], ['peter.vzor', 'Peter Vzor', 'active', 'cos-3', 2.8, 10, 0.4],
  ['sklad', 'Sklad', 'active', 'cos-3', 9.8, 10, 0.3], ['uctovnictvo', 'Účtovníctvo', 'active', 'cos-3', 9.9, 10, 0.1],
  ['zuzana.docasna', 'Zuzana Dočasná', 'closed', 'cos-3', 0.6, 10, 200], ['brigada', 'Letná brigáda', 'active', 'cos-3', 0.4, 10, 210],
  ['spravca', 'Správca', 'active', '', 0.1, 0, 0], ['nedotknute', '', 'active', 'cos-3', 0, 10, null],
];

export function makeAccounts(extra = 0) {
  const rows = PEOPLE.map(([u, n, st, cos, used, limit, last], i) => ({ id: `ucet-${i + 1}`, name: `${u}@firma.sk`, display: n, status: st, cos, used: used * GB, limit: limit * GB, last, mail: i === 0 ? { zimbraPrefMailForwardingAddress: 'jana.vzorova@pobocka.firma.sk, eva.ukazkova@firma.sk', zimbraMailForwardingAddress: ['archiv@firma.sk'], zimbraPrefMailLocalDeliveryDisabled: 'FALSE' } : u === 'peter.vzor' ? { zimbraPrefMailForwardingAddress: 'peter@sukromna.example', zimbraPrefMailLocalDeliveryDisabled: 'TRUE' } : u === 'sklad' ? { zimbraMailSieveScript: 'require ["fileinto", "copy"];\n\n# Objednávky von\nif anyof (header :contains ["subject"] "objednávka") {\n    redirect :copy "objednavky@dodavatel.example";\n    stop;\n}\n\n# Vypnuté\ndisabled_if anyof (header :contains ["subject"] "x") {\n    redirect "stare@inde.example";\n}\n' } : u === 'brigada' ? { zimbraPrefMailForwardingAddress: 'zuzana.docasna@firma.sk' } : {}, aliases: i === 0 ? ['j.vzorova@firma.sk', 'riaditelka@firma.sk'] : [], ownQuota: i === 0 }));
  rows.push({ id: 'ucet-s1', name: 'spam.vzor@firma.sk', display: '', status: 'active', cos: 'cos-1', used: 0, limit: 0, last: null, system: true });
  for (let i = 0; i < extra; i++) rows.push({ id: `ucet-x${i}`, name: `osoba${String(i).padStart(4, '0')}@pobocka.firma.sk`, display: `Osoba ${i}`, status: 'active', cos: 'cos-3', used: (i % 80) * 0.1 * GB, limit: 10 * GB, last: i % 30 });
  return rows;
}
const attr = (n, v) => (v === undefined || v === null || v === '' ? [] : [{ n, _content: String(v) }]);
const accountJson = (a, full, own = false) => ({ id: a.id, name: a.name, a: [
  ...attr('displayName', a.display), ...attr('zimbraAccountStatus', a.status), ...attr('zimbraCOSId', a.cos),
  ...attr('zimbraLastLogonTimestamp', a.last === null ? '' : stamp(a.last)), ...attr('zimbraCreateTimestamp', stamp(900)),
  ...(a.name === ADMIN ? attr('zimbraIsAdminAccount', 'TRUE') : []), ...(a.system ? attr('zimbraIsSystemAccount', 'TRUE') : []), ...(own && !a.ownQuota ? [] : attr('zimbraMailQuota', a.limit)), ...attr('zimbraPasswordMustChange', a.must),
  ...(full ? [...(a.aliases ?? []).flatMap((x) => attr('zimbraMailAlias', x)), ...(own ? [] : [...(a.mail?.zimbraImapEnabled ? [] : attr('zimbraImapEnabled', 'TRUE')), ...(a.mail?.zimbraPop3Enabled ? [] : attr('zimbraPop3Enabled', 'FALSE'))])] : []),
  ...Object.entries(a.mail ?? {}).flatMap(([k, v]) => [v].flat().flatMap((x) => attr(k, x))),
] });
const QUEUE = [
  ['QA22ADC301', 'sklad@firma.sk', 'objednavky@dodavatel.example', 190, 'connect to dodavatel.example: Connection timed out'],
  ['QA22ADC302', 'jana.vzorova@firma.sk', 'info@klient.example', 85, 'host klient.example said: 450 4.2.0 Greylisted'],
  ['QA22ADC303', 'eva.ukazkova@firma.sk', 'office@partner.example', 40, 'host partner.example said: 452 4.2.2 Mailbox full'],
];

const UNX = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const unx = (s) => s.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => UNX[e]);
/** Zápisy chodia v XML; stačí jednoduchý rozbor tvaru, ktorý posiela program. */
function parseXml(raw) {
  const queue = /<(MailQueueAction|MailQueueFlush|GetFolder|FolderAction|ModifyZimlet|ReIndex|RecalculateMailboxCounts|Search|ItemAction)Request/.exec(raw)?.[1];
  if (queue) {
    const at = (k) => { const m = new RegExp(` ${k}="([^"]*)"`).exec(raw.slice(raw.indexOf('<soap:Body>'))); return m ? unx(m[1]) : undefined; };
    return { token: unx(/<authToken>([^<]*)</.exec(raw)[1]), body: { Body: { [`${queue}Request`]: { op: at('op'), id: at('id'), zid: at('zid'), gt: at('gt'), perm: at('perm'), name: at('name'), value: at('value'), action: at('action'), offset: at('offset'), dumpster: at('inDumpster'), l: at('l'), query: unx(/<query>([^<]*)</.exec(raw)?.[1] ?? ''), queue: /<queue name="(\w+)"/.exec(raw)?.[1], ids: />([\w,]+)<\/action>/.exec(raw)?.[1] } } } };
  }
  const [, name, head, inner] = /<soap:Body><(\w+)Request xmlns="urn:zimbraAdmin"([^>]*)>([\s\S]*)<\/\1Request><\/soap:Body>/.exec(raw);
  const fields = Object.fromEntries([...head.matchAll(/ (\w+)="([^"]*)"/g)].map((m) => [m[1], unx(m[2])]));
  const attrs = {};
  for (const m of inner.matchAll(/<a n="(\w+)">([^<]*)<\/a>/g)) { const v = unx(m[2]); attrs[m[1]] = m[1] in attrs ? [attrs[m[1]], v].flat() : v; }
  const account = /<account by="id">([^<]*)</.exec(inner)?.[1];
  if (/^(Grant|Revoke)Right$/.test(name)) Object.assign(fields, { list: unx(/<target type="dl" by="id">([^<]*)</.exec(inner)[1]), gt: /<grantee type="(\w+)"/.exec(inner)[1], who: unx(/<grantee type="\w+" by="\w+">([^<]*)</.exec(inner)?.[1] ?? ''), right: /<right>(\w+)</.exec(inner)[1] });
  if (/DistributionListMember$/.test(name)) fields.dlm = [...inner.matchAll(/<dlm>([^<]*)<\/dlm>/g)].map((m) => unx(m[1]));
  if (/Cos$/.test(name)) fields.el = Object.fromEntries([...inner.matchAll(/<(id|name|newName|cos)(?: by="id")?>([^<]*)</g)].map((m) => [m[1], unx(m[2])]));
  return { token: unx(/<authToken>([^<]*)</.exec(raw)[1]), body: { Body: { [`${name}Request`]: { ...fields, attrs, account } } } };
}

const LISTS = () => [
  { id: 'z1', name: 'vedenie@firma.sk', attrs: { displayName: 'Vedenie firmy' }, aliases: ['management@firma.sk'], members: ['jana.vzorova@firma.sk', 'j.vzorova@firma.sk', 'eva.ukazkova@firma.sk'], owners: ['jana.vzorova@firma.sk'], grants: [{ gt: 'grp', zid: 'z1' }] },
  { id: 'z2', name: 'vsetci@firma.sk', attrs: { displayName: 'Všetci zamestnanci' }, aliases: [], members: ['vedenie@firma.sk', 'adam.priklad@firma.sk', 'peter.vzor@firma.sk', 'byvaly.kolega@firma.sk', 'externista@inde.example'], owners: [], grants: [] },
  { id: 'z3', name: 'noviny@firma.sk', attrs: { displayName: 'Firemné noviny', zimbraHideInGal: 'TRUE', zimbraMailStatus: 'disabled' }, aliases: [], members: [], owners: [], grants: [] },
  { id: 'z4', name: 'pobocka@pobocka.firma.sk', attrs: { displayName: 'Pobočka', memberURL: 'ldap:///??sub?(objectClass=zimbraAccount)' }, dynamic: true, aliases: [], members: ['osoba0001@pobocka.firma.sk'], owners: [], grants: [] },
];
const RESOURCES = () => [
  { id: 'm1', name: 'zasadacka.velka@firma.sk', attrs: { displayName: 'Veľká zasadačka', zimbraCalResType: 'Location', zimbraAccountStatus: 'active', zimbraCalResLocationDisplayName: 'Hlavná budova, 2. poschodie', zimbraCalResCapacity: '20', zimbraCalResAutoAcceptDecline: 'TRUE', zimbraCalResAutoDeclineIfBusy: 'TRUE' } },
  { id: 'm2', name: 'auto.1@firma.sk', attrs: { displayName: 'Služobné auto 1', zimbraCalResType: 'Equipment', zimbraAccountStatus: 'active', zimbraCalResAutoAcceptDecline: 'FALSE', zimbraPrefCalendarForwardInvitesTo: 'sklad@firma.sk', zimbraCalResContactName: 'Sklad' } },
];
const attrList = (o) => Object.entries(o).flatMap(([k, v]) => [v].flat().flatMap((x) => attr(k, x)));
class Fault extends Error { constructor(code) { super(code); this.code = code; } }

/** options: extra (počet ďalších kont), broken (volania, ktoré majú zlyhať), version */
export async function startMock({ port = 0, extra = 0, broken = [], version = '8.8.12' } = {}) {
  const pems = await generate([{ name: 'commonName', value: SERVER }], { keySize: 2048, algorithm: 'sha256' });
  const accounts = makeAccounts(extra);
  const state = { cos: COS(), domains: [['firma.sk', 'local'], ['pobocka.firma.sk', 'local'], ['prazdna.firma.sk', 'local'], ['firma.example', 'alias']].map(([name, t]) => ({ id: `d-${name}`, name, attrs: { zimbraDomainType: t, zimbraDomainStatus: 'active', ...(name === 'pobocka.firma.sk' ? { zimbraDomainDefaultCOSId: 'cos-3' } : {}) } })), config: { zimbraMtaMaxMessageSize: '10240000', zimbraFileUploadMaxSize: '10485760', zimbraMtaBlockedExtension: ['exe', 'bat', 'vbs'], zimbraSpamTagPercent: '33', zimbraSpamKillPercent: '75', zimbraMtaRestriction: ['reject_invalid_helo_hostname', 'reject_rbl_client zen.spamhaus.org'], zimbraMilterServerEnabled: 'FALSE' }, zimlets: [{ name: 'com_zimbra_email', status: 'enabled', extension: 'false' }, { name: 'com_zimbra_url', status: 'disabled', extension: 'false' }, { name: 'com_zimbra_cert_manager', status: 'enabled', extension: 'true' }], index: 0, trash: [{ id: '501', su: 'Zmluva 2026', from: 'partner@inde.example' }, { id: '502', su: 'Pozvánka na poradu', from: 'peter.vzor@firma.sk' }], made: 0, lists: LISTS(), resources: RESOURCES(), milter: 'TRUE', refuse: new Set(), accounts, calls: [], raw: [], rawBytes: 0, ignoreWrites: false, flushed: false, queues: { deferred: [...QUEUE], incoming: [], active: [], hold: [], corrupt: [] }, folders: [{ id: '2', name: 'Inbox', view: 'message' }, { id: '10', name: 'Calendar', view: 'appointment', acl: { grant: [{ zid: 'ucet-3', gt: 'usr', perm: 'rwidx', d: 'eva.ukazkova@firma.sk' }, { zid: '99999999-9999-9999-9999-999999999999', gt: 'pub', perm: 'r' }] } }, { id: '11', name: 'Contacts', view: 'contact' }], webmail: '', webmailCookie: '', delegated: '', cutBackup: false, dropAfter: '', expired: false, broken: new Set(broken) };
  const find = (id) => { const a = accounts.find((x) => x.id === id); if (!a) throw new Fault('account.NO_SUCH_ACCOUNT'); return a; };
  const free = (mail) => { if (state.refuse.has(mail)) throw new Fault('account.TOO_MANY_ACCOUNTS'); if ([...accounts, ...state.lists, ...state.resources].some((a) => a.name === mail || a.aliases?.includes(mail))) throw new Fault('account.ACCOUNT_EXISTS'); };
  const setAttrs = (a, x) => {
    if ('displayName' in x) a.display = x.displayName;
    if ('zimbraCOSId' in x) a.cos = x.zimbraCOSId;
    if ('zimbraAccountStatus' in x) a.status = x.zimbraAccountStatus;
    if ('zimbraPasswordMustChange' in x) a.must = x.zimbraPasswordMustChange;
    for (const [k, v] of Object.entries(x)) if (!/^(displayName|zimbraCOSId|zimbraAccountStatus|zimbraPasswordMustChange|zimbraMailQuota)$/.test(k)) { a.mail ??= {}; if (v === '') delete a.mail[k]; else a.mail[k] = v; }
    if ('zimbraMailQuota' in x) { a.ownQuota = x.zimbraMailQuota !== ''; a.limit = x.zimbraMailQuota === '' ? 10 * GB : Number(x.zimbraMailQuota); }
  };
  const dl = (id) => { const l = state.lists.find((x) => x.id === id); if (!l) throw new Fault('account.NO_SUCH_DISTRIBUTION_LIST'); return l; };
  const res = (id) => { const r = state.resources.find((x) => x.id === id); if (!r) throw new Fault('account.NO_SUCH_CALENDAR_RESOURCE'); return r; };
  const dlJson = (l, full) => ({ id: l.id, name: l.name, dynamic: l.dynamic === true, a: [...attrList(l.attrs), ...(full ? l.aliases.flatMap((x) => attr('zimbraMailAlias', x)) : [])], ...(l.owners.length ? { owners: [{ owner: l.owners.map((name) => ({ type: 'usr', id: accounts.find((a) => a.name === name)?.id ?? 'x', name })) }] } : {}), ...(full ? { dlm: l.members.map((_content) => ({ _content })) } : {}) });
  const resJson = (r) => ({ id: r.id, name: r.name, a: attrList(r.attrs) });
  const merge = (o, x) => { if (!state.ignoreWrites) for (const [k, v] of Object.entries(x)) if (v === '') delete o[k]; else o[k] = v; };
  const nameOf = (g) => (g.gt === 'grp' ? state.lists.find((l) => l.id === g.zid)?.name : g.gt === 'usr' ? accounts.find((a) => a.id === g.zid)?.name : g.gt === 'gst' ? g.zid : '') ?? '';
  const handle = {
    CreateDistributionList: (b) => { free(b.name); state.lists.push({ id: `z-n${state.lists.length}`, name: b.name, attrs: { ...b.attrs }, dynamic: b.dynamic === '1', aliases: [], members: [], owners: [], grants: [] }); return {}; },
    ModifyDistributionList: (b) => { merge(dl(b.id).attrs, b.attrs); return {}; },
    RenameDistributionList: (b) => { free(b.newName); dl(b.id).name = b.newName; return {}; },
    DeleteDistributionList: (b) => { state.lists.splice(state.lists.indexOf(dl(b.id)), 1); return {}; },
    AddDistributionListAlias: (b) => { free(b.alias); dl(b.id).aliases.push(b.alias); return {}; },
    RemoveDistributionListAlias: (b) => { const l = dl(b.id); l.aliases = l.aliases.filter((x) => x !== b.alias); return {}; },
    AddDistributionListMember: (b) => { const l = dl(b.id); l.members = [...new Set([...l.members, ...b.dlm])]; return {}; },
    RemoveDistributionListMember: (b) => {
      const l = dl(b.id); if (b.dlm.some((m) => !l.members.includes(m))) throw new Fault('account.NO_SUCH_MEMBER');
      const all = new Set(b.dlm.flatMap((m) => { const a = accounts.find((x) => x.name === m || x.aliases?.includes(m)); return a ? [a.name, ...a.aliases] : [m]; }));
      l.members = l.members.filter((m) => !all.has(m)); return {};
    },
    GetGrants: (b) => ({ grant: dl(b.target._content).grants.map((g) => ({ target: [{ type: 'dl', id: b.target._content, name: '' }], grantee: [{ type: g.gt, id: g.zid, name: nameOf(g) }], right: [{ deny: false, canDelegate: false, _content: 'sendToDistList' }] })) }),
    GrantRight: (b) => { if (b.right === 'ownDistList') { dl(b.list).owners.push(find(b.who).name); return {}; } if (b.right !== 'sendToDistList') throw new Fault('service.PERM_DENIED'); dl(b.list).grants.push({ gt: b.gt, zid: b.gt === 'all' ? '00000000-0000-0000-0000-000000000000' : b.who }); return {}; },
    RevokeRight: (b) => { const l = dl(b.list); if (b.right === 'ownDistList') { l.owners = l.owners.filter((o) => o !== find(b.who).name); return {}; } l.grants = l.grants.filter((g) => !(g.gt === b.gt && (b.gt === 'all' || g.zid === b.who))); return {}; },
    GetCalendarResource: (b) => { const r = state.resources.find((x) => (b.calresource.by === 'name' ? x.name : x.id) === b.calresource._content); if (!r) throw new Fault('account.NO_SUCH_CALENDAR_RESOURCE'); return { calresource: [resJson(r)] }; },
    CreateCalendarResource: (b) => { free(b.name); if (!b.attrs.displayName || !b.attrs.zimbraCalResType) throw new Fault('service.INVALID_REQUEST'); state.resources.push({ id: `m-n${state.resources.length}`, name: b.name, attrs: { zimbraAccountStatus: 'active', ...b.attrs } }); return {}; },
    ModifyCalendarResource: (b) => { merge(res(b.id).attrs, b.attrs); return {}; },
    RenameCalendarResource: (b) => { free(b.newName); res(b.id).name = b.newName; return {}; },
    RecalculateMailboxCounts: (b) => { find(b.id); return { mbox: [{ id: b.id, used: 1 }] }; },
    ReIndex: (b) => {
      find(b.id);
      if (b.action === 'start') { state.index = 3; return { status: 'started' }; }
      if (b.action === 'cancel') { state.index = 0; return { status: 'cancelled' }; }
      if (!state.index) return { status: 'idle' };
      state.index--; return { status: 'running', progress: [{ numSucceeded: 300 - state.index * 100, numFailed: 0, numRemaining: state.index * 100 }] };
    },
    Search: (b) => {
      if (b.dumpster !== '1' || !b.query.startsWith('-in:/Junk')) throw new Fault('service.INVALID_REQUEST');
      const word = /"([^"]*)"/.exec(b.query)?.[1]?.toLowerCase() ?? '';
      return { more: false, m: state.trash.filter((m) => `${m.su} ${m.from}`.toLowerCase().includes(word)).map((m) => ({ id: m.id, s: 20480, d: Date.now() - 86_400_000, l: '3', su: m.su, e: [{ a: 'eva.ukazkova@firma.sk', t: 't' }, { a: m.from, t: 'f' }] })) };
    },
    ItemAction: (b) => { if (b.op !== 'recover' || b.l !== '2') throw new Fault('service.INVALID_REQUEST'); const ids = b.id.split(','); state.trash = state.trash.filter((m) => !ids.includes(m.id)); return { action: { id: b.id, op: b.op } }; },
    DeleteCalendarResource: (b) => { state.resources.splice(state.resources.indexOf(res(b.id)), 1); return {}; },
    ModifyAccount: (b) => { const a = find(b.id); if (!state.ignoreWrites) setAttrs(a, b.attrs); return { account: [accountJson(a, true)] }; },
    SetPassword: (b) => { const a = find(b.id); if (b.newPassword === 'odmietnute-heslo') throw new Fault('account.INVALID_PASSWORD'); a.password = b.newPassword; return {}; },
    CreateAccount: (b) => { free(b.name); const a = { id: `ucet-n${++state.made}`, name: b.name, display: '', status: 'active', cos: '', used: 0, limit: 10 * GB, last: null, aliases: [], password: b.password }; setAttrs(a, b.attrs); accounts.push(a); return { account: [accountJson(a, true)] }; },
    RenameAccount: (b) => { free(b.newName); const a = find(b.id); a.name = b.newName; return { account: [accountJson(a, true)] }; },
    AddAccountAlias: (b) => { free(b.alias); (find(b.id).aliases ??= []).push(b.alias); return {}; },
    RemoveAccountAlias: (b) => { const a = find(b.id); a.aliases = a.aliases.filter((x) => x !== b.alias); return {}; },
    DeleteAccount: (b) => { const a = find(b.id); a.status = 'maintenance'; accounts.splice(accounts.indexOf(a), 1); return {}; },
    MailQueueAction: (b) => {
      const ids = b.ids.split(','); const from = state.queues[b.queue];
      const hit = from.filter((q) => ids.includes(q[0])); state.queues[b.queue] = from.filter((q) => !ids.includes(q[0]));
      if (b.op === 'hold') state.queues.hold.push(...hit); if (b.op === 'release') state.queues.deferred.push(...hit); if (b.op === 'requeue') state.queues[b.queue].push(...hit);
      return {};
    },
    MailQueueFlush: () => { state.flushed = true; return {}; },
    GetFolder: () => ({ folder: [{ id: '1', name: 'USER_ROOT', absFolderPath: '/', folder: state.folders, link: [{ id: '900', name: 'Porady', view: 'appointment', owner: 'peter.vzor@firma.sk', perm: 'r' }] }] }),
    FolderAction: (b) => {
      const f = state.folders.find((x) => x.id === b.id); if (!f) throw new Fault('mail.NO_SUCH_FOLDER');
      const g = ((f.acl ??= { grant: [] }).grant ??= []); const i = g.findIndex((x) => x.zid === b.zid); if (i >= 0) g.splice(i, 1);
      if (b.op === 'grant') g.push({ zid: b.zid, gt: b.gt, perm: b.perm, ...(b.gt === 'all' ? {} : { d: accounts.find((a) => a.id === b.zid)?.name ?? (b.zid === 'z1' ? 'vedenie@firma.sk' : '') }) });
      return { action: { id: b.id, op: b.op } };
    },
    GetDistributionList: (b) => { const l = state.lists.find((x) => (b.dl.by === 'name' ? x.name === b.dl._content || x.aliases.includes(b.dl._content) : x.id === b.dl._content)); if (!l) throw new Fault('account.NO_SUCH_DISTRIBUTION_LIST'); return { dl: [dlJson(l, true)], more: false, total: l.members.length }; },
    DelegateAuth: (b) => { find(b.account); state.delegated = b.account; return { authToken: [{ _content: 'jednorazovy-token' }], lifetime: [{ _content: '3600000' }] }; },
    GetAccountInfo: (b) => { const a = find(b.account._content); return { name: a.name, publicMailURL: [{ _content: state.webmail || `https://127.0.0.1:${server.address().port}` }] }; },
    GetAllDomains: () => ({ domain: state.domains.map((d) => ({ id: d.id, name: d.name, a: attrList(d.attrs) })) }),
    GetAllConfig: () => ({ a: attrList(state.config) }),
    ModifyConfig: (b) => { merge(state.config, b.attrs); return {}; },
    ModifyDomain: (b) => { merge(state.domains.find((d) => d.id === b.id).attrs, b.attrs); return {}; },
    CreateDomain: (b) => { if (state.domains.some((d) => d.name === b.name)) throw new Fault('account.DOMAIN_EXISTS'); state.domains.push({ id: `d-${b.name}`, name: b.name, attrs: { zimbraDomainType: 'local', zimbraDomainStatus: 'active', ...b.attrs } }); return {}; },
    DeleteDomain: (b) => { state.domains = state.domains.filter((d) => d.id !== b.id); return {}; },
    ModifyCos: (b) => { merge(state.cos.find((c) => c.id === b.el.id).attrs, b.attrs); return {}; },
    CopyCos: (b) => { const c = state.cos.find((x) => x.id === b.el.cos); state.cos.push({ id: `cos-n${state.cos.length}`, name: b.el.name, attrs: { ...c.attrs } }); return {}; },
    RenameCos: (b) => { state.cos.find((c) => c.id === b.el.id).name = b.el.newName; return {}; },
    DeleteCos: (b) => { state.cos = state.cos.filter((c) => c.id !== b.el.id); return {}; },
    GetZimletStatus: () => ({ zimlets: [{ zimlet: state.zimlets }], cos: [] }),
    ModifyZimlet: (b) => { state.zimlets.find((z) => z.name === b.name).status = b.value; return {}; },
    GetCert: (b) => { if (b.server !== 'server-1' || b.type !== 'all') throw new Fault('service.INVALID_REQUEST'); return { cert: ['mta', 'mailboxd', 'proxy'].map((type) => ({ type, server: SERVER, subject: [{ _content: '/C=SK/O=ABC/CN=mail.firma.sk' }], issuer: [{ _content: '/C=SK/O=ABC/CN=ABC CA' }], notAfter: [{ _content: 'Mar 15 10:00:00 2028 GMT' }], SubjectAltName: [{ _content: 'mail.firma.sk' }] })) }; },
    Auth: (b) => { if (b.name !== ADMIN || b.password !== PASSWORD) throw new Fault('account.AUTH_FAILED'); state.expired = false; return { authToken: [{ _content: 'vymysleny-token' }], lifetime: 43_200_000 }; },
    GetVersionInfo: () => ({ info: [{ version: `${version}_GA_0000.UBUNTU18.64`, release: '20000101000000', buildDate: '20000101-0000', host: 'zostavenie.firma.sk' }] }),
    GetAllCos: () => ({ cos: state.cos.map((c) => ({ id: c.id, name: c.name, a: attrList(c.attrs) })) }),
    GetAllServers: () => ({ server: [{ id: 'server-1', name: SERVER, a: [...attr('zimbraServiceEnabled', 'mailbox'), ...attr('zimbraServiceEnabled', 'mta'), ...attr('zimbraMilterServerEnabled', state.milter)] }] }),
    GetQuotaUsage: () => ({ account: accounts.map((a) => ({ id: a.id, name: a.name, used: a.used, limit: a.limit })), more: false, searchTotal: accounts.length }),
    SearchDirectory: (b) => {
      const types = b.types.split(',');
      if (b.types !== 'accounts') {
        const all = [...(types.includes('accounts') ? accounts.map((a) => ['account', accountJson(a, false)]) : []), ...(types.includes('aliases') ? [...accounts, ...state.lists].flatMap((a) => (a.aliases ?? []).map((name) => ['alias', { id: `al-${name}`, name, targetName: a.name }])) : []), ...(types.includes('distributionlists') ? state.lists.map((l) => ['dl', dlJson(l, false)]) : []), ...(types.includes('resources') ? state.resources.map((r) => ['calresource', resJson(r)]) : [])];
        const out = { more: b.offset + b.limit < all.length, searchTotal: all.length };
        for (const [k, v] of all.slice(b.offset, b.offset + b.limit)) (out[k] ??= []).push(v);
        return out;
      }
      const all = b.query.includes('ForwardingAddress') ? accounts.filter((a) => a.mail?.zimbraMailSieveScript || a.mail?.zimbraPrefMailForwardingAddress || a.mail?.zimbraMailForwardingAddress) : accounts; const s = all.slice(b.offset, b.offset + b.limit); return { account: s.map((a) => accountJson(a, false)), more: b.offset + b.limit < all.length, searchTotal: all.length }; },
    GetAccount: (b) => { const a = accounts.find((x) => (b.account.by === 'name' ? x.name : x.id) === b.account._content); if (!a) throw new Fault('account.NO_SUCH_ACCOUNT'); return { account: [accountJson(a, true, b.applyCos === 0)] }; },
    GetAccountMembership: (b) => (b.account._content === 'ucet-1' ? { dl: [{ id: 'z1', name: 'vedenie@firma.sk' }, { id: 'z2', name: 'vsetci@firma.sk', via: 'vedenie@firma.sk' }] } : {}),
    GetServiceStatus: () => ({ status: ['mailbox', 'mta', 'ldap', 'proxy', 'antispam', 'antivirus', 'opendkim', 'logger', 'stats'].map((s) => ({ server: SERVER, service: s, t: 0, _content: s === 'antivirus' ? '0' : '1' })) }),
    GetMailQueueInfo: () => ({ server: [{ name: SERVER, queue: Object.entries(state.queues).map(([name, q]) => ({ name, n: String(q.length) })) }] }),
    GetMailQueue: (b) => { const items = state.queues[b.server.queue.name]; return { server: [{ name: SERVER, queue: [{ name: b.server.queue.name, scan: 0, more: false, total: items.length, qi: items.map(([id, from, to, min, reason]) => ({ id, from, to, reason, size: '20480', time: String(Date.now() - min * 60_000) })) }] }] }; },
    GetLoggerStats: (b) => (/^(cpu|vm)\.csv$/.test(b.stats.name) ? { hostname: [{ hn: SERVER, stats: [{ name: b.stats.name, values: Array.from({ length: 48 }, (_, i) => ({ t: String(Math.floor(Date.now() / 1000) - (48 - i) * 1800), stat: b.stats.name === 'cpu.csv' ? [{ name: 'cpu:idle', value: String(75 - 30 * Math.sin(i / 8)) }] : [{ name: 'MemTotal', value: '16000000' }, { name: 'MemFree', value: '2000000' }, { name: 'Buffers', value: '1000000' }, { name: 'Cached', value: '3000000' }] })) }] }] } : b.stats.name === 'zmmtastats' ? { hostname: [{ hn: SERVER, stats: [{ name: 'zmmtastats', values: Array.from({ length: 48 }, (_, i) => ({ t: String(Math.floor(Date.now() / 1000) - (48 - i) * 1800), stat: [{ name: 'mta_count', value: '0.02' }, { name: 'filter_count', value: '0.01' }, { name: 'filter_spam', value: '0.001' }, { name: 'filter_virus', value: '0' }] })) }] }] } :{ hostname: [{ hn: SERVER, stats: [{ name: 'df.csv', values: [{ t: '0', stat: [['/', 34, 17e6, 50e6], ['/opt', 71, 1.42e9, 2e9], ['/snap/core/1', 100, 1e5, 1e5]].flatMap(([p, pct, use, all]) => [{ name: `${p}::disk_use`, value: String(use) }, { name: `${p}::disk_space`, value: String(all) }, { name: `${p}::disk_pct_used`, value: `${pct}.0000000000` }]) }, { t: '30', stat: [{ name: '/opt::disk_pct_used' }] }] }] }] }),
  };
  const server = https.createServer({ key: pems.private, cert: pems.cert }, (req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      state.rawBytes += raw.length;
      const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'text/javascript; charset=utf-8' }); res.end(JSON.stringify(body)); };
      const name = /^\/service\/admin\/soap\/(\w+)Request$/.exec(req.url ?? '')?.[1];
      const url = new URL(req.url ?? '/', 'https://x');
      if (/^\/home\/.+\/$/.test(url.pathname) && url.searchParams.get('fmt') === 'tgz') {
        const a = accounts.find((x) => x.name === decodeURIComponent(url.pathname.split('/')[2]));
        if (req.headers.cookie !== 'ZM_ADMIN_AUTH_TOKEN=vymysleny-token' || !a) { res.writeHead(401); res.end(); return; }
        if (!a.used) { res.writeHead(204); res.end(); return; }
        if (state.cutBackup) { res.writeHead(200, { 'Content-Length': '1000' }); res.write('polovica'); setTimeout(() => req.socket.destroy(), 50); return; }
        res.writeHead(200, { 'Content-Type': 'application/x-compressed-tar' }); res.end('vymyslena-zaloha'); return;
      }
      if (url.pathname === '/service/preauth') {
        const ok = url.searchParams.get('authtoken') === 'jednorazovy-token' && url.searchParams.get('adminPreAuth') === '1';
        res.writeHead(ok ? 302 : 400, ok ? { Location: '/', 'Set-Cookie': 'ZM_AUTH_TOKEN=relacia; Path=/; Secure; HttpOnly' } : {}); res.end(); return;
      }
      if (url.pathname === '/') { state.webmailCookie = req.headers.cookie ?? ''; res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<title>Webmail</title><h1>Vymyslený webmail</h1><a id="von" href="https://inde.example/">von</a>'); return; }
      if (!name) { res.writeHead(404); res.end('<html>404</html>'); return; }
      state.calls.push(name);
      state.raw.push(raw);
      try {
        const x = raw.startsWith('<') ? parseXml(raw) : null;
        const env = x ? x.body : JSON.parse(raw);
        const token = x ? x.token : env.Header?.context?.authToken?._content;
        if (name !== 'Auth' && token !== (/^(GetFolder|FolderAction|Search|ItemAction)$/.test(name) ? 'jednorazovy-token' : 'vymysleny-token')) throw new Fault('service.AUTH_REQUIRED');
        if (name !== 'Auth' && state.expired) throw new Fault('service.AUTH_EXPIRED');
        if (state.broken.has(name)) throw new Fault('service.PERM_DENIED');
        if (!handle[name]) throw new Fault('service.UNKNOWN_DOCUMENT');
        const reply = handle[name](env.Body[`${name}Request`]);
        if (state.dropAfter === name) { state.dropAfter = ''; req.socket.destroy(); return; }
        send(200, { Header: { context: { _jsns: 'urn:zimbra' } }, Body: { [`${name}Response`]: { _jsns: 'urn:zimbraAdmin', ...reply } } });
      } catch (e) {
        send(500, { Body: { Fault: { Code: { Value: 'soap:Sender' }, Reason: { Text: 'vymyslená chyba pre tajne@firma.sk' }, Detail: { Error: { Code: e.code ?? 'service.FAILURE', Trace: 'x' } } } } });
      }
    });
  });
  server.on('tlsClientError', () => {});
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return { port: server.address().port, state, close: () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); }) };
}
