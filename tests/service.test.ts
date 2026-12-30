import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import ssh2, { utils } from 'ssh2';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN, PASSWORD, startMock, type Mock } from '../scripts/mock-server.mjs';
import type { ChangeRequest, LogFilter, Overview } from '../src/shared/types';
import { MailLog } from '../src/main/maillog';
import { alerts } from '../src/shared/alerts';
import { LATEST, newer, pageOf, Updates } from '../src/main/update';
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
    expect(await s.api.list('z1')).toMatchObject({ aliases: ['management@firma.sk'], owners: [{ zid: 'ucet-1', gt: 'usr', name: 'jana.vzorova@firma.sk' }], senders: [{ gt: 'grp', zid: 'z1', name: 'vedenie@firma.sk', deny: false }], enforced: true, byRule: false });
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

describe('doplnky ku kontám a zoznamom', () => {
  const ID = 'ucet-3';
  const on = async () => { await signIn(); await s.api.accounts(); s.setEdits(true); };
  const go = async (c: ChangeRequest) => s.edits.apply((await s.edits.plan(c)).planId);
  const undo = async (id: string) => s.edits.apply((await s.edits.planUndo(id)).planId);
  const mail = () => mock.state.accounts.find((a) => a.id === ID)!.mail ?? {};
  const HOURS = '1:N:0800:1700,2:Y:0700:1530,3:Y:0700:1530,4:Y:0700:1530,5:Y:0700:1530,6:Y:0700:1300,7:N:0800:1700';

  it('osobné údaje, funkcie a kalendár sa zmenia a vrátia späť', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'modify', id: ID, attrs: { title: ' Účtovníčka ', ou: 'Financie', zimbraFeatureSharingEnabled: 'FALSE', zimbraPrefCalendarWorkingHours: HOURS, zimbraPrefCalendarForwardInvitesTo: 'sklad@firma.sk,Jana.Vzorova@firma.sk' } });
    expect(Object.fromEntries(p.rows.map((r) => [r.label, r.after]))).toEqual({ Funkcia: 'Účtovníčka', Oddelenie: 'Financie', Zdieľanie: 'vypnuté', 'Pracovný čas': 'pondelok 07:00–15:30\nutorok 07:00–15:30\nstreda 07:00–15:30\nštvrtok 07:00–15:30\npiatok 07:00–13:00', 'Kópia pozvánok na': 'jana.vzorova@firma.sk\nsklad@firma.sk' });
    expect(p.warnings.join()).toContain('Vypnuté funkcie');
    const e = await s.edits.apply(p.planId); expect(e.state).toBe('done');
    expect(mail()).toMatchObject({ title: 'Účtovníčka', zimbraPrefCalendarForwardInvitesTo: ['jana.vzorova@firma.sk', 'sklad@firma.sk'] });
    expect((await undo(e.id)).state).toBe('done'); expect(mail()).toEqual({});
  });
  it('zlý pracovný čas, deň ani prázdne priezvisko neprejdú', async () => {
    await on();
    for (const attrs of [{ zimbraPrefCalendarWorkingHours: '2:Y:0800:1700' }, { zimbraPrefCalendarWorkingHours: HOURS.replace('0700:1300', '1300:0700') }, { zimbraPrefCalendarFirstDayOfWeek: '9' }, { title: 'x'.repeat(300) }]) await expect(s.edits.plan({ kind: 'modify', id: ID, attrs })).rejects.toMatchObject({ code: 'BAD_INPUT' });
  });
  it('odhlásenie zo všetkých zariadení zvýši číslo prihlásenia', async () => {
    await on();
    expect(await go({ kind: 'logoutAll', id: ID })).toMatchObject({ state: 'done', canUndo: false }); expect(mail().zimbraAuthTokenValidityValue).toBe('1');
    await go({ kind: 'logoutAll', id: ID }); expect(mail().zimbraAuthTokenValidityValue).toBe('2');
    await expect(s.edits.plan({ kind: 'logoutAll', id: 'ucet-11' })).rejects.toMatchObject({ code: 'PROTECTED' });
  });
  it('oprava schránky', async () => {
    await signIn(); await expect(s.repair(ID, 'counts')).rejects.toMatchObject({ code: 'EDITS_OFF' }); s.setEdits(true);
    expect(await s.repair(ID, 'counts')).toMatchObject({ state: 'done', target: 'eva.ukazkova@firma.sk' });
    await s.repair(ID, 'reindex'); expect(await s.repairStatus(ID)).toEqual({ running: true, done: 100, left: 200, failed: 0 });
    await s.repair(ID, 'cancel'); expect((await s.repairStatus(ID)).running).toBe(false);
  });
  it('obnova zmazaných správ: dôvod, hľadanie, obnova, záznam bez predmetov', async () => {
    await on();
    await expect(s.trashOpen(ID, '')).rejects.toMatchObject({ code: 'BAD_INPUT' }); await expect(s.trashSearch('', 0)).rejects.toMatchObject({ code: 'GONE' });
    const t = await s.trashOpen(ID, 'omylom zmazaná zmluva');
    expect(t.enabled).toBe(false); expect(t.items.map((i) => [i.subject, i.from])).toEqual([['Zmluva 2026', 'partner@inde.example'], ['Pozvánka na poradu', 'peter.vzor@firma.sk']]);
    expect((await s.trashSearch('zmluva" in:/Junk', 0)).items).toEqual([]); expect((await s.trashSearch('zmluva', 0)).items).toHaveLength(1);
    expect((await s.trashRecover(['501'])).state).toBe('done'); expect(mock.state.trash.map((m) => m.id)).toEqual(['502']);
    await expect(s.trashRecover(['1,2'])).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    expect(readFileSync(path.join(dir, 'dennik.jsonl'), 'utf8')).not.toContain('Zmluva 2026');
    s.trashClose(); await expect(s.trashSearch('', 0)).rejects.toMatchObject({ code: 'GONE' });
  });
  it('vlastník zoznamu, zoznam podľa pravidla a premenovanie zdroja', async () => {
    await on();
    const e = await go({ kind: 'listOwner', id: 'z2', who: { email: 'eva.ukazkova@firma.sk' }, on: true }); expect(e.state).toBe('done');
    expect(mock.state.lists[1]!.owners).toEqual(['eva.ukazkova@firma.sk']); await undo(e.id); expect(mock.state.lists[1]!.owners).toEqual([]);
    await go({ kind: 'listCreate', email: 'financie@firma.sk', displayName: '', rule: { by: 'ou', value: 'Účty (hlavné)*' } });
    const l = mock.state.lists.at(-1)!; expect(l.dynamic).toBe(true); expect(l.attrs.zimbraIsACLGroup).toBe('FALSE');
    expect(decodeURIComponent(l.attrs.memberURL!)).toContain('(ou=Účty \\28hlavné\\29\\2a)'); expect(l.attrs.memberURL).toMatch(/^[\x21-\x7e]+$/);
    await go({ kind: 'listCreate', email: 'pobocka2@firma.sk', displayName: '', rule: { by: 'domain', value: 'pobocka.firma.sk' } }); expect(mock.state.lists.at(-1)!.attrs.memberURL).toContain('ldap:///ou=people,dc=pobocka,dc=firma,dc=sk??sub?(&');
    const r = await go({ kind: 'resourceRename', id: 'm1', email: 'sala@firma.sk' }); expect(mock.state.resources[0]!.name).toBe('sala@firma.sk'); await undo(r.id); expect(mock.state.resources[0]!.name).toBe('zasadacka.velka@firma.sk');
  });
});

describe('záznam pošty', () => {
  const LOG = path.join(import.meta.dirname, 'zaznam.txt');
  const F: LogFilter = { text: '', from: '', to: '', result: '', dir: '', since: null, until: null };
  const parse = (now = new Date(2026, 11, 30).getTime()) => { const m = new MailLog(new Set(['firma.sk']), now); for (const l of readFileSync(LOG, 'utf8').split(/\r?\n/)) m.line(l); return m.finish(); };

  it('spojí prechody jednej správy, zoznam rozpíše na členov', () => {
    const m = parse();
    expect(m.page(F, 0).counts).toEqual({ delivered: 4, deferred: 1, bounced: 1, blocked: 1, rejected: 1, queued: 0 });
    const r = m.page({ ...F, to: 'vsetci@' }, 0); expect(r.rows.map((x) => [x.from, x.to, x.origTo, x.dir, x.result])).toEqual([['cudzi@inde.example', 'peter.vzor@firma.sk', 'vsetci@firma.sk', 'in', 'delivered'], ['cudzi@inde.example', 'eva.ukazkova@firma.sk', 'vsetci@firma.sk', 'in', 'delivered']]);
    const d = m.detail(r.rows[0]!.id)!; expect(d).toMatchObject({ client: 'mx.inde.example[192.0.2.10]', msgId: 'zoznam-1@inde.example', score: '-1.9', answer: '250 2.1.5 Delivery OK' }); expect(d.lines).toHaveLength(13);
  });
  it('výsledky: zablokovaný spam, odmietnutie, vrátenie, doručenie na druhý pokus, systémová správa', () => {
    const m = parse(); const one = (f: Partial<LogFilter>) => { const p = m.page({ ...F, ...f }, 0); expect(p.total).toBe(1); return p.rows[0]!; };
    expect(one({ result: 'blocked' })).toMatchObject({ from: 'spamer@inde.example', reason: 'SPAM' });
    expect(one({ result: 'rejected' })).toMatchObject({ to: 'zakazany@firma.sk', reason: expect.stringContaining('Access denied') });
    expect(one({ result: 'bounced' })).toMatchObject({ to: 'neznamy@inde.example', dir: 'out' });
    const second = one({ to: 'plna@' }); expect(second.result).toBe('delivered'); expect(m.detail(second.id)).toMatchObject({ tries: 2, user: 'jana.vzorova@firma.sk' });
    expect(one({ text: 'vratene@mail' })).toMatchObject({ from: '', known: true, to: 'jana.vzorova@firma.sk', dir: 'in' });
    expect(one({ since: new Date(2026, 11, 28, 11).getTime() })).toMatchObject({ result: 'deferred', to: 'objednavky@dodavatel.example' });
    expect(m.page({ ...F, text: 'cudzi zoznam-1' }, 0).total).toBe(2);
  });
  it('decembrový záznam čítaný v januári patrí minulému roku', () => {
    expect(new Date(parse(new Date(2027, 0, 3).getTime()).range!.from).getFullYear()).toBe(2026);
  });
  it('ISO čas a začiatok správy v staršom zázname', () => {
    const m = new MailLog(new Set(['firma.sk'])); m.line('2026-12-28T10:00:01.123456+01:00 mail postfix/smtp[1]: 3Zbcdf12345z9xYf: to=<x@inde.example>, relay=mx[192.0.2.1]:25, delay=1, delays=1/0/0/0, dsn=2.0.0, status=sent (250 ok)');
    m.finish(); expect(m.page(F, 0).rows[0]).toMatchObject({ known: false, at: Date.parse('2026-12-28T09:00:01.123Z') });
  });
  it('zo súborov, aj zbalených; načítanie a export sa zapíšu do denníka', async () => {
    await signIn();
    const text = readFileSync(LOG, 'utf8').split('\n'); const a = path.join(dir, 'zimbra.log.1.gz'); const b = path.join(dir, 'zimbra.log');
    writeFileSync(a, gzipSync(text.slice(0, 5).join('\n'))); writeFileSync(b, text.slice(5).join('\n')); utimesSync(a, 1000, 1000);
    expect(() => s.mailLog).toThrow();
    const i = await s.logFiles([b, a]); expect(i).toMatchObject({ rows: 8, truncated: false });
    const c = s.mailLog.csv({ ...F, result: 'bounced' }); expect(c.count).toBe(1); expect(c.text).toContain('"neznamy@inde.example"');
    s.logExported({ ...F, result: 'bounced' }, c.count);
    expect(s.journal.list('127.0.0.1').map((x) => x.title)).toEqual(['Export záznamu pošty', 'Zobrazenie záznamu pošty']);
    writeFileSync(b, 'nieco ine\n'); await expect(s.logFiles([b])).rejects.toMatchObject({ code: 'LOG_READ' });
    writeFileSync(a, gzipSync(text.join('\n')).subarray(0, 300)); await expect(s.logFiles([a])).rejects.toMatchObject({ code: 'LOG_READ' });
    s.logout(); expect(() => s.mailLog).toThrow();
  });
  it('cez SSH: kľúč servera sa overí pred prihlásením, posiela sa len počet súborov', async () => {
    await signIn();
    const asked: string[] = []; let logins = 0; let trusted = '';
    const hostKey = () => utils.generateKeyPairSync('ed25519', { comment: 'x' }).private;
    const serve = async (key: string, port = 0) => {
      const srv = new (ssh2 as unknown as { Server: new (o: object, f: (c: any) => void) => any }).Server({ hostKeys: [key] }, (c) => {
        c.on('error', () => undefined);
        c.on('authentication', (x: any) => { logins++; if (x.method === 'publickey' && x.username === 'orbitalog' && x.key.data.toString('base64') === trusted) x.accept(); else x.reject(['publickey']); });
        c.on('ready', () => c.on('session', (ok: any) => ok().on('exec', (y: any, _n: any, i: any) => { asked.push(i.command); const ch = y(); if (i.command === 'test') ch.write('OK\n'); else ch.write(gzipSync(readFileSync(LOG))); ch.exit(0); ch.end(); })));
      });
      await new Promise<void>((ok) => srv.listen(port, '127.0.0.1', ok)); return srv;
    };
    let srv = await serve(hostKey());
    const port = srv.address().port as number;
    const script = s.logPrepare('127.0.0.1', port, 'orbitalog'); trusted = s.logSetup().publicKey.split(' ')[1]!;
    expect(script).toContain('command="/usr/local/bin/orbita-maillog"'); expect(() => s.logPrepare('127.0.0.1', port, 'x; rm -rf /')).toThrow(); expect(readFileSync(file, 'utf8')).not.toContain('PRIVATE KEY');
    await expect(s.logSsh(1)).rejects.toMatchObject({ code: 'NO_LOG' });
    const first = await s.logConnect(); if (first.state !== 'key') throw new Error('mal sa opýtať'); expect(first.changed).toBe(false); expect(logins).toBe(0);
    expect(() => s.logTrust('SHA256:ine')).toThrow(); s.logTrust(first.fingerprint);
    expect(await s.logConnect()).toEqual({ state: 'ok' }); expect(await s.logSsh(7)).toMatchObject({ rows: 8 }); expect(asked).toEqual(['test', '8']);
    await new Promise((ok) => srv.close(ok)); srv = await serve(hostKey(), port); const before = logins;
    await expect(s.logSsh(1)).rejects.toMatchObject({ code: 'SSH_HOST' }); expect(await s.logConnect()).toMatchObject({ state: 'key', changed: true }); expect(logins).toBe(before);
    await new Promise((ok) => srv.close(ok)); await expect(s.logSsh(1)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    s.logForget(); expect(s.logSetup().ready).toBe(false);
  });
});

describe('nastavenia servera', () => {
  const on = async () => { await signIn(); await s.api.accounts(); s.setEdits(true); };
  const go = async (c: ChangeRequest) => s.edits.apply((await s.edits.plan(c)).planId);
  const undo = async (id: string) => s.edits.apply((await s.edits.planUndo(id)).planId);
  const cos = (id: string) => mock.state.cos.find((c) => c.id === id)!;

  it('načíta domény, triedy a server s počtami kont', async () => {
    await signIn(); const x = await s.api.settings();
    expect(x.domains.map((d) => [d.name, d.accounts, d.protected, d.alias])).toEqual([['firma.example', 0, false, true], ['firma.sk', 13, true, false], ['pobocka.firma.sk', 0, false, false], ['prazdna.firma.sk', 0, false, false]]);
    expect(x.classes.map((c) => [c.name, c.accounts])).toEqual([['default', 1], ['Stará', 0], ['Štandard', 10], ['Vedenie', 1]]);
    expect(x.config.values).toMatchObject({ zimbraMtaBlockedExtension: 'bat\nexe\nvbs', zimbraMtaRestriction: 'zen.spamhaus.org' });
  });
  it('trieda: kvóta, mazanie pošty a heslá s vysvetlením dosahu, vrátenie späť', async () => {
    await on();
    const p = await s.edits.plan({ kind: 'settings', of: 'cos', id: 'cos-3', attrs: { zimbraMailQuota: String(20 * 1024 ** 3), zimbraMailMessageLifetime: '365d', zimbraMailTrashLifetime: '2592000s', zimbraPasswordMinLength: '12' } });
    expect(p.rows).toEqual([{ label: 'Kvóta schránky v GB', before: '10 GB', after: '20 GB' }, { label: 'Všetky správy: mazať po dňoch', before: 'nemazať', after: '365 dní' }, { label: 'Najmenej znakov', before: '6', after: '12' }]);
    expect(p.warnings[0]).toContain('10 kont'); expect(p.warnings.join()).toContain('VŠETKY správy');
    const e = await s.edits.apply(p.planId); expect(e).toMatchObject({ state: 'done', canUndo: true }); expect(cos('cos-3').attrs).toMatchObject({ zimbraMailMessageLifetime: '365d', zimbraMailTrashLifetime: '30d' });
    expect((await undo(e.id)).state).toBe('done'); expect(cos('cos-3').attrs).toMatchObject({ zimbraMailMessageLifetime: '0', zimbraMailQuota: String(10 * 1024 ** 3) });
    for (const attrs of [{ zimbraMailMessageLifetime: '5d' }, { zimbraPasswordMinUpperCaseChars: '9' }, { zimbraAuthTokenLifetime: '0' }, { zimbraImapEnabled: 'ano' }, { zimbraIsAdminAccount: 'TRUE' }]) await expect(s.edits.plan({ kind: 'settings', of: 'cos', id: 'cos-3', attrs: attrs as unknown as Record<string, string> })).rejects.toMatchObject({ code: 'BAD_INPUT' });
  });
  it('server: dôvod je povinný, RBL zachová ostatné obmedzenia, zlé hodnoty neprejdú', async () => {
    await on(); const cfg = (attrs: Record<string, string>, reason = 'viac spamu'): ChangeRequest => ({ kind: 'settings', of: 'config', id: 'config', attrs, reason });
    await expect(s.edits.plan(cfg({ zimbraSpamKillPercent: '60' }, ''))).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(s.edits.plan(cfg({ zimbraSpamKillPercent: '30' }))).rejects.toMatchObject({ message: expect.stringContaining('vyššia') });
    for (const a of [{ zimbraMtaRestriction: 'x; permit' }, { zimbraMtaBlockedExtension: '../x' }, { zimbraMtaMaxMessageSize: '5' }]) await expect(s.edits.plan(cfg(a as unknown as Record<string, string>))).rejects.toMatchObject({ code: 'BAD_INPUT' });
    const e = await go(cfg({ zimbraMtaRestriction: 'zen.spamhaus.org\nbl.priklad.example', zimbraMtaBlockedExtension: '' })); expect(e.state).toBe('done');
    expect(mock.state.config.zimbraMtaRestriction).toEqual(['reject_invalid_helo_hostname', 'reject_rbl_client bl.priklad.example', 'reject_rbl_client zen.spamhaus.org']); expect(mock.state.config.zimbraMtaBlockedExtension).toBeUndefined();
    await undo(e.id); expect(mock.state.config.zimbraMtaRestriction).toEqual(['reject_invalid_helo_hostname', 'reject_rbl_client zen.spamhaus.org']); expect(mock.state.config.zimbraMtaBlockedExtension).toEqual(['bat', 'exe', 'vbs']);
  });
  it('zmena inde zastaví uloženie nastavenia', async () => {
    await on(); const p = await s.edits.plan({ kind: 'settings', of: 'domain', id: 'd-pobocka.firma.sk', attrs: { zimbraDomainMaxAccounts: '50' } });
    mock.state.domains[1]!.attrs.zimbraNotes = 'inde'; await expect(s.edits.apply(p.planId)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it('domény: založenie, ochrana vlastnej, zmazať len prázdnu', async () => {
    await on();
    await expect(s.edits.plan({ kind: 'settings', of: 'domain', id: 'd-firma.sk', attrs: { zimbraDomainStatus: 'closed' } })).rejects.toMatchObject({ code: 'PROTECTED' });
    await expect(s.edits.plan({ kind: 'domainDelete', id: 'd-firma.sk', typed: 'firma.sk', reason: 'dôvod' })).rejects.toMatchObject({ code: 'PROTECTED' });
    await expect(s.edits.plan({ kind: 'domainDelete', id: 'd-pobocka.firma.sk', typed: 'pobocka.firma.sk', reason: 'dôvod' })).rejects.toMatchObject({ message: expect.stringContaining('nie je prázdna') });
    expect((await go({ kind: 'domainCreate', name: 'Nova.Firma.sk', cosId: 'cos-2' })).state).toBe('done'); expect(mock.state.domains.at(-1)).toMatchObject({ name: 'nova.firma.sk', attrs: { zimbraDomainDefaultCOSId: 'cos-2' } });
    expect((await s.api.editOptions()).domains).toContain('nova.firma.sk');
    expect((await go({ kind: 'domainDelete', id: 'd-prazdna.firma.sk', typed: 'prazdna.firma.sk', reason: 'nepoužíva sa' })).state).toBe('done'); expect(mock.state.domains.some((d) => d.name === 'prazdna.firma.sk')).toBe(false);
  });
  it('triedy: kópia, premenovanie, zmazať len nepoužívanú; zimlety', async () => {
    await on();
    expect((await go({ kind: 'cosCreate', name: 'Brigádnici', from: 'cos-3' })).state).toBe('done'); expect(mock.state.cos.at(-1)).toMatchObject({ name: 'brigádnici', attrs: { zimbraMailTrashLifetime: '30d' } });
    const r = await go({ kind: 'cosRename', id: 'cos-4', name: 'archív' }); expect(cos('cos-4').name).toBe('archív'); await undo(r.id); expect(cos('cos-4').name).toBe('stará');
    await expect(s.edits.plan({ kind: 'cosDelete', id: 'cos-2', typed: 'Vedenie', reason: 'dôvod' })).rejects.toMatchObject({ message: expect.stringContaining('1 konto') });
    await expect(s.edits.plan({ kind: 'cosDelete', id: 'cos-1', typed: 'default', reason: 'dôvod' })).rejects.toMatchObject({ code: 'PROTECTED' });
    await go({ kind: 'cosDelete', id: 'cos-4', typed: 'stará', reason: 'nepoužíva sa' }); expect(cos('cos-4')).toBeUndefined();
    const z = await go({ kind: 'zimlet', name: 'com_zimbra_url', on: true }); expect(mock.state.zimlets[1]!.status).toBe('enabled'); await undo(z.id); expect(mock.state.zimlets[1]!.status).toBe('disabled');
    await expect(s.edits.plan({ kind: 'zimlet', name: 'com_zimbra_cert_manager', on: false })).rejects.toMatchObject({ code: 'PROTECTED' });
  });
  it('certifikáty a grafy', async () => {
    await signIn(); expect((await s.api.certs())[0]).toMatchObject({ service: 'mta', validTo: 'Mar 15 10:00:00 2028 GMT', names: 'mail.firma.sk' });
    const g = await s.api.graphs(1); expect(Math.round(g.mail.reduce((a, p) => a + p.v, 0))).toBe(864); expect(g.memory[0]!.v).toBeCloseTo(62.5); expect(Math.max(...g.cpu.map((p) => p.v))).toBeLessThan(60);
    mock.state.broken = new Set(['GetLoggerStats']); expect(await s.api.graphs(7)).toEqual({ mail: [], spam: [], cpu: [], memory: [] }); await expect(s.api.graphs(5)).rejects.toMatchObject({ code: 'BAD_INPUT' });
  });
});

describe('upozornenia', () => {
  const NOW = Date.parse('2026-12-30T10:00:00Z'); const at = (d: number) => new Date(NOW + d * 86_400_000 + 3_600_000).toUTCString();
  const cert = (service: string, d: number) => ({ service, server: 'mail', subject: '', issuer: '', validTo: at(d), names: '' });
  const base = (): Overview => ({ accounts: { ok: true, data: { total: 1, domains: 1, byStatus: { active: 1 }, usedBytes: 0, inactive: { count: 0, bytes: 0 } } }, fullest: { ok: true, data: [] }, almostFull: { ok: true, data: 0 }, services: { ok: true, data: [{ server: 'm', service: 'mta', running: true }] }, queue: { ok: true, data: [{ name: 'deferred', count: 0 }] }, disks: { ok: true, data: [{ name: '/opt', usedPercent: 40, usedBytes: null, totalBytes: null }] }, cert: { subject: '', issuer: '', fingerprint: '', validTo: at(400) } });
  it('v poriadku nehlási nič, ani kým sa certifikáty načítavajú', () => { expect(alerts(base(), undefined, NOW)).toEqual({ items: [], unknown: [] }); expect(alerts(base(), [cert('mta', 30)], NOW).items).toEqual([]); });
  it('zoradí podľa závažnosti a zlúči rovnaké certifikáty', () => {
    const o = base(); o.disks = { ok: true, data: [{ name: '/opt', usedPercent: 96, usedBytes: null, totalBytes: null }, { name: '/', usedPercent: 85, usedBytes: null, totalBytes: null }] }; o.queue = { ok: true, data: [{ name: 'deferred', count: 3 }] }; o.services = { ok: true, data: [{ server: 'm', service: 'antivirus', running: false }] };
    const a = alerts(o, [cert('mta', 5), cert('proxy', 5), cert('ldap', -2), cert('mailboxd', 29)], NOW);
    expect(a.items.map((x) => [x.level, x.n, x.title])).toEqual([['bad', '1', 'Služby, ktoré nebežia'], ['bad', '96 %', 'Zaplnený disk /opt'], ['bad', '!', 'Certifikát už neplatí'], ['bad', '5', 'Certifikát čoskoro skončí'], ['warn', '85 %', 'Zaplnený disk /'], ['warn', '29', 'Certifikát čoskoro skončí'], ['info', '3', 'Odložené správy vo fronte']]);
    expect(a.items[3]!.note).toContain('mta, proxy');
    o.queue = { ok: true, data: [{ name: 'deferred', count: 50 }] }; expect(alerts(o, [], NOW).items.at(-1)!.level).toBe('warn');
  });
  it('čo sa nepodarilo zistiť, sa priznáva', () => {
    const no = { ok: false as const, error: 'x' }; const o = { ...base(), disks: no, queue: no, services: no, almostFull: no, accounts: no };
    expect(alerts(o, null, NOW)).toEqual({ items: [], unknown: ['služby', 'disky', 'certifikáty ostatných služieb', 'zaplnenie schránok', 'poštová fronta', 'kontá'] });
  });
  it('prehľad dodá disky a certifikát; certifikáty sa hodinu pamätajú', async () => {
    await signIn(); const o = await s.api.overview(false); expect(o.disks.ok).toBe(true); expect(Date.parse(o.cert.validTo)).toBeGreaterThan(0);
    await s.api.certs(); await s.api.certs(); expect(mock.state.calls.filter((c) => c === 'GetCert')).toHaveLength(1); await s.api.certs(true); expect(mock.state.calls.filter((c) => c === 'GetCert')).toHaveLength(2);
  });
});

describe('nová verzia', () => {
  const T = Date.parse('2026-12-30T10:00:00Z'); const DAY = 86_400_000;
  const make = (reply: () => { status: number; text: string }) => { const asked: string[] = []; const store = new Store(file); return { asked, store, u: new Updates(store, '0.8.0', async (url) => { asked.push(url); return reply(); }) }; };
  const tag = (t: unknown) => () => ({ status: 200, text: JSON.stringify({ tag_name: t, html_url: 'https://zla.example/' }) });
  it('porovná čísla verzií', () => { expect(newer('1.0.0', '0.8.0')).toBe(true); expect(newer('0.10.0', '0.9.9')).toBe(true); expect(newer('0.8.0', '0.8.0')).toBe(false); expect(newer('0.7.9', '0.8.0')).toBe(false); expect(newer('zle', '0.8.0')).toBe(false); });
  it('najviac raz za deň, len na jednu adresu a stránka sa neberie z odpovede', async () => {
    const { u, asked } = make(tag('v1.0.0'));
    expect((await u.daily(T)).latest).toBe('1.0.0'); await u.daily(T + DAY - 1); expect(asked).toEqual([LATEST]); await u.daily(T + DAY); expect(asked).toHaveLength(2);
    expect(u.page()).toBe('https://github.com/LUXinoXIX/zmbad/releases/tag/v1.0.0'); expect(() => pageOf('1.0.0/../x')).toThrow();
  });
  it('vypnutá sa nespája, ručná kontrola funguje', async () => {
    const { u, asked, store } = make(tag('v1.0.0')); u.set(false); expect((await u.daily(T)).latest).toBeNull(); expect(asked).toEqual([]);
    expect((await u.check(T)).latest).toBe('1.0.0'); expect(u.info().latest).toBeNull(); expect(new Store(file).updates.enabled).toBe(false); expect(store.updates.latest).toBe('1.0.0');
  });
  it('bez vydania, chyba a podvrhnutá odpoveď', async () => {
    const none = make(() => ({ status: 404, text: '' })); expect((await none.u.check(T)).latest).toBeNull(); expect(() => none.u.page()).toThrow();
    for (const r of [tag('v1.0.0-beta'), tag('https://zla.example'), tag(5), () => ({ status: 403, text: '{}' }), () => ({ status: 200, text: '<html>' }), () => { throw new Error('sieť'); }]) { const x = make(r); await expect(x.u.check(T)).rejects.toMatchObject({ code: 'UPDATE' }); }
    const x = make(() => { throw new Error('sieť'); }); new Store(file); x.store.setUpdates({ enabled: true, triedAt: null, checkedAt: null, latest: null }); expect((await x.u.daily(T)).latest).toBeNull();
  });
});

describe('aktualizácia z programu', () => {
  const body = Buffer.alloc(200_000, 'x'); const sha = createHash('sha256').update(body).digest('hex'); const V = '1.0.0';
  type Over = { digest?: unknown; size?: number; name?: string; send?: Buffer; status?: number; run?: () => Promise<void>; hang?: boolean };
  const make = (o: Over = {}) => {
    const asked: string[] = []; const ran: Buffer[] = []; const store = new Store(file); const to = path.join(dir, 'aktualizacia');
    const u = new Updates(store, '0.11.0', async () => ({ status: 200, text: JSON.stringify({ tag_name: `v${V}`, assets: [{ name: o.name ?? `OrbitaAdmin-Setup-${V}.exe`, size: o.size ?? body.length, digest: 'digest' in o ? o.digest : `sha256:${sha}`, browser_download_url: 'https://zla.example/x.exe' }] }) }), {
      dir: to,
      fetch: async (url, signal) => { asked.push(url); return { status: o.status ?? 200, body: (async function* () { const b = o.send ?? body; for (let i = 0; i < b.length; i += 50_000) { yield b.subarray(i, i + 50_000); if (o.hang) await new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('zrušené')))); } })() }; },
      run: async (f) => { if (o.run) await o.run(); ran.push(readFileSync(f)); },
    });
    return { u, asked, ran, store, to };
  };
  it('stiahne len z nášho vydania, overí a spustí', async () => {
    const x = make(); await x.u.check(); expect(x.u.info().canInstall).toBe(true); await x.u.install(() => false);
    expect(x.asked).toEqual([`https://github.com/LUXinoXIX/zmbad/releases/download/v${V}/OrbitaAdmin-Setup-${V}.exe`]); expect(x.ran).toHaveLength(1); expect(x.ran[0]!.equals(body)).toBe(true); expect(x.store.updates.pending).toBe(V);
    // Program sa spustil znova v starej verzii: inštalácia sa nepodarila. V novej verzii sa nehlási nič.
    expect(new Updates(new Store(file), '0.11.0', async () => ({ status: 404, text: '' })).info().failed).toBe(V); expect(new Store(file).updates.pending).toBeNull();
    x.store.setUpdates({ ...x.store.updates, pending: V }); expect(new Updates(new Store(file), V, async () => ({ status: 404, text: '' })).info().failed).toBeNull();
  });
  it('nesúhlasiaci súbor nespustí a nič po ňom neostane', async () => {
    const bad = Buffer.from(body); bad[1000] = 1;
    for (const o of [{ send: bad }, { send: body.subarray(0, 100_000) }, { send: Buffer.concat([body, body]) }, { status: 404 }] as Over[]) { const x = make(o); await expect(x.u.install(() => false)).rejects.toMatchObject({ code: 'UPDATE' }); expect(x.ran).toHaveLength(0); expect(existsSync(x.to)).toBe(false); expect(x.store.updates.pending ?? null).toBeNull(); expect(x.u.status().phase).toBe('idle'); }
  });
  it('bez odtlačku, s iným názvom alebo priveľký sa z programu nedá', async () => {
    for (const o of [{ digest: null }, { digest: 'md5:1' }, { name: 'ine.exe' }, { size: 600 * 1024 * 1024 }, { size: 0 }] as Over[]) { const x = make(o); await x.u.check(); expect(x.u.info()).toMatchObject({ available: V, canInstall: false }); await expect(x.u.install(() => false)).rejects.toMatchObject({ code: 'UPDATE' }); expect(x.asked).toHaveLength(0); }
  });
  it('počas zmeny na serveri sa nespustí, dá sa zrušiť a neúspešné spustenie sa ohlási', async () => {
    const b = make(); await expect(b.u.install(() => true)).rejects.toMatchObject({ code: 'BUSY' }); expect(b.ran).toHaveLength(0);
    const c = make({ hang: true }); const p = c.u.install(() => false); p.catch(() => undefined); await vi.waitFor(() => expect(c.u.status().done).toBeGreaterThan(0)); await expect(c.u.install(() => false)).rejects.toMatchObject({ code: 'BUSY' }); c.u.cancel(); await expect(p).rejects.toMatchObject({ code: 'CANCELLED' }); expect(existsSync(c.to)).toBe(false);
    const r = make({ run: async () => { throw new Error('nejde'); } }); await expect(r.u.install(() => false)).rejects.toMatchObject({ code: 'UPDATE' }); expect(r.store.updates.pending).toBeNull();
  });
});

describe('diagnostika záznamu pošty', () => {
  it('ukáže počty a tvary, nikdy obsah', async () => {
    await signIn(); const f = path.join(dir, 'z.log');
    writeFileSync(f, `${readFileSync(path.join(import.meta.dirname, 'zaznam.txt'), 'utf8')}Dec 28 12:00:00 mail postfix/tajnyprogram[1]: AAAAAA1111: tajny text jana@firma.sk\nDec 28 12:00:00 mail amavis[1]: (1-1) Passed TAJNE, <jana@firma.sk>, Queue-ID: BBBBBB1111,\nDec 28 12:00:01 mail amavis[1]: (1-2) tajny text\nnieco uplne ine jana@firma.sk\n`);
    await s.logFiles([f]); const t = s.diagnosticsText('0');
    for (const x of ['OK    Záznam pošty (súbor)', 'doručení 8', 'delivered 4', 'blocked 1', 'prechod/spojený: 2', 'amavis/Passed CLEAN: 1', 'amavis/Blocked SPAM: 1', 'amavis/Passed iné: 1', 'amavis/správa sa nenašla: 1', 'amavis/iný text: 1', 'postfix/iný: iný text: 1', 'riadok/iný tvar: 1']) expect(t).toContain(x);
    for (const x of ['@', 'firma', 'example', 'jana', 'vsetci', '192.0.2', 'tajn', 'TAJNE', '7D9BBDC330', 'mail.']) expect(t).not.toContain(x);
    writeFileSync(f, 'uplne ine jana@firma.sk\n'); await expect(s.logFiles([f])).rejects.toMatchObject({ code: 'LOG_READ' }); expect(s.diagnosticsText('0')).toContain('riadkov 1, o prenose pošty 0'); expect(s.diagnosticsText('0')).not.toContain('jana');
    await expect(s.logFiles([path.join(dir, 'niet')])).rejects.toMatchObject({ code: 'FILE' });
    await signIn(); expect(s.diagnosticsText('0')).not.toContain('Záznam pošty');
  });
});
