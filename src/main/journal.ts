/** Denník zmien v počítači správcu. Riadky sa len pridávajú, heslá sa doň nikdy nezapisujú. */
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ChangeRequest, JournalEntry, JournalState, PlanRow } from '../shared/types';
import { cell } from './csv';
import { AppFault } from './errors';
import { lang, locale, tr, type Lang } from '../shared/i18n';

export type UndoRequest = Exclude<ChangeRequest, { kind: 'password' } | { kind: 'create' } | { kind: 'delete' } | { kind: 'listCreate' } | { kind: 'listDelete' } | { kind: 'resourceCreate' } | { kind: 'resourceDelete' } | { kind: 'logoutAll' } | { kind: 'domainCreate' } | { kind: 'domainDelete' } | { kind: 'cosCreate' } | { kind: 'cosDelete' }>;
interface Start { t: 'start'; id: string; at: number; admin: string; server: string; title: string; target: string; rows: PlanRow[]; undo?: UndoRequest; undoOf?: string; lang?: Lang }
interface End { t: 'end'; id: string; state: JournalState; note?: string }
type Full = JournalEntry & { undo?: UndoRequest; lang?: Lang };

export class Journal {
  constructor(private readonly file: string) {}

  private append(line: Start | End) {
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      appendFileSync(this.file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
    } catch { throw new AppFault('JOURNAL', tr('Do denníka sa nedá zapisovať, preto sa zmena nevykonala. Skontrolujte voľné miesto na disku.')); }
  }
  /** Zapíše sa ešte pred zmenou; bez zápisu sa zmena nevykoná. */
  start(e: Omit<Start, 't' | 'id' | 'at' | 'lang'>): string {
    const id = randomUUID();
    this.append({ t: 'start', id, at: Date.now(), lang: lang(), ...e });
    return id;
  }
  end(id: string, state: JournalState, note?: string) { this.append({ t: 'end', id, state, ...(note ? { note } : {}) }); }

  private read(): Full[] {
    let raw = '';
    try { raw = readFileSync(this.file, 'utf8'); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new AppFault('JOURNAL', tr('Denník sa nedá prečítať.'));
    }
    const all = new Map<string, Full>();
    const undoOf = new Map<string, string>();
    for (const l of raw.split('\n')) {
      let x: Start | End;
      try { x = JSON.parse(l) as Start | End; } catch { continue; } // nedopísaný riadok po páde
      if (x.t === 'start') {
        const { t: _t, undoOf: of, ...e } = x;
        all.set(x.id, { ...e, state: 'pending', canUndo: false, undone: false });
        if (of) undoOf.set(x.id, of);
      } else {
        const e = all.get(x.id);
        if (!e) continue;
        e.state = x.state; e.note = x.note; e.canUndo = x.state === 'done' && !!e.undo;
        const orig = all.get(undoOf.get(x.id) ?? '');
        if (orig && x.state === 'done') { orig.undone = true; orig.canUndo = false; }
      }
    }
    return [...all.values()].reverse();
  }
  list(server: string): JournalEntry[] { return this.read().filter((e) => e.server === server).map(({ undo: _u, lang: _l, ...e }) => e); }
  /** CSV pre Excel. Hodnoty začínajúce na = + - @ sa upravia, aby ich Excel nespustil ako vzorec. */
  csv(server: string): { text: string; count: number } {
    const state = { done: tr('Hotovo'), failed: tr('Nevykonané'), unsure: tr('Neisté'), pending: tr('Nedokončené') };
    const list = this.list(server);
    const lines = list.map((e) => [new Date(e.at).toLocaleString(locale()), e.admin, e.server, e.title, e.target, e.rows.map((r) => `${r.label}: ${r.before ? `${r.before} → ` : ''}${r.after}`).join('\n'), state[e.state], e.note ?? '', e.undone ? tr('áno') : tr('nie')].map(cell).join(';'));
    return { text: `\uFEFF${[[tr('Čas'), tr('Správca'), tr('Server'), tr('Zmena'), tr('Konto'), tr('Bolo a je'), tr('Výsledok'), tr('Poznámka'), tr('Vrátené')].map(cell).join(';'), ...lines].join('\r\n')}\r\n`, count: list.length };
  }
  get(id: string, server: string): Full | undefined { return this.read().find((e) => e.id === id && e.server === server); }
}
