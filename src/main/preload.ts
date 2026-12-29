import { contextBridge, ipcRenderer } from 'electron';
import type { Api } from '../shared/types';

const names: (keyof Api)[] = ['getSettings', 'probe', 'trust', 'login', 'logout', 'overview', 'accounts', 'account', 'server', 'queue', 'diagnostics', 'copyDiagnostics'];
contextBridge.exposeInMainWorld('api', Object.fromEntries(names.map((n) => [n, (...a: unknown[]) => ipcRenderer.invoke(`api:${n}`, ...a)])));
