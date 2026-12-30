import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, PASSWORD, startMock, type Mock } from '../scripts/mock-server.mjs';
import type { ChangeRequest } from '../src/shared/types';
import { Diagnostics, shapeOf } from '../src/main/diagnostics';
import { Journal } from '../src/main/journal';
import { Service, type MailboxWindow } from '../src/main/service';
import { READ_ONLY_CALLS, SoapClient } from '../src/main/soap';
import { parseAddress, Store } from '../src/main/store';
import { attrs, ldapTime } from '../src/main/zimbra';

let dir: string; let mock: Mock; let file: string; let s: Service;
const signIn = async (m = mock) => { const p = await s.probe(`127.0.0.1:${m.port}`); if (p.state === 'new') s.trust(p.cert.fingerprint); return s.login(ADMIN, PASSWORD); };
beforeEach(async () => { dir = mkdtempSync(path.join(tmpdir(), 'orbita-')); file = path.join(dir, 'n.json'); s = new Service(new Store(file), new Journal(path.join(dir, 'dennik.jsonl'))); mock = await startMock(); });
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
  it.each(['ModifyAccount', 'DeleteAccount', 'CreateAccount', 'SetPassword', 'MailQueueAction', 'DelegateAuth'])('%s sa cez čítanie neodošle', async (c) => {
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
    expect((await signIn()).version).toBe('8.8.12');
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
    if (!i.flow.ok) throw new Error('chýba tok pošty');
    expect(i.flow.data).toMatchObject({ delivered: 864, spam: 86, virus: 0 }); expect(i.flow.data.lastAt).toBeGreaterThan(Date.now() - 3_600_000);
    expect(i.disks).toEqual({ ok: true, data: [{ name: '/opt', usedPercent: 71, usedBytes: 1.42e9 * 1024, totalBytes: 2e9 * 1024 }, { name: '/', usedPercent: 34, usedBytes: 17e6 * 1024, totalBytes: 50e6 * 1024 }] });
    const q = await s.api.queue('deferred');
    expect(q.total).toBe(3); expect(q.items[0]!.sizeBytes).toBe(20480);
    await expect(s.api.queue('ine')).rejects.toMatchObject({ code: 'BAD_QUEUE' });
  });
});

describe('úpravy', () => {
  const ID = 'ucet-1';
  const find = (id: string) => mock.state.accounts.find((a) => a.id === id)!;
  const on = async () => { await signIn(); await s.api.accounts(); s.setEdits(true); };
  const go = async (c: ChangeRequest) => s.edits.apply((await s.edits.plan(c)).planId);

  it('bez zapnutých úprav sa nič nezapíše ani priamo', async () => {
    await signIn();
    const before = mock.state.calls.length;
    await expect(s.edits.plan({ kind: 'modify', id: ID, attrs: { displayName: 'X' } })).rejects.toMatchObject({ code: 'EDITS_OFF' });
    expect(mock.state.calls.length).toBe(before);
  });
  it('úpravy sa po 30 minútach vypnú, aj keď je plán pripravený', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'modify', id: ID, attrs: { displayName: 'X' } });
    const real = Date.now; const t = real() + 30 * 60_000 + 1;
    Date.now = () => t;
    try { expect(s.editsUntil).toBeNull(); await expect(s.edits.apply(p.planId)).rejects.toBeInstanceOf(Error); } finally { Date.now = real; }
    expect(find(ID).display).toBe('Jana Vzorová');
  });
  it('nepovolené volanie ani vlastnosť neprejde', async () => {
    const p = await s.probe(`127.0.0.1:${mock.port}`);
    const soap = new SoapClient({ host: '127.0.0.1', port: mock.port }, p.cert.fingerprint, new Diagnostics());
    await soap.login(ADMIN, PASSWORD); soap.editsAllowed = () => true;
    const before = mock.state.calls.length;
    await expect(soap.write('DeleteDomain', { id: ID })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(soap.write('ModifyAccount', { id: ID }, { zimbraIsAdminAccount: 'TRUE' })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(soap.write('constructor', {})).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    expect(mock.state.calls.length).toBe(before);
  });
  it('zmena mena, triedy a kvóty, zápis do denníka a vrátenie späť', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'modify', id: ID, attrs: { displayName: 'Jana <Nová> & "spol."', zimbraCOSId: 'cos-3', zimbraMailQuota: String(60 * 1024 ** 3) } });
    expect(p.rows).toEqual([
      { label: 'Zobrazované meno', before: 'Jana Vzorová', after: 'Jana <Nová> & "spol."' }, { label: 'Trieda služieb', before: 'Vedenie', after: 'Štandard' }, { label: 'Kvóta', before: '50 GB', after: '60 GB' }]);
    const e = await s.edits.apply(p.planId);
    expect(e).toMatchObject({ state: 'done', canUndo: true });
    expect(find(ID)).toMatchObject({ display: 'Jana <Nová> & "spol."', cos: 'cos-3', limit: 60 * 1024 ** 3 });
    expect((await s.api.accounts()).find((a) => a.id === ID)).toMatchObject({ cos: 'Štandard', quotaBytes: 60 * 1024 ** 3, usedBytes: 48.5 * 1024 ** 3 });
    const u = await s.edits.planUndo(e.id);
    expect(u.warnings.filter((w) => w.startsWith('Od tejto'))).toEqual([]);
    expect((await s.edits.apply(u.planId)).state).toBe('done');
    expect(find(ID)).toMatchObject({ display: 'Jana Vzorová', cos: 'cos-2', limit: 50 * 1024 ** 3 });
    expect(s.journal.list('127.0.0.1').find((x) => x.id === e.id)).toMatchObject({ undone: true, canUndo: false });
    await expect(s.edits.planUndo(e.id)).rejects.toMatchObject({ code: 'NO_UNDO' });
  });
  it('kvóta sa vráti na hodnotu podľa triedy', async () => {
    await on();
    const e = await go({ kind: 'modify', id: 'ucet-2', attrs: { zimbraMailQuota: '0' } });
    expect(find('ucet-2')).toMatchObject({ ownQuota: true, limit: 0 });
    await s.edits.apply((await s.edits.planUndo(e.id)).planId);
    expect(find('ucet-2').ownQuota).toBe(false);
  });
  it('upozorní, keď je kvóta menšia než obsah, a pri zatvorení', async () => {
    await on();
    expect((await s.edits.plan({ kind: 'modify', id: ID, attrs: { zimbraMailQuota: String(1024 ** 3) } })).warnings.join()).toContain('prestane prijímať');
    expect((await s.edits.plan({ kind: 'modify', id: ID, attrs: { zimbraAccountStatus: 'closed' } })).warnings.join()).toContain('vracať');
  });
  it('zmena inde medzi kontrolou a potvrdením zastaví uloženie', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'modify', id: ID, attrs: { displayName: 'X' } });
    find(ID).cos = 'cos-1';
    await expect(s.edits.apply(p.planId)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(find(ID).display).toBe('Jana Vzorová'); expect(s.journal.list('127.0.0.1')).toEqual([]);
  });
  it('plán sa dá použiť len raz', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'modify', id: ID, attrs: { displayName: 'X' } });
    await s.edits.apply(p.planId);
    await expect(s.edits.apply(p.planId)).rejects.toMatchObject({ code: 'NO_PLAN' });
  });
  it('vlastné a systémové konto sú chránené', async () => {
    await on();
    await expect(s.edits.plan({ kind: 'modify', id: 'ucet-11', attrs: { zimbraAccountStatus: 'locked' } })).rejects.toMatchObject({ code: 'PROTECTED' });
    await expect(s.edits.plan({ kind: 'password', id: 'ucet-11', password: 'dlhe-nove-heslo', mustChange: false })).rejects.toMatchObject({ code: 'PROTECTED' });
    await expect(s.edits.plan({ kind: 'rename', id: 'ucet-11', email: 'iny@firma.sk', alias: 'keep' })).rejects.toMatchObject({ code: 'PROTECTED' });
    await expect(s.edits.plan({ kind: 'modify', id: 'ucet-s1', attrs: { displayName: 'X' } })).rejects.toMatchObject({ code: 'PROTECTED' });
  });
  it('odomknutie sa vykoná, ale vrátiť sa nedá', async () => {
    await on();
    expect(await go({ kind: 'modify', id: 'ucet-4', attrs: { zimbraAccountStatus: 'active' } })).toMatchObject({ state: 'done', canUndo: false });
    expect(find('ucet-4').status).toBe('active');
  });
  it('heslo sa zmení a nikde sa nezapíše', async () => {
    await on();
    const e = await go({ kind: 'password', id: ID, password: 'Tajne&<heslo>-123', mustChange: true });
    expect(e).toMatchObject({ state: 'done', canUndo: false });
    expect(find(ID)).toMatchObject({ password: 'Tajne&<heslo>-123', must: 'TRUE' });
    for (const t of [readFileSync(path.join(dir, 'dennik.jsonl'), 'utf8'), s.diagnosticsText('0'), JSON.stringify(e)]) expect(t).not.toContain('Tajne');
  });
  it('odmietnuté heslo sa zapíše ako nevykonané', async () => {
    await on();
    expect(await go({ kind: 'password', id: ID, password: 'odmietnute-heslo', mustChange: true })).toMatchObject({ state: 'failed', note: expect.stringContaining('pravidlá') });
  });
  it('ďalšia adresa: pridať, vrátiť, obsadená, cudzia doména', async () => {
    await on();
    const e = await go({ kind: 'aliasAdd', id: ID, alias: 'Nova.Adresa@firma.sk' });
    expect(find(ID).aliases).toContain('nova.adresa@firma.sk');
    await s.edits.apply((await s.edits.planUndo(e.id)).planId);
    expect(find(ID).aliases).not.toContain('nova.adresa@firma.sk');
    expect(await go({ kind: 'aliasAdd', id: ID, alias: 'sklad@firma.sk' })).toMatchObject({ state: 'failed', note: expect.stringContaining('existuje') });
    for (const a of ['x@inde.example', 'medzera tu@firma.sk', 'žltý@firma.sk', 'a..b@firma.sk']) await expect(s.edits.plan({ kind: 'aliasAdd', id: ID, alias: a })).rejects.toMatchObject({ code: 'BAD_INPUT' });
  });
  it('premenovanie s ponechaním starej adresy a späť', async () => {
    await on();
    const e = await go({ kind: 'rename', id: ID, email: 'jana.nova@pobocka.firma.sk', alias: 'keep' });
    expect(e.state).toBe('done');
    expect(find(ID).name).toBe('jana.nova@pobocka.firma.sk'); expect(find(ID).aliases).toContain('jana.vzorova@firma.sk');
    expect((await s.edits.apply((await s.edits.planUndo(e.id)).planId)).state).toBe('done');
    expect(find(ID).name).toBe('jana.vzorova@firma.sk'); expect(find(ID).aliases).toEqual(['j.vzorova@firma.sk', 'riaditelka@firma.sk']);
  });
  it('nové konto', async () => {
    await on();
    expect(await go({ kind: 'create', email: 'novy.clovek@firma.sk', displayName: 'Nový Človek', cosId: 'cos-3', password: 'dlhe-nove-heslo', mustChange: true })).toMatchObject({ state: 'done', canUndo: false });
    expect((await s.api.accounts()).find((a) => a.email === 'novy.clovek@firma.sk')).toMatchObject({ displayName: 'Nový Človek', cos: 'Štandard', usedBytes: 0 });
  });
  it('výpadok po odoslaní: výsledok sa overí na serveri', async () => {
    await on(); mock.state.dropAfter = 'ModifyAccount';
    expect(await go({ kind: 'modify', id: ID, attrs: { displayName: 'X' } })).toMatchObject({ state: 'done', note: expect.stringContaining('uložila') });
    mock.state.dropAfter = 'SetPassword';
    expect(await go({ kind: 'password', id: ID, password: 'dlhe-nove-heslo', mustChange: false })).toMatchObject({ state: 'unsure' });
  });
  it('keď server zmenu potichu nevykoná, program to spozná', async () => {
    await on(); mock.state.ignoreWrites = true;
    expect(await go({ kind: 'modify', id: ID, attrs: { displayName: 'X' } })).toMatchObject({ state: 'unsure', canUndo: false });
  });
  it('bez zápisu do denníka sa zmena nevykoná', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'modify', id: ID, attrs: { displayName: 'X' } });
    mkdirSync(path.join(dir, 'dennik.jsonl'));
    await expect(s.edits.apply(p.planId)).rejects.toMatchObject({ code: 'JOURNAL' });
    expect(find(ID).display).toBe('Jana Vzorová');
  });
  it('zmazanie: len zatvorené, prepísaná adresa, dôvod, nie správca', async () => {
    await on(); mock.state.accounts.find((a) => a.id === 'ucet-9')!.aliases = ['z.docasna@firma.sk'];
    const del = (id: string, typed: string, reason = 'skončený pomer'): ChangeRequest => ({ kind: 'delete', id, typed, reason });
    await expect(s.edits.plan(del(ID, 'jana.vzorova@firma.sk'))).rejects.toMatchObject({ message: expect.stringContaining('zatvorené') });
    await expect(s.edits.plan(del('ucet-9', 'zuzana@firma.sk'))).rejects.toMatchObject({ message: expect.stringContaining('nezhoduje') });
    await expect(s.edits.plan(del('ucet-9', 'zuzana.docasna@firma.sk', ' '))).rejects.toMatchObject({ message: expect.stringContaining('dôvod') });
    await expect(s.edits.plan(del('ucet-11', 'spravca@firma.sk'))).rejects.toMatchObject({ code: 'PROTECTED' });
    await expect(s.edits.plan(del('ucet-s1', 'spam.vzor@firma.sk'))).rejects.toMatchObject({ code: 'PROTECTED' });
    expect(mock.state.calls).not.toContain('DeleteAccount');
    expect(await s.api.deleteInfo('ucet-9')).toMatchObject({ aliases: ['z.docasna@firma.sk'], forwardedFrom: ['brigada@firma.sk'], lists: [] });
    const e = await go(del('ucet-9', 'Zuzana.Docasna@firma.sk'));
    expect(e).toMatchObject({ state: 'done', canUndo: false });
    expect(e.rows).toContainEqual({ label: 'Dôvod', before: '', after: 'skončený pomer' });
    expect(find('ucet-9')).toBeUndefined(); expect((await s.api.accounts()).some((a) => a.id === 'ucet-9')).toBe(false);
  });
  it('výpadok pri mazaní: zmiznutie konta sa overí', async () => {
    await on(); mock.state.dropAfter = 'DeleteAccount';
    expect((await go({ kind: 'delete', id: 'ucet-9', typed: 'zuzana.docasna@firma.sk', reason: 'test' })).state).toBe('done');
  });
  it('záloha: celá, prázdna schránka, prerušená', async () => {
    await on(); const file = path.join(dir, 'z.tgz');
    expect(await s.backup('ucet-9', file)).toBe(16); expect(readFileSync(file, 'utf8')).toBe('vymyslena-zaloha');
    expect(await s.backup('ucet-12', path.join(dir, 'p.tgz'))).toBe(0); expect(existsSync(path.join(dir, 'p.tgz'))).toBe(false);
    mock.state.cutBackup = true;
    await expect(s.backup('ucet-9', path.join(dir, 'c.tgz'))).rejects.toBeInstanceOf(Error);
    expect(existsSync(path.join(dir, 'c.tgz'))).toBe(false); expect(existsSync(path.join(dir, 'c.tgz.part'))).toBe(false);
  });
  it('presmerovanie von upozorní a dá sa vrátiť', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'modify', id: 'ucet-2', attrs: { zimbraPrefMailForwardingAddress: 'Kolega@inde.example', zimbraPrefMailLocalDeliveryDisabled: 'TRUE' } });
    expect(p.warnings.join()).toContain('mimo firmy: kolega@inde.example'); expect(p.warnings.join()).toContain('neostane kópia');
    const e = await s.edits.apply(p.planId);
    expect(find('ucet-2').mail).toMatchObject({ zimbraPrefMailForwardingAddress: 'kolega@inde.example', zimbraPrefMailLocalDeliveryDisabled: 'TRUE' });
    expect((await s.edits.apply((await s.edits.planUndo(e.id)).planId)).state).toBe('done');
    expect(find('ucet-2').mail!.zimbraPrefMailForwardingAddress).toBeUndefined();
  });
  it('skryté presmerovanie: viac adries, povinný dôvod, vrátenie', async () => {
    await on(); const attrs = { zimbraMailForwardingAddress: 'archiv@firma.sk,sklad@firma.sk' };
    await expect(s.edits.plan({ kind: 'modify', id: ID, attrs })).rejects.toMatchObject({ message: expect.stringContaining('dôvod') });
    const e = await go({ kind: 'modify', id: ID, attrs, reason: 'súhlas vedenia' });
    expect(e.state).toBe('done'); expect(find(ID).mail!.zimbraMailForwardingAddress).toEqual(['archiv@firma.sk', 'sklad@firma.sk']);
    const u = await s.edits.planUndo(e.id);
    expect(u.warnings.filter((w) => w.startsWith('Od tejto'))).toEqual([]);
    expect((await s.edits.apply(u.planId)).state).toBe('done'); expect(find(ID).mail!.zimbraMailForwardingAddress).toBe('archiv@firma.sk');
  });
  it('nezmyselné presmerovania neprejdú', async () => {
    await on();
    for (const attrs of [{ zimbraPrefMailForwardingAddress: 'zle' }, { zimbraPrefMailForwardingAddress: 'adam.priklad@firma.sk' }, { zimbraPrefMailLocalDeliveryDisabled: 'TRUE' }]) await expect(s.edits.plan({ kind: 'modify', id: 'ucet-2', attrs })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(s.edits.plan({ kind: 'modify', id: 'ucet-6', attrs: { zimbraPrefMailForwardingAddress: '' } })).rejects.toMatchObject({ message: expect.stringContaining('kópia ostať') });
  });
  it('automatická odpoveď', async () => {
    await on();
    await expect(s.edits.plan({ kind: 'modify', id: ID, attrs: { zimbraPrefOutOfOfficeReplyEnabled: 'TRUE' } })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(s.edits.plan({ kind: 'modify', id: ID, attrs: { zimbraPrefOutOfOfficeFromDate: '20270110000000Z', zimbraPrefOutOfOfficeUntilDate: '20270101000000Z' } })).rejects.toMatchObject({ message: expect.stringContaining('skôr') });
    const e = await go({ kind: 'modify', id: ID, attrs: { zimbraPrefOutOfOfficeReplyEnabled: 'TRUE', zimbraPrefOutOfOfficeReply: 'Som preč.\r\nĎakujem & <pozdrav>', zimbraPrefOutOfOfficeUntilDate: '20270106225959Z' } });
    expect(e.state).toBe('done'); expect(find(ID).mail!.zimbraPrefOutOfOfficeReply).toBe('Som preč.\nĎakujem & <pozdrav>');
  });
  it('prehľad presmerovaní dá cudzie adresy navrch', async () => {
    await signIn();
    const f = await s.api.forwards();
    expect(f[0]).toMatchObject({ email: 'peter.vzor@firma.sk', to: 'peter@sukromna.example', external: true, keepsCopy: false });
    expect(f.filter((x) => x.email === 'jana.vzorova@firma.sk').map((x) => [x.to, x.kind])).toEqual([['jana.vzorova@pobocka.firma.sk', 'user'], ['eva.ukazkova@firma.sk', 'user'], ['archiv@firma.sk', 'hidden']]);
    expect(f.filter((x) => x.kind === 'filter')).toMatchObject([{ email: 'sklad@firma.sk', to: 'objednavky@dodavatel.example', rule: 'Objednávky von', external: true, keepsCopy: true }]);
  });
  it('otvorenie schránky: dôvod, denník, overený webmail', async () => {
    await on(); const shown: MailboxWindow[] = []; const show = (m: MailboxWindow) => { shown.push(m); };
    await expect(s.openMailbox(ID, '', show)).rejects.toMatchObject({ code: 'BAD_INPUT' });
    expect(await s.openMailbox(ID, 'chýbajúca správa', show)).toEqual({ state: 'opened' });
    expect(mock.state.delegated).toBe(ID); expect(shown[0]!.url).toContain('adminPreAuth=1');
    expect(s.journal.list('127.0.0.1')[0]).toMatchObject({ title: 'Otvorenie schránky', state: 'done' });
    const other = await startMock();
    try {
      mock.state.webmail = `https://127.0.0.1:${other.port}`; mock.state.delegated = '';
      expect(await s.openMailbox(ID, 'chýbajúca správa', show)).toMatchObject({ state: 'cert', probe: { state: 'new' } });
      expect(shown).toHaveLength(1); expect(mock.state.delegated).toBe('');
    } finally { await other.close(); }
    s.setEdits(false);
    await expect(s.openMailbox(ID, 'dôvod', show)).rejects.toMatchObject({ code: 'EDITS_OFF' });
    for (const t of [readFileSync(path.join(dir, 'dennik.jsonl'), 'utf8'), s.diagnosticsText('0')]) expect(t).not.toContain('jednorazovy');
  });
  it('fronta: zadržať, uvoľniť, zmazať, doručiť hneď', async () => {
    await on(); const q = (await s.api.queue('deferred')).items.map((i) => i.id);
    expect(await s.queueAction('deferred', 'hold', [q[0]!])).toMatchObject({ state: 'done', title: 'Fronta: zadržanie', target: '1 správa', canUndo: false });
    expect(mock.state.queues.hold).toHaveLength(1);
    await s.queueAction('hold', 'release', [q[0]!]); expect(mock.state.queues.deferred).toHaveLength(3);
    await s.queueAction('deferred', 'delete', q.slice(0, 2)); expect(mock.state.queues.deferred).toHaveLength(1);
    await expect(s.queueAction('deferred', 'delete', [q[0]!])).rejects.toMatchObject({ code: 'GONE' });
    await s.queueFlush(); expect(mock.state.flushed).toBe(true);
    s.setEdits(false); await expect(s.queueAction('deferred', 'delete', [q[2]!])).rejects.toMatchObject({ code: 'EDITS_OFF' });
    expect(mock.state.queues.deferred).toHaveLength(1);
  });
  it('do príkazu fronty sa nedostane nič okrem čísla správy', async () => {
    const p = await s.probe(`127.0.0.1:${mock.port}`); const soap = new SoapClient({ host: '127.0.0.1', port: mock.port }, p.cert.fingerprint, new Diagnostics());
    await soap.login(ADMIN, PASSWORD); soap.editsAllowed = () => true; const n = mock.state.calls.length;
    for (const id of ['ABC123; reboot', '$(id)', '-r', 'ALL', '']) await expect(soap.queueAction('mail.firma.sk', 'deferred', 'delete', [id])).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    expect(mock.state.calls.length).toBe(n);
  });
  it('zdieľanie: pridať, zmeniť, zrušiť, vrátiť', async () => {
    await on();
    const v = await s.shares(ID);
    expect(v.folders.map((f) => [f.path, f.grants.length])).toEqual([['Calendar', 2]]); expect(v.mounted[0]).toMatchObject({ path: 'Porady', owner: 'peter.vzor@firma.sk' });
    const share = (grantee: Extract<ChangeRequest, { kind: 'share' }>['grantee'], perm: string): ChangeRequest => ({ kind: 'share', id: ID, folderId: '10', grantee, perm });
    const grants = () => mock.state.folders[1]!.acl!.grant;
    const e = await go(share({ email: 'sklad@firma.sk' }, 'r'));
    expect(e).toMatchObject({ state: 'done', canUndo: true }); expect(grants().find((g) => g.zid === 'ucet-7')).toMatchObject({ gt: 'usr', perm: 'r' });
    await s.edits.apply((await s.edits.planUndo(e.id)).planId); expect(grants().some((g) => g.zid === 'ucet-7')).toBe(false);
    const del = await go(share({ zid: 'ucet-3', gt: 'usr', name: 'eva.ukazkova@firma.sk' }, '')); expect(grants().some((g) => g.zid === 'ucet-3')).toBe(false);
    await s.edits.apply((await s.edits.planUndo(del.id)).planId); expect(grants().find((g) => g.zid === 'ucet-3')).toMatchObject({ perm: 'rwidx' });
    await go(share({ email: 'vedenie@firma.sk' }, 'rwidx')); expect(grants().find((g) => g.zid === 'z1')).toMatchObject({ gt: 'grp' });
    expect((await s.edits.plan(share({ everyone: true }, 'r'))).warnings.join()).toContain('každý');
    const pub = await go(share({ zid: '99999999-9999-9999-9999-999999999999', gt: 'pub', name: '' }, '')); expect(pub).toMatchObject({ state: 'done', canUndo: false });
  });
  it('neznámej ani cudzej adrese sa nezdieľa', async () => {
    await on();
    for (const email of ['nikto@firma.sk', 'kolega@inde.example']) await expect(s.edits.plan({ kind: 'share', id: ID, folderId: '10', grantee: { email }, perm: 'r' })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(s.edits.plan({ kind: 'share', id: ID, folderId: '10', grantee: { zid: 'x', gt: 'pub', name: '' }, perm: 'r' })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    expect(mock.state.calls).not.toContain('FolderAction');
  });
  it('denník do CSV je bezpečný pre Excel', async () => {
    await on(); await go({ kind: 'modify', id: ID, attrs: { displayName: '=1+1;"x"' } });
    const { text, count } = s.journal.csv('127.0.0.1');
    expect(count).toBe(1); expect(text.startsWith('\uFEFF"Čas";')).toBe(true); expect(text).toContain('=1+1;""x""');
    s.journal.start({ server: '127.0.0.1', admin: '=cmd', title: 't', target: '@x', rows: [] });
    expect(s.journal.csv('127.0.0.1').text).toMatch(/"'=cmd";"127\.0\.0\.1";"t";"'@x"/);
  });
  it('poškodený riadok denníka neskryje ostatné', async () => {
    await on(); await go({ kind: 'modify', id: ID, attrs: { displayName: 'X' } });
    appendFileSync(path.join(dir, 'dennik.jsonl'), '{"t":"start","id":');
    expect(s.journal.list('127.0.0.1')).toHaveLength(1);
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

describe('zoznamy, zdroje a hromadné zmeny', () => {
  const on = async () => { await signIn(); await s.api.accounts(); s.setEdits(true); };
  const go = async (c: ChangeRequest) => s.edits.apply((await s.edits.plan(c)).planId);
  const undo = async (id: string) => s.edits.apply((await s.edits.planUndo(id)).planId);
  const dl = (id: string) => mock.state.lists.find((l) => l.id === id)!;
  const writes = () => mock.state.calls.filter((c) => !/^(Auth|Get|Search)/.test(c));

  it('zoznam a detail: stav členov, vlastníci, kto smie písať', async () => {
    await signIn();
    expect((await s.api.lists()).map((l) => [l.email, l.dynamic, l.hidden, l.receives])).toEqual([['noviny@firma.sk', false, true, false], ['pobocka@pobocka.firma.sk', true, false, true], ['vedenie@firma.sk', false, false, true], ['vsetci@firma.sk', false, false, true]]);
    expect(await s.api.list('z1')).toMatchObject({ aliases: ['management@firma.sk'], owners: ['jana.vzorova@firma.sk'], senders: [{ gt: 'grp', zid: 'z1', name: 'vedenie@firma.sk', deny: false }], enforced: true, byRule: false });
    expect((await s.api.list('z2')).members.map((m) => m.where)).toEqual(['in', 'in', 'in', 'missing', 'out']);
    expect((await s.api.list('z4')).byRule).toBe(true);
    mock.state.milter = 'FALSE'; mock.state.broken = new Set(['GetGrants']);
    expect(await s.api.list('z1')).toMatchObject({ enforced: false, senders: null });
  });
  it('bez zapnutých úprav sa zoznam ani zdroj nezmení', async () => {
    await signIn();
    await expect(s.edits.plan({ kind: 'listDelete', id: 'z1', typed: 'vedenie@firma.sk', reason: 'dôvod' })).rejects.toMatchObject({ code: 'EDITS_OFF' });
    await expect(s.bulk.plan({ kind: 'modify', ids: ['ucet-2'], attrs: { zimbraMailQuota: '0' } })).rejects.toMatchObject({ code: 'EDITS_OFF' });
    expect(writes()).toEqual([]);
  });
  it('nový zoznam, úprava, premenovanie, ďalšia adresa a vrátenie späť', async () => {
    await on();
    expect(await go({ kind: 'listCreate', email: 'Obchod@firma.sk', displayName: 'Obchod & predaj' })).toMatchObject({ state: 'done', canUndo: false });
    expect(mock.state.lists.at(-1)).toMatchObject({ name: 'obchod@firma.sk', attrs: { displayName: 'Obchod & predaj' } });
    const m = await go({ kind: 'listModify', id: 'z1', attrs: { displayName: 'Vedenie', zimbraHideInGal: 'TRUE', zimbraMailStatus: 'enabled' } });
    expect(m.rows).toEqual([{ label: 'Zobrazované meno', before: 'Vedenie firmy', after: 'Vedenie' }, { label: 'V adresári firmy', before: 'viditeľný', after: 'skrytý' }]);
    await undo(m.id);
    expect(dl('z1').attrs).toEqual({ displayName: 'Vedenie firmy', zimbraHideInGal: 'FALSE' });
    const r = await go({ kind: 'listRename', id: 'z1', email: 'manazeri@firma.sk' }); expect(dl('z1').name).toBe('manazeri@firma.sk');
    await undo(r.id); expect(dl('z1').name).toBe('vedenie@firma.sk');
    const a = await go({ kind: 'listAlias', id: 'z1', alias: 'riaditelstvo@firma.sk', on: true }); expect(dl('z1').aliases).toContain('riaditelstvo@firma.sk');
    await undo(a.id); expect(dl('z1').aliases).toEqual(['management@firma.sk']);
    expect(await go({ kind: 'listCreate', email: 'sklad@firma.sk', displayName: '' })).toMatchObject({ state: 'failed' });
  });
  it('členovia: upozornenia, pridanie, odobratie a vrátenie späť', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'listMembers', id: 'z2', add: ['Eva.Ukazkova@firma.sk', 'preklep@firma.sk', 'niekto@inde.example', 'vedenie@firma.sk'], remove: ['byvaly.kolega@firma.sk'] });
    expect(p.rows[0]).toEqual({ label: 'Počet členov', before: '5', after: '7' });
    expect(p.warnings.join('|')).toMatch(/neexistujú.*preklep@firma\.sk\.\|.*mimo firmy: niekto@inde\.example\.\|.*Vynechané.*1\./);
    const e = await s.edits.apply(p.planId);
    expect(e.state).toBe('done');
    expect(dl('z2').members).toEqual(['vedenie@firma.sk', 'adam.priklad@firma.sk', 'peter.vzor@firma.sk', 'externista@inde.example', 'eva.ukazkova@firma.sk', 'preklep@firma.sk', 'niekto@inde.example']);
    await undo(e.id);
    expect([...dl('z2').members].sort()).toEqual(['adam.priklad@firma.sk', 'byvaly.kolega@firma.sk', 'externista@inde.example', 'peter.vzor@firma.sk', 'vedenie@firma.sk']);
    for (const add of [['nie je adresa'], ['vsetci@firma.sk'], ['vedenie@firma.sk']]) await expect(s.edits.plan({ kind: 'listMembers', id: 'z2', add, remove: [] })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(s.edits.plan({ kind: 'listMembers', id: 'z4', add: ['eva.ukazkova@firma.sk'], remove: [] })).rejects.toMatchObject({ message: expect.stringContaining('pravidlo') });
  });
  it('keď server odoberie aj ďalšiu adresu toho istého konta, program to povie', async () => {
    await on();
    expect(await go({ kind: 'listMembers', id: 'z1', add: [], remove: ['jana.vzorova@firma.sk'] })).toMatchObject({ state: 'done', note: expect.stringContaining('j.vzorova@firma.sk') });
  });
  it('zmena členov inde zastaví uloženie', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'listMembers', id: 'z2', add: ['eva.ukazkova@firma.sk'], remove: [] });
    dl('z2').members.push('sklad@firma.sk');
    await expect(s.edits.apply(p.planId)).rejects.toMatchObject({ code: 'CONFLICT' }); expect(writes()).toEqual([]);
  });
  it('kto smie písať: konto, členovia, cudzia adresa, zrušenie', async () => {
    await on();
    const who = async (w: Extract<ChangeRequest, { kind: 'listSender' }>['who'], yes = true) => go({ kind: 'listSender', id: 'z2', who: w, on: yes });
    const first = await s.edits.plan({ kind: 'listSender', id: 'z2', who: { members: true }, on: true });
    expect(first.rows[0]).toMatchObject({ before: 'ktokoľvek, aj zvonku', after: 'členovia zoznamu' }); expect(first.warnings.join()).toContain('vráti');
    await s.edits.apply(first.planId);
    await who({ email: 'jana.vzorova@firma.sk' }); await who({ email: 'partner@inde.example' });
    expect(dl('z2').grants).toEqual([{ gt: 'grp', zid: 'z2' }, { gt: 'usr', zid: 'ucet-1' }, { gt: 'gst', zid: 'partner@inde.example' }]);
    await expect(who({ email: 'preklep@firma.sk' })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    const off = await who({ zid: 'ucet-1', gt: 'usr', name: 'jana.vzorova@firma.sk' }, false);
    expect(off.state).toBe('done'); expect(dl('z2').grants).toHaveLength(2);
    await undo(off.id); expect(dl('z2').grants).toHaveLength(3);
    const all = await who({ everyone: true }); expect(dl('z2').grants.at(-1)!.gt).toBe('all'); await undo(all.id); expect(dl('z2').grants).toHaveLength(3);
  });
  it('zmazanie zoznamu uloží členov do denníka', async () => {
    await on();
    await expect(s.edits.plan({ kind: 'listDelete', id: 'z2', typed: 'vsetci', reason: 'zrušené' })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    const e = await go({ kind: 'listDelete', id: 'z2', typed: 'vsetci@firma.sk', reason: 'zrušené' });
    expect(e).toMatchObject({ state: 'done', canUndo: false }); expect(e.rows[1]!.before).toContain('externista@inde.example'); expect(mock.state.lists.some((l) => l.id === 'z2')).toBe(false);
  });
  it('zdroje: založenie, úprava, vrátenie, zmazanie', async () => {
    await on();
    expect((await s.api.resources()).map((r) => r.own.displayName)).toEqual(['Služobné auto 1', 'Veľká zasadačka']);
    expect(await go({ kind: 'resourceCreate', email: 'mala@firma.sk', attrs: { displayName: 'Malá', zimbraCalResType: 'Location', zimbraCalResCapacity: '6', zimbraCalResBuilding: '' } })).toMatchObject({ state: 'done' });
    expect(mock.state.resources.at(-1)!.attrs).toEqual({ zimbraAccountStatus: 'active', displayName: 'Malá', zimbraCalResType: 'Location', zimbraCalResCapacity: '6' });
    expect(readFileSync(path.join(dir, 'dennik.jsonl'), 'utf8')).not.toMatch(/heslo|password/i);
    const p = await s.edits.plan({ kind: 'resourceModify', id: 'm1', attrs: { zimbraCalResAutoAcceptDecline: 'FALSE', zimbraCalResCapacity: '', zimbraCalResAutoDeclineRecurring: 'FALSE' } });
    expect(p.rows.map((r) => r.label)).toEqual(['Počet miest', 'Pozvánky vybavuje automaticky']); expect(p.warnings.join()).toContain('nikto nevybaví');
    const e = await s.edits.apply(p.planId); expect(e.state).toBe('done');
    await undo(e.id); expect(mock.state.resources[0]!.attrs).toMatchObject({ zimbraCalResCapacity: '20', zimbraCalResAutoAcceptDecline: 'TRUE' });
    const f = await go({ kind: 'resourceModify', id: 'm2', attrs: { zimbraPrefCalendarForwardInvitesTo: 'sklad@firma.sk, eva.ukazkova@firma.sk' } });
    expect(f.state).toBe('done'); expect(mock.state.resources[1]!.attrs.zimbraPrefCalendarForwardInvitesTo).toEqual(['eva.ukazkova@firma.sk', 'sklad@firma.sk']);
    expect(await go({ kind: 'resourceDelete', id: 'm2', typed: 'auto.1@firma.sk', reason: 'predané' })).toMatchObject({ state: 'done', canUndo: false });
    expect(mock.state.resources).toHaveLength(2);
  });
  it('hromadná zmena: vynechá nevhodné, každé konto má záznam a dá sa vrátiť jedno', async () => {
    await on();
    const b = await s.bulk.plan({ kind: 'modify', ids: ['ucet-2', 'ucet-3', 'ucet-11', 'ucet-s1', 'ucet-9', 'ucet-2'], attrs: { zimbraAccountStatus: 'closed' } });
    expect(b.items.map((i) => i.state)).toEqual(['ready', 'ready', 'skip', 'skip', 'skip']); expect(writes()).toEqual([]);
    const r = await s.bulk.apply(b.planId);
    expect(r).toMatchObject({ phase: 'finished', done: 2, total: 2, stopped: '' }); expect(r.items.slice(0, 2).map((i) => i.state)).toEqual(['done', 'done']);
    const log = s.journal.list('127.0.0.1'); expect(log).toHaveLength(2);
    await undo(log[0]!.id); expect(mock.state.accounts.filter((a) => ['ucet-2', 'ucet-3'].includes(a.id)).map((a) => a.status).sort()).toEqual(['active', 'closed']);
    await expect(s.bulk.apply(b.planId)).rejects.toMatchObject({ code: 'NO_PLAN' });
    for (const attrs of [{}, { zimbraAccountStatus: 'maintenance' }, { displayName: 'X' }]) await expect(s.bulk.plan({ kind: 'modify', ids: ['ucet-2'], attrs: attrs as never })).rejects.toMatchObject({ code: 'BAD_INPUT' });
  });
  it('hromadná zmena sa zastaví pri neistom výsledku a preskočí konto zmenené inde', async () => {
    await on();
    const ids = ['ucet-2', 'ucet-3', 'ucet-6', 'ucet-7'];
    const b = await s.bulk.plan({ kind: 'modify', ids, attrs: { zimbraCOSId: 'cos-2' } });
    mock.state.accounts.find((a) => a.id === 'ucet-2')!.display = 'Zmenené inde';
    mock.state.ignoreWrites = true;
    const r = await s.bulk.apply(b.planId);
    expect(r.items.map((i) => i.state)).toEqual(['failed', 'unsure', 'stopped', 'stopped']); expect(r.stopped).toContain('istý'); expect(writes()).toEqual(['ModifyAccount']);
  });
  it('počas dávky sa iná zmena nespustí a dávka sa dá zastaviť', async () => {
    await on();
    const p = await s.bulk.plan({ kind: 'modify', ids: ['ucet-2', 'ucet-3', 'ucet-6'], attrs: { zimbraMailQuota: '0' } });
    const other = await s.edits.plan({ kind: 'modify', id: 'ucet-7', attrs: { displayName: 'X' } });
    const run = s.bulk.apply(p.planId);
    await expect(s.edits.apply(other.planId)).rejects.toBeInstanceOf(Error);
    s.bulk.stop();
    const r = await run; expect(r.items.map((i) => i.state)).toEqual(['done', 'stopped', 'stopped']); expect(r.stopped).toContain('zastavili');
  });
  it('import z CSV: kontrola riadkov, založenie, heslá len pre vymyslené', async () => {
    await on();
    const text = '\uFEFFMeno;E-mail;Trieda;Heslo\r\n"Nová; Osoba";nova.osoba@firma.sk;stANDARD;\r\nDruhá;druha@firma.sk;;vlastne-heslo-1\r\nDvakrát;druha@firma.sk;;\r\nObsadená;j.vzorova@firma.sk;;\r\nZoznam;vedenie@firma.sk;;\r\nZlá trieda;zla@firma.sk;Neviem;\r\nCudzia;x@inde.example;;\r\n;;;\r\n';
    const b = await s.bulk.plan({ kind: 'import', text, mustChange: true });
    expect(b.items.map((i) => [i.state, i.note.split(' ')[0]])).toEqual([['ready', ''], ['ready', ''], ['skip', 'Adresa'], ['skip', 'Táto'], ['skip', 'Táto'], ['skip', 'Trieda'], ['skip', 'Doména']]);
    expect(writes()).toEqual([]);
    const r = await s.bulk.apply(b.planId); expect(r).toMatchObject({ done: 2, passwords: 1, stopped: '' });
    const made = mock.state.accounts.find((a) => a.name === 'nova.osoba@firma.sk')!;
    expect(made).toMatchObject({ display: 'Nová; Osoba', cos: 'cos-3', must: 'TRUE' }); expect(made.password).toMatch(/^(\w{4}-){3}\w{4}$/);
    expect(s.bulk.passwords()).toEqual({ count: 1, text: `\uFEFF"adresa";"heslo"\r\n"nova.osoba@firma.sk";"${made.password}"\r\n` });
    for (const t of [readFileSync(path.join(dir, 'dennik.jsonl'), 'utf8'), s.diagnosticsText('0'), JSON.stringify(s.bulk.get())]) { expect(t).not.toContain(made.password); expect(t).not.toContain('vlastne-heslo'); }
    s.bulk.clear(); expect(() => s.bulk.passwords()).toThrow(); expect(s.bulk.get()).toBeNull();
    await expect(s.bulk.plan({ kind: 'import', text: 'meno;trieda\nX;Y', mustChange: true })).rejects.toMatchObject({ message: expect.stringContaining('adresa') });
  });
  it('import sa po troch odmietnutiach zastaví', async () => {
    await on();
    const mails = ['a1', 'a2', 'a3', 'a4'].map((x) => `${x}@firma.sk`); mails.forEach((m) => mock.state.refuse.add(m));
    const b = await s.bulk.plan({ kind: 'import', text: `adresa\n${mails.join('\n')}`, mustChange: false });
    const r = await s.bulk.apply(b.planId); expect(r.items.map((i) => i.state)).toEqual(['failed', 'failed', 'failed', 'stopped']); expect(r.passwords).toBe(0);
  });
  it('do zoznamu volaní sa nedostane iné právo ani vlastnosť', async () => {
    const p = await s.probe(`127.0.0.1:${mock.port}`);
    const soap = new SoapClient({ host: '127.0.0.1', port: mock.port }, p.cert.fingerprint, new Diagnostics());
    await soap.login(ADMIN, PASSWORD);
    await expect(soap.members('Add', 'z1', ['a@firma.sk'])).rejects.toMatchObject({ code: 'EDITS_OFF' });
    soap.editsAllowed = () => true;
    await expect(soap.write('ModifyDistributionList', { id: 'z1' }, { zimbraIsAdminGroup: 'TRUE' })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(soap.write('DeleteDistributionList', { id: 'z1' }, { displayName: 'x' })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(soap.write('GrantRight', {})).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(soap.sender('Grant', 'z1', { zid: 'x', gt: 'key' })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    expect(writes()).toEqual([]);
  });
});
