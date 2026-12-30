import { contextBridge, ipcRenderer } from 'electron';
import type { Api } from '../shared/types';

const names: (keyof Api)[] = ['getSettings', 'probe', 'trust', 'login', 'logout', 'overview', 'accounts', 'account', 'server', 'queue', 'editsUntil', 'setEdits', 'editOptions', 'plan', 'planUndo', 'apply', 'journal', 'forwards', 'deleteInfo', 'backup', 'openMailbox', 'shares', 'queueAction', 'queueFlush', 'exportJournal', 'diagnostics', 'copyDiagnostics'];
contextBridge.exposeInMainWorld('api', Object.fromEntries(names.map((n) => [n, (...a: unknown[]) => ipcRenderer.invoke(`api:${n}`, ...a)])));
