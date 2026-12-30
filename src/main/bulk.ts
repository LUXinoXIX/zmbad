/**
 * Hromadné zmeny. Každé konto prejde tou istou kontrolou, zápisom do denníka a overením ako jednotlivá zmena.
 * Pri prvom neistom výsledku alebo troch odmietnutiach za sebou sa dávka zastaví.
 */
import { randomInt, randomUUID } from 'node:crypto';
import type { BulkAttr, BulkItem, BulkRequest, BulkStatus } from '../shared/types';
import { cell, parseCsv, plainText } from './csv';
import { bad, str, type Edits, type Ready } from './edits';
import { AppFault } from './errors';
import type { SoapClient } from './soap';
import type { Zimbra } from './zimbra';
import { lang, tr } from '../shared/i18n';

const MAX = 500;
const LIFE = 30 * 60_000;
const ATTRS: readonly BulkAttr[] = ['zimbraMailQuota', 'zimbraCOSId', 'zimbraAccountStatus'];
const COLUMNS: Record<string, readonly string[]> = { email: ['adresa', 'address', 'email', 'e-mail', 'mail'], name: ['meno', 'zobrazovane meno', 'name'], cos: ['trieda', 'class', 'trieda sluzieb', 'cos'], password: ['heslo', 'password'] };
export const template = () => (lang() === 'en' ? '\uFEFFaddress;name;class;password\r\njohn.sample@firma.sk;John Sample;;\r\njane.example@firma.sk;Jane Example;default;\r\n' : '\uFEFFadresa;meno;trieda;heslo\r\nmeno.priezvisko@firma.sk;Meno Priezvisko;;\r\nina.osoba@firma.sk;Iná Osoba;default;\r\n');
/** Chyba, po ktorej nemá zmysel pokračovať ďalším kontom. */
const fatal = (e: unknown) => !(e instanceof AppFault) || !/^account\.|^(BAD_INPUT|CONFLICT|PROTECTED)$/.test(e.code);
const textOf = (e: unknown) => (e instanceof AppFault ? e.message : tr('Nastala neočakávaná chyba programu.'));

function password(): string {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    const p = Array.from({ length: 16 }, () => abc[randomInt(abc.length)]).join('');
    if (/[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p)) return p.replace(/(.{4})(?=.)/g, '$1-');
  }
}

interface Work { item: BulkItem; ready: Ready | null; password?: string }

export class Bulk {
  private work: Work[] = [];
  private status: BulkStatus | null = null;
  private at = 0;
  private stopping = false;
  constructor(private readonly edits: Edits, private readonly soap: SoapClient, private readonly zimbra: Zimbra) {}

  get(): BulkStatus | null { return this.status && { ...this.status, items: this.work.map((w) => w.item), passwords: this.secrets().length }; }
  stop(): true { this.stopping = true; return true; }
  clear(): true { this.stop(); if (this.status?.phase !== 'running') { this.work = []; this.status = null; } return true; }
  private secrets() { return this.work.filter((w) => w.password && (w.item.state === 'done' || w.item.state === 'unsure')); }

  async plan(r: BulkRequest): Promise<BulkStatus> {
    if (!this.soap.editsAllowed()) throw new AppFault('EDITS_OFF', tr('Úpravy sú vypnuté. Zapnite ich a skúste to znova.'));
    if (this.status?.phase === 'running') throw new AppFault('BUSY', tr('Predchádzajúca dávka ešte prebieha.'));
    if (typeof r !== 'object' || !r) throw bad(tr('Neplatná hodnota.'));
    this.stopping = false;
    const mine: Work[] = this.work = [];
    const st: BulkStatus = this.status = { planId: randomUUID(), title: r.kind === 'import' ? tr('Import kont z CSV') : tr('Hromadná zmena'), phase: 'checking', done: 0, total: 0, items: [], stopped: '', passwords: 0 };
    try {
      const jobs = r.kind === 'import' ? await this.importJobs(r) : r.kind === 'modify' ? this.modifyJobs(r) : [];
      st.total = jobs.length;
      for (const job of jobs) {
        if (this.stopping || this.status !== st) throw new AppFault('STOPPED', tr('Kontrola sa zrušila. Nič sa nezmenilo.'));
        const item: BulkItem = { target: job.target, rows: [], warnings: [], state: 'skip', note: '' };
        const w: Work = { item, ready: null };
        try {
          const ready = await job.run();
          item.target = ready.plan.target; item.rows = ready.plan.rows; item.warnings = ready.plan.warnings; item.state = 'ready';
          w.ready = ready; if (job.password) w.password = job.password;
        } catch (e) { if (fatal(e)) throw e; item.note = textOf(e); }
        mine.push(w); st.done++;
      }
    } catch (e) { if (this.status === st) { this.work = []; this.status = null; } throw e; }
    st.phase = 'ready'; this.at = Date.now();
    return this.get()!;
  }

  private modifyJobs(r: Extract<BulkRequest, { kind: 'modify' }>) {
    if (!Array.isArray(r.ids) || !r.ids.length) throw bad(tr('Nie je vybrané žiadne konto.'));
    const ids = [...new Set(r.ids.map(str))];
    if (ids.length > MAX) throw bad(tr`Naraz sa dá zmeniť najviac ${MAX} kont.`);
    if (typeof r.attrs !== 'object' || !r.attrs || !Object.keys(r.attrs).length || Object.keys(r.attrs).some((k) => !ATTRS.includes(k as BulkAttr))) throw bad(tr('Vyberte, čo sa má zmeniť.'));
    if (r.attrs.zimbraAccountStatus !== undefined && !/^(active|locked|closed)$/.test(r.attrs.zimbraAccountStatus)) throw bad(tr('Tento stav sa hromadne nastaviť nedá.'));
    return ids.map((id) => ({ target: id, password: '', run: async () => {
      const ready = await this.edits.prepare({ kind: 'modify', id, attrs: { ...r.attrs } });
      if (r.attrs.zimbraAccountStatus !== undefined && ready.base?.isAdmin) throw new AppFault('PROTECTED', tr('Stav správcovského konta sa hromadne nemení.'));
      return ready;
    } }));
  }

  private async importJobs(r: Extract<BulkRequest, { kind: 'import' }>) {
    if (typeof r.text !== 'string' || r.text.length > 2_000_000) throw bad(tr('Súbor je príliš veľký.'));
    const [head, ...rows] = parseCsv(r.text);
    if (!head || !rows.length) throw bad(tr('V súbore nie sú žiadne kontá. Prvý riadok majú byť názvy stĺpcov.'));
    const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, head.findIndex((h) => names.includes(plainText(h)))])) as Record<'email' | 'name' | 'cos' | 'password', number>;
    if (at.email < 0) throw bad(tr('V prvom riadku chýba stĺpec „adresa“. Pomôže vzorový súbor.'));
    if (rows.length > MAX) throw bad(tr`Naraz sa dá založiť najviac ${MAX} kont. V súbore ich je ${rows.length}.`);
    const taken = new Set(await this.zimbra.addresses(true));
    const classes = (await this.zimbra.editOptions()).classes;
    const seen = new Set<string>();
    return rows.map((row, i) => {
      const get = (k: keyof typeof at) => (at[k] < 0 ? '' : (row[at[k]] ?? '').trim());
      const email = get('email').toLowerCase();
      const given = at.password < 0 ? '' : (row[at.password] ?? '').trim();
      const made = given ? '' : password();
      return { target: email || tr`riadok ${i + 2}`, password: made, run: async () => {
        if (!email) throw bad(tr('Chýba adresa.'));
        if (seen.has(email)) throw bad(tr('Adresa je v súbore viackrát.'));
        seen.add(email);
        if (taken.has(email)) throw bad(tr('Táto adresa už na serveri existuje.'));
        const cos = get('cos'); const cls = cos ? classes.find((k) => plainText(k.name) === plainText(cos)) : null;
        if (cos && !cls) throw bad(tr`Trieda služieb „${cos.slice(0, 60)}“ na serveri neexistuje.`);
        return this.edits.prepare({ kind: 'create', email, displayName: get('name'), cosId: cls?.id ?? '', password: given || made, mustChange: r.mustChange === true });
      } };
    });
  }

  async apply(planId: string): Promise<BulkStatus> {
    const st = this.status;
    if (!st || st.planId !== planId || st.phase !== 'ready' || Date.now() - this.at > LIFE) throw new AppFault('NO_PLAN', tr('Kontrola dávky vypršala. Spustite ju znova.'));
    const todo = this.work.filter((w) => w.ready);
    if (!todo.length) throw bad(tr('Nie je čo zmeniť.'));
    return this.edits.exclusive(async () => {
      this.stopping = false; st.phase = 'running'; st.done = 0; st.total = todo.length;
      let refused = 0;
      for (const w of todo) {
        if (!st.stopped && this.stopping) st.stopped = tr('Dávku ste zastavili.');
        if (st.stopped) { w.item.state = 'stopped'; continue; }
        try {
          const e = await this.edits.perform(w.ready!);
          w.item.state = e.state === 'done' ? 'done' : e.state === 'failed' ? 'failed' : 'unsure'; w.item.note = e.note ?? '';
          if (w.item.state === 'unsure') st.stopped = tr('Pri poslednom konte nie je výsledok istý, preto sa dávka zastavila.');
        } catch (e) {
          w.item.state = 'failed'; w.item.note = textOf(e);
          if (fatal(e)) st.stopped = textOf(e);
        }
        refused = w.item.state === 'failed' ? refused + 1 : 0;
        if (!st.stopped && refused >= 3) st.stopped = tr('Server odmietol tri kontá za sebou, preto sa dávka zastavila.');
        w.ready = null; st.done++;
      }
      st.phase = 'finished';
      return this.get()!;
    });
  }

  /** Heslá, ktoré vymyslel program. Držia sa len v pamäti, kým sa dávka nezavrie. */
  passwords(): { text: string; count: number } {
    const p = this.secrets();
    if (!p.length) throw bad(tr('Nie sú žiadne nové heslá.'));
    return { count: p.length, text: `\uFEFF${[tr('"adresa";"heslo"'), ...p.map((w) => `${cell(w.item.target)};${cell(w.password!)}`)].join('\r\n')}\r\n` };
  }
}
