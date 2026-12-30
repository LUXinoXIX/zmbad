import { app, BrowserWindow, clipboard, ipcMain, Menu, net, protocol, session } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Api, ChangeRequest, Result } from '../shared/types';
import { AppFault } from './errors';
import { Journal } from './journal';
import { Service } from './service';
import { Store } from './store';

const ORIGIN = 'app://orbita';
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
if (process.env.ORBITA_DATA) app.setPath('userData', process.env.ORBITA_DATA);

let win: BrowserWindow | null = null;
const str = (v: unknown, max = 2000): string => {
  if (typeof v !== 'string' || v.length > max) throw new AppFault('BAD_INPUT', 'Neplatná hodnota.');
  return v;
};

function handlers(s: Service): { [K in keyof Api]: (...a: unknown[]) => unknown } {
  return {
    getSettings: () => s.store.settings,
    probe: (a) => s.probe(str(a)),
    trust: (f) => s.trust(str(f)),
    login: (n, p) => s.login(str(n), str(p)),
    logout: () => s.logout(),
    overview: (r) => s.api.overview(r === true),
    accounts: (r) => s.api.accounts(r === true),
    account: (id) => s.api.account(str(id)),
    server: () => s.api.serverInfo(),
    queue: (n) => s.api.queue(str(n)),
    editsUntil: () => s.editsUntil,
    setEdits: (on) => s.setEdits(on === true),
    editOptions: () => s.api.editOptions(),
    plan: (c) => { if (typeof c !== 'object' || !c) throw new AppFault('BAD_INPUT', 'Neplatná hodnota.'); return s.edits.plan(c as ChangeRequest); },
    planUndo: (id) => s.edits.planUndo(str(id)),
    apply: (id) => s.edits.apply(str(id)),
    journal: () => s.journal.list(s.store.settings.host),
    diagnostics: () => s.diagnosticsText(app.getVersion()),
    copyDiagnostics: () => { clipboard.writeText(s.diagnosticsText(app.getVersion())); return true; },
  };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 900, minHeight: 600, show: false, title: 'Orbita Správa', backgroundColor: '#F1F6FB',
    icon: path.join(__dirname, '../../assets/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => win?.show());
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  void win.loadURL(`${ORIGIN}/index.html`);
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
    const service = new Service(new Store(path.join(app.getPath('userData'), 'nastavenia.json')), new Journal(path.join(app.getPath('userData'), 'dennik.jsonl')));
    for (const [name, fn] of Object.entries(handlers(service))) {
      ipcMain.handle(`api:${name}`, async (e, ...a: unknown[]): Promise<Result<unknown>> => {
        try {
          if (!e.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new AppFault('BAD_SENDER', 'Neplatná požiadavka.');
          return { ok: true, data: await fn(...a) };
        } catch (x) {
          return { ok: false, error: x instanceof AppFault ? { code: x.code, message: x.message } : { code: 'UNKNOWN', message: 'Nastala neočakávaná chyba programu.' } };
        }
      });
    }
    createWindow();
  });
}
