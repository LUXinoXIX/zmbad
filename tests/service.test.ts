import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, PASSWORD, startMock, type Mock } from '../scripts/mock-server.mjs';
import { Diagnostics, shapeOf } from '../src/main/diagnostics';
import { Service } from '../src/main/service';
import { READ_ONLY_CALLS, SoapClient } from '../src/main/soap';
import { parseAddress, Store } from '../src/main/store';
import { attrs, ldapTime } from '../src/main/zimbra';

let dir: string; let mock: Mock; let file: string; let s: Service;
const signIn = async (m = mock) => { const p = await s.probe(`127.0.0.1:${m.port}`); if (p.state === 'new') s.trust(p.cert.fingerprint); return s.login(ADMIN, PASSWORD); };
beforeEach(async () => { dir = mkdtempSync(path.join(tmpdir(), 'orbita-')); file = path.join(dir, 'n.json'); s = new Service(new Store(file)); mock = await startMock(); });
afterEach(async () => { await mock.close(); rmSync(dir, { recursive: true, force: true }); });

describe('certifikát', () => {
  it('neznámy certifikát sa musí potvrdiť, dovtedy sa nič neodošle', async () => {
    expect((await s.probe(`127.0.0.1:${mock.port}`)).state).toBe('new');
    await expect(s.login(ADMIN, PASSWORD)).rejects.toMatchObject({ code: 'CERT_UNTRUSTED' });
    expect(mock.state.rawBytes).toBe(0);
  });
  it('potvrdiť sa dá len práve ukázaný odtlačok', async () => {
    await s.probe(`127.0.0.1:${mock.port}`);
    expect(() => s.trust('AA:BB')).toThrow();
  });
  it('zmenený certifikát zastaví spojenie a heslo sa neodošle', async () => {
    await signIn();
    const port = mock.port;
    await mock.close();
    mock = await startMock({ port });
    const p = await s.probe(`127.0.0.1:${port}`);
    expect(p.state).toBe('changed');
    expect(p.previousFingerprint).not.toBe(p.cert.fingerprint);
    await expect(s.login(ADMIN, PASSWORD)).rejects.toMatchObject({ code: 'CERT_UNTRUSTED' });
    await expect(s.api.accounts(true)).rejects.toMatchObject({ code: 'CERT_UNTRUSTED' });
    expect(mock.state.rawBytes).toBe(0);
  });
  it('bez zapamätaného odtlačku sa na neoverený server nepošle ani jedna požiadavka', async () => {
    await expect(new SoapClient({ host: '127.0.0.1', port: mock.port }, undefined, new Diagnostics()).login(ADMIN, PASSWORD)).rejects.toMatchObject({ code: 'CERT_UNTRUSTED' });
    expect(mock.state.rawBytes).toBe(0);
  });
});

describe('len na čítanie', () => {
  it('zoznam povolených volaní neobsahuje nič, čo mení server', () => {
    for (const c of READ_ONLY_CALLS) expect(c === 'Auth' || /^(Get|Search)/.test(c)).toBe(true);
  });
  it.each(['ModifyAccount', 'DeleteAccount', 'CreateAccount', 'SetPassword', 'MailQueueAction', 'DelegateAuth'])('%s sa neodošle', async (c) => {
    const p = await s.probe(`127.0.0.1:${mock.port}`);
    const soap = new SoapClient({ host: '127.0.0.1', port: mock.port }, p.cert.fingerprint, new Diagnostics());
    await soap.login(ADMIN, PASSWORD);
    const before = mock.state.calls.length;
    await expect(soap.call(c)).rejects.toMatchObject({ code: 'READ_ONLY' });
    expect(mock.state.calls.length).toBe(before);
  });
});

describe('prihlásenie a údaje', () => {
  it('zlé heslo', async () => {
    const p = await s.probe(`127.0.0.1:${mock.port}`); s.trust(p.cert.fingerprint);
    await expect(s.login(ADMIN, 'zle')).rejects.toMatchObject({ code: 'account.AUTH_FAILED', message: 'Nesprávne meno alebo heslo.' });
  });
  it('heslo ani token sa neuložia', async () => {
    await signIn();
    const saved = readFileSync(file, 'utf8');
    expect(saved).not.toContain(PASSWORD); expect(saved).not.toContain('token');
  });
  it('prehľad počíta stavy, zaplnenie a neaktívne kontá bez systémových', async () => {
    expect((await signIn()).version).toBe('8.8.15');
    const o = await s.api.overview(false);
    if (!o.accounts.ok || !o.almostFull.ok || !o.services.ok) throw new Error('chýbajú údaje');
    expect(o.accounts.data.total).toBe(12);
    expect(o.accounts.data.byStatus).toMatchObject({ active: 9, lockout: 1, locked: 1, closed: 1 });
    expect(o.almostFull.data).toBe(3);
    expect(o.accounts.data.inactive.count).toBe(2);
    expect(o.services.data.filter((x) => !x.running).map((x) => x.service)).toEqual(['antivirus']);
  });
  it('načíta všetky strany zoznamu', async () => {
    await mock.close(); mock = await startMock({ extra: 1200 }); await signIn();
    expect((await s.api.accounts()).length).toBe(1213);
    expect(mock.state.calls.filter((c) => c === 'SearchDirectory').length).toBe(3);
  });
  it('detail konta', async () => {
    await signIn();
    const d = await s.api.account('ucet-1');
    expect(d).toMatchObject({ cos: 'Vedenie', aliases: ['j.vzorova@firma.sk', 'riaditelka@firma.sk'], forwardUser: ['jana.vzorova@pobocka.firma.sk', 'eva.ukazkova@firma.sk'], forwardHidden: ['archiv@firma.sk'], keepsCopy: true, imap: true, pop3: false });
    expect(d.lists).toHaveLength(2);
  });
  it('zlyhanie jednej časti nezhodí ostatné', async () => {
    mock.state.broken = new Set(['GetServiceStatus', 'GetQuotaUsage', 'GetLoggerStats']);
    await signIn();
    const o = await s.api.overview(false);
    expect(o.accounts.ok).toBe(true); expect(o.services.ok).toBe(false); expect(o.fullest.ok).toBe(false); expect(o.queue.ok).toBe(true);
    expect((await s.api.serverInfo()).disks.ok).toBe(false);
  });
  it('vypršané prihlásenie sa ohlási ako celok', async () => {
    await signIn(); mock.state.expired = true;
    await expect(s.api.overview(true)).rejects.toMatchObject({ code: 'service.AUTH_EXPIRED' });
  });
  it('server a fronta', async () => {
    await signIn();
    const i = await s.api.serverInfo();
    expect(i.unsupported).toBe(true);
    expect(i.disks).toEqual({ ok: true, data: [{ name: '/opt', usedPercent: 71 }, { name: '/', usedPercent: 34 }] });
    const q = await s.api.queue('deferred');
    expect(q.total).toBe(3); expect(q.items[0]!.sizeBytes).toBe(20480);
    await expect(s.api.queue('ine')).rejects.toMatchObject({ code: 'BAD_QUEUE' });
  });
});

describe('diagnostika', () => {
  it('neobsahuje adresy, mená, server, heslo ani token', async () => {
    mock.state.broken = new Set(['GetServiceStatus']);
    await signIn(); await s.api.overview(false); await s.api.account('ucet-1'); await s.api.serverInfo(); await s.api.queue('deferred');
    const t = s.diagnosticsText('0.0.0');
    expect(t).toContain('CHYBA GetServiceStatus'); expect(t).toContain('OK    GetAccount');
    for (const x of ['@', 'firma', '127.0.0.1', 'Vzor', 'vzor', PASSWORD, 'vymysleny', 'example', 'ucet-']) expect(t).not.toContain(x);
  });
  it('podozrivé názvy polí skryje', () => expect(shapeOf({ 'niekto@firma.sk': 1, ok: 'x' })).toBe('{?:number,ok:string}'));
});

describe('pomocné', () => {
  it('adresa servera', () => {
    expect(parseAddress(' mail.firma.sk ')).toEqual({ host: 'mail.firma.sk', port: 7071 });
    expect(parseAddress('https://mail.firma.sk:9071/zimbraAdmin')).toEqual({ host: 'mail.firma.sk', port: 9071 });
    expect(() => parseAddress('http://mail.firma.sk')).toThrow(); expect(() => parseAddress('')).toThrow();
  });
  it('čas z LDAP', () => { expect(ldapTime('20261229170000Z')).toBe(Date.UTC(2026, 11, 29, 17)); expect(ldapTime('20261229170000.123Z')).toBe(Date.UTC(2026, 11, 29, 17)); expect(ldapTime('')).toBeNull(); });
  it('atribúty v oboch tvaroch', () => { expect(attrs({ a: [{ n: 'x', _content: '1' }, { n: 'x', _content: '2' }] }).get('x')).toEqual(['1', '2']); expect(attrs({ _attrs: { x: ['1', '2'], y: 'z' } }).get('y')).toEqual(['z']); });
});
