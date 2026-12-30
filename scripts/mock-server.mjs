// Falošná správa Zimbry na testovanie. VŠETKY údaje sú vymyslené, nič nepochádza zo skutočného servera.
import https from 'node:https';
import { generate } from 'selfsigned';

export const ADMIN = 'spravca@firma.sk';
export const PASSWORD = 'skusobne-heslo';
const GB = 1024 ** 3;
const SERVER = 'mail.firma.sk';
const COS = [{ id: 'cos-1', name: 'default' }, { id: 'cos-2', name: 'Vedenie' }, { id: 'cos-3', name: 'Štandard' }];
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
  const rows = PEOPLE.map(([u, n, st, cos, used, limit, last], i) => ({ id: `ucet-${i + 1}`, name: `${u}@firma.sk`, display: n, status: st, cos, used: used * GB, limit: limit * GB, last, aliases: i === 0 ? ['j.vzorova@firma.sk', 'riaditelka@firma.sk'] : [], ownQuota: i === 0 }));
  rows.push({ id: 'ucet-s1', name: 'spam.vzor@firma.sk', display: '', status: 'active', cos: 'cos-1', used: 0, limit: 0, last: null, system: true });
  for (let i = 0; i < extra; i++) rows.push({ id: `ucet-x${i}`, name: `osoba${String(i).padStart(4, '0')}@pobocka.firma.sk`, display: `Osoba ${i}`, status: 'active', cos: 'cos-3', used: (i % 80) * 0.1 * GB, limit: 10 * GB, last: i % 30 });
  return rows;
}
const attr = (n, v) => (v === undefined || v === null || v === '' ? [] : [{ n, _content: String(v) }]);
const accountJson = (a, full, own = false) => ({ id: a.id, name: a.name, a: [
  ...attr('displayName', a.display), ...attr('zimbraAccountStatus', a.status), ...attr('zimbraCOSId', a.cos),
  ...attr('zimbraLastLogonTimestamp', a.last === null ? '' : stamp(a.last)), ...attr('zimbraCreateTimestamp', stamp(900)),
  ...(a.name === ADMIN ? attr('zimbraIsAdminAccount', 'TRUE') : []), ...(a.system ? attr('zimbraIsSystemAccount', 'TRUE') : []), ...(own && !a.ownQuota ? [] : attr('zimbraMailQuota', a.limit)), ...attr('zimbraPasswordMustChange', a.must),
  ...(full ? [...(a.aliases ?? []).flatMap((x) => attr('zimbraMailAlias', x)), ...attr('zimbraImapEnabled', 'TRUE'), ...attr('zimbraPop3Enabled', 'FALSE')] : []),
  ...(full && a.id === 'ucet-1' ? [...attr('zimbraPrefMailForwardingAddress', 'jana.vzorova@pobocka.firma.sk, eva.ukazkova@firma.sk'), ...attr('zimbraMailForwardingAddress', 'archiv@firma.sk'), ...attr('zimbraPrefMailLocalDeliveryDisabled', 'FALSE')] : []),
] });
const QUEUE = [
  ['Q1', 'sklad@firma.sk', 'objednavky@dodavatel.example', 190, 'connect to dodavatel.example: Connection timed out'],
  ['Q2', 'jana.vzorova@firma.sk', 'info@klient.example', 85, 'host klient.example said: 450 4.2.0 Greylisted'],
  ['Q3', 'eva.ukazkova@firma.sk', 'office@partner.example', 40, 'host partner.example said: 452 4.2.2 Mailbox full'],
];

const UNX = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const unx = (s) => s.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => UNX[e]);
/** Zápisy chodia v XML; stačí jednoduchý rozbor tvaru, ktorý posiela program. */
function parseXml(raw) {
  const [, name, head, inner] = /<soap:Body><(\w+)Request xmlns="urn:zimbraAdmin"([^>]*)>([\s\S]*)<\/\1Request><\/soap:Body>/.exec(raw);
  const fields = Object.fromEntries([...head.matchAll(/ (\w+)="([^"]*)"/g)].map((m) => [m[1], unx(m[2])]));
  const attrs = Object.fromEntries([...inner.matchAll(/<a n="(\w+)">([^<]*)<\/a>/g)].map((m) => [m[1], unx(m[2])]));
  return { token: unx(/<authToken>([^<]*)</.exec(raw)[1]), body: { Body: { [`${name}Request`]: { ...fields, attrs } } } };
}

class Fault extends Error { constructor(code) { super(code); this.code = code; } }

/** options: extra (počet ďalších kont), broken (volania, ktoré majú zlyhať), version */
export async function startMock({ port = 0, extra = 0, broken = [], version = '8.8.15' } = {}) {
  const pems = await generate([{ name: 'commonName', value: SERVER }], { keySize: 2048, algorithm: 'sha256' });
  const accounts = makeAccounts(extra);
  const state = { accounts, calls: [], raw: [], rawBytes: 0, ignoreWrites: false, dropAfter: '', expired: false, broken: new Set(broken) };
  const find = (id) => { const a = accounts.find((x) => x.id === id); if (!a) throw new Fault('account.NO_SUCH_ACCOUNT'); return a; };
  const free = (mail) => { if (accounts.some((a) => a.name === mail || a.aliases?.includes(mail))) throw new Fault('account.ACCOUNT_EXISTS'); };
  const setAttrs = (a, x) => {
    if ('displayName' in x) a.display = x.displayName;
    if ('zimbraCOSId' in x) a.cos = x.zimbraCOSId;
    if ('zimbraAccountStatus' in x) a.status = x.zimbraAccountStatus;
    if ('zimbraPasswordMustChange' in x) a.must = x.zimbraPasswordMustChange;
    if ('zimbraMailQuota' in x) { a.ownQuota = x.zimbraMailQuota !== ''; a.limit = x.zimbraMailQuota === '' ? 10 * GB : Number(x.zimbraMailQuota); }
  };
  const handle = {
    ModifyAccount: (b) => { const a = find(b.id); if (!state.ignoreWrites) setAttrs(a, b.attrs); return { account: [accountJson(a, true)] }; },
    SetPassword: (b) => { const a = find(b.id); if (b.newPassword === 'odmietnute-heslo') throw new Fault('account.INVALID_PASSWORD'); a.password = b.newPassword; return {}; },
    CreateAccount: (b) => { free(b.name); const a = { id: `ucet-n${accounts.length}`, name: b.name, display: '', status: 'active', cos: '', used: 0, limit: 10 * GB, last: null, aliases: [], password: b.password }; setAttrs(a, b.attrs); accounts.push(a); return { account: [accountJson(a, true)] }; },
    RenameAccount: (b) => { free(b.newName); const a = find(b.id); a.name = b.newName; return { account: [accountJson(a, true)] }; },
    AddAccountAlias: (b) => { free(b.alias); (find(b.id).aliases ??= []).push(b.alias); return {}; },
    RemoveAccountAlias: (b) => { const a = find(b.id); a.aliases = a.aliases.filter((x) => x !== b.alias); return {}; },
    GetAllDomains: () => ({ domain: [['firma.sk', 'local'], ['pobocka.firma.sk', 'local'], ['firma.example', 'alias']].map(([name, t]) => ({ id: `d-${name}`, name, a: attr('zimbraDomainType', t) })) }),
    Auth: (b) => { if (b.name !== ADMIN || b.password !== PASSWORD) throw new Fault('account.AUTH_FAILED'); state.expired = false; return { authToken: [{ _content: 'vymysleny-token' }], lifetime: 43_200_000 }; },
    GetVersionInfo: () => ({ info: [{ version: `${version}_GA_0000.UBUNTU18.64`, release: '20000101000000', buildDate: '20000101-0000', host: 'zostavenie.firma.sk' }] }),
    GetAllCos: () => ({ cos: COS }),
    GetAllServers: () => ({ server: [{ id: 'server-1', name: SERVER, a: [...attr('zimbraServiceEnabled', 'mailbox'), ...attr('zimbraServiceEnabled', 'mta')] }] }),
    GetQuotaUsage: () => ({ account: accounts.map((a) => ({ id: a.id, name: a.name, used: a.used, limit: a.limit })), more: false, searchTotal: accounts.length }),
    SearchDirectory: (b) => { const s = accounts.slice(b.offset, b.offset + b.limit); return { account: s.map((a) => accountJson(a, false)), more: b.offset + b.limit < accounts.length, searchTotal: accounts.length }; },
    GetAccount: (b) => { const a = accounts.find((x) => (b.account.by === 'name' ? x.name : x.id) === b.account._content); if (!a) throw new Fault('account.NO_SUCH_ACCOUNT'); return { account: [accountJson(a, true, b.applyCos === 0)] }; },
    GetAccountMembership: (b) => (b.account._content === 'ucet-1' ? { dl: [{ id: 'z1', name: 'vedenie@firma.sk' }, { id: 'z2', name: 'vsetci@firma.sk', via: 'vedenie@firma.sk' }] } : {}),
    GetServiceStatus: () => ({ status: ['mailbox', 'mta', 'ldap', 'proxy', 'antispam', 'antivirus', 'opendkim', 'logger', 'stats'].map((s) => ({ server: SERVER, service: s, t: 0, _content: s === 'antivirus' ? '0' : '1' })) }),
    GetMailQueueInfo: () => ({ server: [{ name: SERVER, queue: [['deferred', 3], ['incoming', 0], ['active', 0], ['hold', 0], ['corrupt', 0]].map(([name, n]) => ({ name, n })) }] }),
    GetMailQueue: (b) => { const items = b.server.queue.name === 'deferred' ? QUEUE : []; return { server: [{ name: SERVER, queue: [{ name: b.server.queue.name, scan: 0, more: false, total: items.length, qi: items.map(([id, from, to, min, reason]) => ({ id, from, to, reason, size: '20480', time: String(Date.now() - min * 60_000) })) }] }] }; },
    GetLoggerStats: () => ({ hostname: [{ hn: SERVER, stats: [{ name: 'df.csv', values: [{ t: '0', stat: [{ name: 'disk_pct_used::/opt', value: '71' }, { name: 'disk_pct_used::/', value: '34' }] }] }] }] }),
  };
  const server = https.createServer({ key: pems.private, cert: pems.cert }, (req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      state.rawBytes += raw.length;
      const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'text/javascript; charset=utf-8' }); res.end(JSON.stringify(body)); };
      const name = /^\/service\/admin\/soap\/(\w+)Request$/.exec(req.url ?? '')?.[1];
      if (!name) { res.writeHead(404); res.end('<html>404</html>'); return; }
      state.calls.push(name);
      state.raw.push(raw);
      try {
        const x = raw.startsWith('<') ? parseXml(raw) : null;
        const env = x ? x.body : JSON.parse(raw);
        const token = x ? x.token : env.Header?.context?.authToken?._content;
        if (name !== 'Auth' && token !== 'vymysleny-token') throw new Fault('service.AUTH_REQUIRED');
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
