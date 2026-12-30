import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, protocol, safeStorage, session, shell } from 'electron';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import './lang';
import { template } from './bulk';
import type { Api, BulkRequest, ChangeRequest, LogFilter, QueueOp, Result } from '../shared/types';
import { AppFault } from './errors';
import { Journal } from './journal';
import { Service, type MailboxWindow } from './service';
import { Store } from './store';
import { Updates, type Get, type Installer } from './update';
import { lang, LANGS, tr, type Lang } from '../shared/i18n';

const ORIGIN = 'app://orbita';
const NAME = 'Orbita – Administration tool for Zimbra servers';
const LINKS = { coffee: 'https://buymeacoffee.com/viaimagia.com', code: 'https://github.com/LUXinoXIX/zmbad' };
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);

// Program sa spája len so serverom Zimbry a raz za deň zisťuje novú verziu na GitHube (dá sa vypnúť). Chromium samo nič nesťahuje.
for (const f of ['disable-component-update', 'disable-background-networking', 'disable-domain-reliability', 'no-pings']) app.commandLine.appendSwitch(f);
// Sťahovanie slovníka sa môže spustiť skôr, než sa pravopis vypne, preto nemá ani jazyk, ani odkiaľ sťahovať.
const quiet = (s: Electron.Session) => {
  if (process.platform !== 'darwin') { s.setSpellCheckerDictionaryDownloadURL('https://127.0.0.1:9/'); s.setSpellCheckerLanguages([]); }
  s.setSpellCheckerEnabled(false);
};
app.on('session-created', quiet);
app.commandLine.appendSwitch('disable-features', 'SpellcheckServiceMultilingual,OptimizationHints,MediaRouter');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.gvt1.com 0.0.0.0, MAP *.googleapis.com 0.0.0.0, MAP *.google.com 0.0.0.0');

app.commandLine.appendSwitch('lang', lang() === 'en' ? 'en-GB' : 'sk');

let win: BrowserWindow | null = null;
const str = (v: unknown, max = 2000): string => {
  if (typeof v !== 'string' || v.length > max) throw new AppFault('BAD_INPUT', tr('Neplatná hodnota.'));
  return v;
};

const mailboxes = new Set<BrowserWindow>();
const closeMailboxes = () => { for (const w of mailboxes) w.destroy(); mailboxes.clear(); };

/** Webmail používateľa: vlastná relácia len v pamäti, bez prístupu k programu, len na adresu webmailu. */
function showMailbox(m: MailboxWindow) {
  const ses = session.fromPartition(`schranka-${randomUUID()}`);
  const pin = m.pin ? `sha256/${Buffer.from(m.pin.replace(/:/g, ''), 'hex').toString('base64')}` : '';
  ses.setCertificateVerifyProc((r, done) => done(pin && r.hostname === m.host ? (r.certificate.fingerprint === pin ? 0 : -2) : r.verificationResult === 'net::OK' ? 0 : -2));
  ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  const webPreferences = { session: ses, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false };
  const title = tr`Schránka ${m.email} – otvoril správca`;
  const inside = (url: string) => { try { const u = new URL(url); return u.protocol === 'https:' && u.hostname === new URL(m.origin).hostname; } catch { return false; } };
  const guard = (w: BrowserWindow) => {
    mailboxes.add(w);
    w.on('closed', () => mailboxes.delete(w));
    w.on('page-title-updated', (e) => { e.preventDefault(); w.setTitle(title); });
    w.webContents.on('will-navigate', (e) => { if (!inside(e.url)) e.preventDefault(); });
    w.webContents.on('will-redirect', (e) => { if (!inside(e.url)) e.preventDefault(); });
    w.webContents.setWindowOpenHandler(({ url }) => (inside(url) || url === 'about:blank' ? { action: 'allow', overrideBrowserWindowOptions: { webPreferences } } : { action: 'deny' }));
    w.webContents.on('did-create-window', guard);
  };
  const w = new BrowserWindow({ width: 1280, height: 860, title, icon: path.join(__dirname, '../../assets/icon.png'), webPreferences });
  guard(w);
  w.webContents.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) void dialog.showMessageBox(w, { type: 'warning', title: tr('Schránka sa neotvorila'), message: tr('Webmail sa nepodarilo načítať. Skontrolujte, či je z tohto počítača dostupný.') }); });
  void w.loadURL(m.url).catch(() => undefined);
}

let help: BrowserWindow | null = null;
/** Príručka vo vlastnom okne. Nemá prístup k programu ani k Zimbre, číta len súbory z balíka. */
function showHelp() {
  if (help) { if (help.isMinimized()) help.restore(); help.focus(); return; }
  const w = help = new BrowserWindow({
    width: 1180, height: 820, minWidth: 720, minHeight: 480, show: false, title: tr`Pomocník – ${NAME}`, backgroundColor: '#FFFFFF', icon: path.join(__dirname, '../../assets/icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  w.once('ready-to-show', () => w.show());
  w.on('closed', () => { help = null; });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  void w.loadURL(`${ORIGIN}/${lang() === 'en' ? 'pomocnik-en' : 'pomocnik'}.html`);
}

function logFilter(v: unknown): LogFilter {
  if (typeof v !== 'object' || !v) throw new AppFault('BAD_INPUT', tr('Neplatná hodnota.'));
  const f = v as Record<string, unknown>; const time = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  return { text: str(f.text, 300), from: str(f.from, 300), to: str(f.to, 300), result: str(f.result, 20) as LogFilter['result'], dir: str(f.dir, 10) as LogFilter['dir'], since: time(f.since), until: time(f.until) };
}

/** Vráti false, ak správca ukladanie zrušil. */
async function saveCsv(title: string, name: string, text: string): Promise<boolean> {
  const file = (!app.isPackaged && process.env.ORBITA_TEST_CSV) || (await dialog.showSaveDialog(win!, { title, defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: tr('CSV'), extensions: ['csv'] }] })).filePath;
  if (!file) return false;
  try { await writeFile(file, text); } catch { throw new AppFault('SAVE', tr('Súbor sa nepodarilo uložiť. Nie je otvorený v inom programe?')); }
  return true;
}

/** Vymyslený inštalátor pre test rozhrania. */
const FAKE = Buffer.alloc(300_000, 'orbita');
/** Jediné spojenie mimo servera Zimbry. Bez prihlásenia a bez cookies. */
const github: Get = async (url) => {
  const test = !app.isPackaged && process.env.ORBITA_TEST_UPDATE;
  if (test) return { status: 200, text: JSON.stringify({ tag_name: test, assets: [{ name: `OrbitaAdmin-Setup-${test.slice(1)}.exe`, size: FAKE.length, digest: `sha256:${createHash('sha256').update(FAKE).digest('hex')}` }] }) };
  const r = await net.fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'OrbitaAdmin' }, signal: AbortSignal.timeout(10_000) });
  return { status: r.status, text: await r.text() };
};

const testUpdate = () => !app.isPackaged && !!process.env.ORBITA_TEST_UPDATE;
/** Aktualizácia z programu: len zostavený program vo Windows (a vymyslená v teste). */
function installer(): Installer | undefined {
  if (!testUpdate() && !(app.isPackaged && process.platform === 'win32')) return undefined;
  return {
    dir: path.join(app.getPath('userData'), 'aktualizacia'),
    fetch: async (url, signal) => {
      if (testUpdate()) return { status: 200, body: (async function* () { for (let i = 0; i < FAKE.length; i += 30_000) { await new Promise((ok) => setTimeout(ok, 60)); yield FAKE.subarray(i, i + 30_000); } })() };
      const r = await net.fetch(url, { credentials: 'omit', cache: 'no-store', headers: { 'User-Agent': 'OrbitaAdmin' }, signal });
      return { status: r.status, body: r.body as unknown as AsyncIterable<Uint8Array> };
    },
    run: async (file) => {
      if (testUpdate()) { await writeFile(path.join(app.getPath('userData'), 'spusteny-instalator.txt'), file); return; }
      // Inštalácia pre jedného používateľa prebehne potichu a program sa sám spustí. Pri inštalácii pre všetkých treba súhlas správcu Windows, preto sa ukáže sprievodca.
      const own = process.execPath.toLowerCase().startsWith(`${(process.env.LOCALAPPDATA ?? '?').toLowerCase()}\\`);
      const p = spawn(file, own ? ['--updated', '/S', '--force-run'] : ['--updated'], { detached: true, stdio: 'ignore' });
      await new Promise<void>((ok, no) => { p.once('spawn', ok); p.once('error', no); });
      p.unref();
    },
  };
}

function handlers(s: Service, u: Updates): { [K in keyof Api]: (...a: unknown[]) => unknown } {
  return {
    getSettings: () => s.store.settings,
    probe: (a) => s.probe(str(a)),
    trust: (f) => s.trust(str(f)),
    login: (n, p) => s.login(str(n), str(p)),
    logout: () => { closeMailboxes(); return s.logout(); },
    overview: (r) => s.api.overview(r === true),
    accounts: (r) => s.api.accounts(r === true),
    account: (id) => s.api.account(str(id)),
    server: () => s.api.serverInfo(),
    queue: (n) => s.api.queue(str(n)),
    editsUntil: () => s.editsUntil,
    setEdits: (on) => s.setEdits(on === true),
    editOptions: () => s.api.editOptions(),
    plan: (c) => { if (typeof c !== 'object' || !c) throw new AppFault('BAD_INPUT', tr('Neplatná hodnota.')); return s.edits.plan(c as ChangeRequest); },
    planUndo: (id) => s.edits.planUndo(str(id)),
    apply: (id) => s.edits.apply(str(id)),
    forwards: () => s.api.forwards(),
    deleteInfo: (id) => s.api.deleteInfo(str(id)),
    openMailbox: (id, reason) => s.openMailbox(str(id), str(reason), showMailbox),
    backup: async (id) => {
      if (s.editsUntil === null) throw new AppFault('EDITS_OFF', tr('Úpravy sú vypnuté. Zapnite ich a skúste to znova.'));
      const f = await s.api.fresh(str(id));
      const name = tr`zaloha-${f.email.replace(/[^a-z0-9.@_-]/gi, '_')}-${new Date().toISOString().slice(0, 10)}.tgz`;
      const file = (!app.isPackaged && process.env.ORBITA_TEST_BACKUP) || (await dialog.showSaveDialog(win!, { title: tr('Uložiť zálohu schránky'), defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: tr('Záloha Zimbry'), extensions: ['tgz'] }] })).filePath;
      return file ? s.backup(f.id, file) : null;
    },
    shares: (id) => s.shares(str(id)),
    queueAction: (n, op, ids) => { if (!Array.isArray(ids)) throw new AppFault('BAD_INPUT', tr('Neplatná hodnota.')); return s.queueAction(str(n), str(op) as QueueOp, ids.map((i) => str(i, 40))); },
    queueFlush: () => s.queueFlush(),
    exportJournal: async () => {
      const { text, count } = s.journal.csv(s.store.settings.host);
      return (await saveCsv(tr('Uložiť denník'), tr`dennik-zmien-${new Date().toISOString().slice(0, 10)}.csv`, text)) ? count : null;
    },
    lists: () => s.api.lists(),
    list: (id) => s.api.list(str(id)),
    resources: () => s.api.resources(),
    bulkPlan: (r) => s.bulk.plan(r as BulkRequest),
    bulkApply: (id) => s.bulk.apply(str(id)),
    bulkStatus: () => s.bulk.get(),
    bulkStop: () => s.bulk.stop(),
    bulkClear: () => s.bulk.clear(),
    repair: (id, op) => s.repair(str(id), str(op) as 'counts'),
    repairStatus: (id) => s.repairStatus(str(id)),
    trashOpen: (id, why) => s.trashOpen(str(id), str(why)),
    trashSearch: (t, o) => s.trashSearch(str(t, 200), Number(o) || 0),
    trashRecover: (ids) => { if (!Array.isArray(ids)) throw new AppFault('BAD_INPUT', tr('Neplatná hodnota.')); return s.trashRecover(ids.map((i) => str(i, 20))); },
    trashClose: () => s.trashClose(),
    updateDaily: () => u.daily(),
    updateCheck: () => u.check(),
    updateInfo: () => u.info(),
    updateSet: (on) => u.set(on === true),
    updateInstall: async () => {
      await u.install(() => { try { return s.edits.running || s.bulk.get()?.phase === 'running'; } catch { return false; } }); // odhlásený nič nemení
      if (!testUpdate()) { closeMailboxes(); void s.logout(); setTimeout(() => app.exit(0), 300); }
      return true;
    },
    updateProgress: () => u.status(),
    updateCancel: () => u.cancel(),
    updateOpen: async () => { await shell.openExternal(u.page()); return true; },
    setLanguage: (l) => {
      if (!LANGS.includes(l as Lang)) throw new AppFault('BAD_INPUT', tr('Neplatná hodnota.'));
      s.store.setLanguage(l as Lang);
      // Texty sa načítajú pri štarte, preto sa program spustí znova. V teste sa len uloží voľba.
      if (app.isPackaged || !process.env.ORBITA_DATA) { closeMailboxes(); app.relaunch(); app.exit(0); }
      return true;
    },
    helpOpen: () => { showHelp(); return true; },
    about: () => ({ version: app.getVersion(), electron: process.versions.electron, chromium: process.versions.chrome.split('.')[0]!, platform: `${process.platform} ${process.arch}` }),
    aboutLink: async (k) => { if (k !== 'coffee' && k !== 'code') throw new AppFault('BAD_INPUT', tr('Neplatná hodnota.')); await shell.openExternal(LINKS[k]); return true; },
    settings: () => s.api.settings(),
    zimlets: () => s.api.zimlets(),
    certs: (r) => s.api.certs(r === true),
    graphs: (d) => s.api.graphs(Number(d)),
    logSetup: () => s.logSetup(),
    logPrepare: (h, p, u) => s.logPrepare(str(h), Number(p), str(u)),
    logConnect: () => s.logConnect(),
    logTrust: (f) => s.logTrust(str(f)),
    logForget: () => s.logForget(),
    copyText: (t) => { clipboard.writeText(str(t, 20_000)); return true; },
    logLoad: async (from) => {
      if (from !== 'file') return s.logSsh(Number((from as { days?: unknown } | null)?.days));
      const test = !app.isPackaged && process.env.ORBITA_TEST_LOG;
      const files = test ? [test] : (await dialog.showOpenDialog(win!, { title: tr('Otvoriť záznam pošty'), properties: ['openFile', 'multiSelections'], filters: [{ name: tr('Záznam Zimbry (zimbra.log)'), extensions: ['*'] }] })).filePaths;
      return files.length ? s.logFiles(files) : null;
    },
    logPage: (f, o) => s.mailLog.page(logFilter(f), Math.max(0, Number(o) || 0)),
    logDetail: (id) => s.mailLog.detail(Number(id)),
    logExport: async (x) => {
      const f = logFilter(x); const { text, count } = s.mailLog.csv(f);
      if (!(await saveCsv(tr('Uložiť záznam pošty'), tr`zaznam-posty-${new Date().toISOString().slice(0, 10)}.csv`, text))) return null;
      s.logExported(f, count); return count;
    },
    savePasswords: async () => { const { text, count } = s.bulk.passwords(); return (await saveCsv(tr('Uložiť heslá nových kont'), tr('nove-konta-hesla.csv'), text)) ? count : null; },
    saveTemplate: async () => ((await saveCsv(tr('Uložiť vzorový súbor'), tr('vzor-konta.csv'), template())) ? true : null),
    journal: () => s.journal.list(s.store.settings.host),
    diagnostics: () => s.diagnosticsText(app.getVersion()),
    copyDiagnostics: () => { clipboard.writeText(s.diagnosticsText(app.getVersion())); return true; },
  };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 900, minHeight: 600, show: false, title: NAME, backgroundColor: '#F1F6FB',
    icon: path.join(__dirname, '../../assets/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => win?.show());
  win.on('closed', () => { win = null; closeMailboxes(); help?.destroy(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  void win.loadURL(`${ORIGIN}/index.html?lang=${lang()}`);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus(); });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    const root = path.join(__dirname, '../renderer');
    protocol.handle('app', (req) => {
      const file = path.normalize(path.join(root, decodeURIComponent(new URL(req.url).pathname)));
      if (!file.startsWith(root + path.sep)) return new Response(null, { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });
    // Testovací Linux nemá kde držať kľúče; v zostavenom programe táto vetva neplatí.
    if (!app.isPackaged && process.env.ORBITA_TEST_LOG && process.platform === 'linux') safeStorage.setUsePlainTextEncryption(true);
    const store = new Store(path.join(app.getPath('userData'), 'nastavenia.json'));
    const service = new Service(store, new Journal(path.join(app.getPath('userData'), 'dennik.jsonl')), {
      seal: (x) => { if (!safeStorage.isEncryptionAvailable()) throw new AppFault('VAULT', tr('Windows teraz nevie kľúč bezpečne uložiť, preto sa pripojenie nenastavilo.')); return safeStorage.encryptString(x).toString('base64'); },
      open: (x) => safeStorage.decryptString(Buffer.from(x, 'base64')),
    });
    for (const [name, fn] of Object.entries(handlers(service, new Updates(store, app.getVersion(), github, installer())))) {
      ipcMain.handle(`api:${name}`, async (e, ...a: unknown[]): Promise<Result<unknown>> => {
        try {
          if (!e.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new AppFault('BAD_SENDER', tr('Neplatná požiadavka.'));
          return { ok: true, data: await fn(...a) };
        } catch (x) {
          return { ok: false, error: x instanceof AppFault ? { code: x.code, message: x.message } : { code: 'UNKNOWN', message: tr('Nastala neočakávaná chyba programu.') } };
        }
      });
    }
    createWindow();
  });
}
