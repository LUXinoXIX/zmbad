/**
 * Zmeny na serveri. Postup je vždy rovnaký: plán (teraz → po zmene) → potvrdenie správcom →
 * kontrola, že sa konto medzitým nezmenilo → zápis do denníka → zmena → overenie na serveri.
 */
import { randomUUID } from 'node:crypto';
import { bytes, STATUS } from '../shared/format';
import type { ChangeRequest, EditAttr, JournalEntry, Plan, PlanRow } from '../shared/types';
import { AppFault } from './errors';
import type { Journal, UndoRequest } from './journal';
import type { SoapClient } from './soap';
import { EDIT_ATTRS, list, type Fresh, type Zimbra } from './zimbra';

interface Step { call: string; fields: Record<string, string>; attrs?: Record<string, string> }
interface Ready {
  plan: Plan; at: number; base: Fresh | null; steps: Step[]; undo?: UndoRequest; undoOf?: string;
  verify: (f: Fresh) => boolean;
}
const PLAN_LIFE = 10 * 60_000;
const LABEL: Record<EditAttr, string> = {
  displayName: 'Zobrazované meno', zimbraCOSId: 'Trieda služieb', zimbraMailQuota: 'Kvóta', zimbraAccountStatus: 'Stav', zimbraPasswordMustChange: 'Zmeniť heslo pri prihlásení',
};
const SETTABLE = ['active', 'locked', 'closed', 'maintenance', 'pending'];
const bad = (m: string) => new AppFault('BAD_INPUT', m);
const str = (v: unknown): string => { if (typeof v !== 'string' || v.length > 1000) throw bad('Neplatná hodnota.'); return v; };

export class Edits {
  private ready: Ready | null = null;
  private busy = false;
  constructor(private readonly soap: SoapClient, private readonly zimbra: Zimbra, private readonly journal: Journal, private readonly who: { server: string; admin: string }) {}

  async plan(c: ChangeRequest, undoOf?: string): Promise<Plan> {
    if (!this.soap.editsAllowed()) throw new AppFault('EDITS_OFF', 'Úpravy sú vypnuté. Zapnite ich a skúste to znova.');
    this.ready = null;
    const r = await this.build(c);
    if (undoOf) r.undoOf = undoOf;
    this.ready = r;
    return r.plan;
  }

  async planUndo(entryId: string): Promise<Plan> {
    const e = this.journal.get(entryId, this.who.server);
    if (!e?.undo || !e.canUndo) throw new AppFault('NO_UNDO', 'Táto zmena sa nedá vrátiť späť.');
    const p = await this.plan(e.undo, entryId);
    const r = this.ready!;
    const same = (a: PlanRow[], b: PlanRow[]) => a.every((x) => b.some((y) => y.label === x.label && y.after === x.before));
    if (!same(p.rows, e.rows)) p.warnings.unshift('Od tejto zmeny sa konto menilo aj inak. Skontrolujte, či sú hodnoty po vrátení správne.');
    p.title = `Vrátiť späť: ${e.title}`;
    r.plan = p;
    return p;
  }

  private async account(id: string): Promise<Fresh> {
    const f = await this.zimbra.fresh(str(id));
    if (f.isSystem) throw new AppFault('PROTECTED', 'Systémové kontá Zimbry program nemení.');
    return f;
  }

  private async email(v: string, what = 'Adresa'): Promise<string> {
    const e = str(v).trim().toLowerCase();
    const m = /^([a-z0-9_](?:[a-z0-9._+-]{0,62}[a-z0-9_])?)@([a-z0-9.-]+)$/.exec(e);
    if (!m || m[1]!.includes('..')) throw bad(`${what} nie je správna. Použite písmená bez diakritiky, číslice, bodku, pomlčku alebo podčiarkovník.`);
    if (!(await this.zimbra.editOptions()).domains.includes(m[2]!)) throw bad(`Doména ${m[2]} na serveri neexistuje.`);
    return e;
  }

  private password(v: string): string {
    const p = str(v);
    if (p.length < 8) throw bad('Heslo musí mať aspoň 8 znakov.');
    return p;
  }

  private make(title: string, target: string, rows: PlanRow[], steps: Step[], base: Fresh | null, verify: Ready['verify'], warnings: string[] = [], undo?: UndoRequest): Ready {
    return { plan: { planId: randomUUID(), title, target, rows, warnings, canUndo: !!undo }, at: Date.now(), base, steps, verify, ...(undo ? { undo } : {}) };
  }

  private async build(c: ChangeRequest): Promise<Ready> {
    switch (c.kind) {
      case 'modify': return this.modify(c.id, c.attrs);
      case 'password': {
        const f = await this.account(c.id);
        if (this.zimbra.isOwn(f)) throw new AppFault('PROTECTED', 'Heslo konta, ktorým ste prihlásený, zmeňte v pôvodnej správe Zimbry.');
        const p = this.password(c.password);
        const must = c.mustChange === true ? 'TRUE' : 'FALSE';
        return this.make('Nové heslo', f.email, [{ label: 'Heslo', before: 'doterajšie', after: 'nové (nezapisuje sa)' }, { label: LABEL.zimbraPasswordMustChange, before: this.show('zimbraPasswordMustChange', f.own.zimbraPasswordMustChange), after: this.show('zimbraPasswordMustChange', must) }],
          [{ call: 'SetPassword', fields: { id: f.id, newPassword: p } }, ...(must !== (f.own.zimbraPasswordMustChange || 'FALSE') ? [{ call: 'ModifyAccount', fields: { id: f.id }, attrs: { zimbraPasswordMustChange: must } }] : [])],
          f, (x) => (x.own.zimbraPasswordMustChange || 'FALSE') === must,
          ['Používateľ sa bude musieť znova prihlásiť vo všetkých zariadeniach a poštových programoch.', ...(p.length < 12 ? ['Heslo je krátke. Odporúčame aspoň 12 znakov.'] : [])]);
      }
      case 'aliasAdd': {
        const f = await this.account(c.id); const a = await this.email(c.alias);
        if (a === f.email || f.aliases.includes(a)) throw bad('Toto konto už túto adresu má.');
        return this.make('Pridať ďalšiu adresu', f.email, [{ label: 'Ďalšia adresa', before: 'nie je', after: a }], [{ call: 'AddAccountAlias', fields: { id: f.id, alias: a } }], f, (x) => x.aliases.includes(a), [], { kind: 'aliasRemove', id: f.id, alias: a });
      }
      case 'aliasRemove': {
        const f = await this.account(c.id); const a = str(c.alias);
        if (!f.aliases.includes(a)) throw bad('Toto konto už túto adresu nemá.');
        return this.make('Odobrať ďalšiu adresu', f.email, [{ label: 'Ďalšia adresa', before: a, after: 'nie je' }], [{ call: 'RemoveAccountAlias', fields: { id: f.id, alias: a } }], f, (x) => !x.aliases.includes(a), ['Pošta na túto adresu sa bude vracať odosielateľovi.'], { kind: 'aliasAdd', id: f.id, alias: a });
      }
      case 'rename': return this.rename(c);
      case 'create': {
        const e = await this.email(c.email); const p = this.password(c.password); const name = this.name(c.displayName);
        await this.checkCos(str(c.cosId));
        const must = c.mustChange === true ? 'TRUE' : 'FALSE';
        const a: Record<string, string> = { zimbraPasswordMustChange: must, ...(name ? { displayName: name } : {}), ...(c.cosId ? { zimbraCOSId: c.cosId } : {}) };
        return this.make('Nové konto', e, [
          { label: 'Adresa', before: '', after: e }, { label: LABEL.displayName, before: '', after: this.show('displayName', name) },
          { label: LABEL.zimbraCOSId, before: '', after: await this.cosName(c.cosId) }, { label: LABEL.zimbraPasswordMustChange, before: '', after: this.show('zimbraPasswordMustChange', must) },
        ], [{ call: 'CreateAccount', fields: { name: e, password: p }, attrs: a }], null, (x) => x.email === e, p.length < 12 ? ['Heslo je krátke. Odporúčame aspoň 12 znakov.'] : []);
      }
      default: throw bad('Neznáma zmena.');
    }
  }

  private name(v: string): string {
    const n = str(v).trim();
    if (n.length > 200) throw bad('Meno je príliš dlhé.');
    return n;
  }
  private async checkCos(id: string) {
    if (id && !(await this.zimbra.editOptions()).classes.some((k) => k.id === id)) throw bad('Trieda služieb na serveri neexistuje.');
  }
  private async cosName(id: string): Promise<string> {
    return id ? ((await this.zimbra.editOptions()).classes.find((k) => k.id === id)?.name ?? 'neznáma') : 'predvolená pre doménu';
  }
  private show(k: EditAttr, v: string): string {
    if (k === 'displayName') return v || 'prázdne';
    if (k === 'zimbraMailQuota') return v === '' ? 'podľa triedy' : v === '0' ? 'bez obmedzenia' : bytes(Number(v));
    if (k === 'zimbraAccountStatus') return STATUS[v as keyof typeof STATUS] ?? v;
    return v === 'TRUE' ? 'áno' : 'nie';
  }

  private async modify(id: string, wanted: Partial<Record<EditAttr, string>>): Promise<Ready> {
    const f = await this.account(id);
    if (typeof wanted !== 'object' || !wanted || Object.keys(wanted).some((k) => !EDIT_ATTRS.includes(k as EditAttr))) throw bad('Neznáma vlastnosť konta.');
    const set: Partial<Record<EditAttr, string>> = {};
    const rows: PlanRow[] = []; const warnings: string[] = [];
    for (const k of EDIT_ATTRS) {
      if (wanted[k] === undefined) continue;
      let v = str(wanted[k]);
      if (k === 'displayName') v = this.name(v);
      const norm = (x: string) => (k === 'zimbraPasswordMustChange' ? x || 'FALSE' : x);
      if (norm(v) === norm(f.own[k])) continue;
      if (k === 'zimbraCOSId') await this.checkCos(v);
      if (k === 'zimbraMailQuota' && !/^(\d{1,15})?$/.test(v)) throw bad('Kvóta musí byť číslo.');
      if (k === 'zimbraPasswordMustChange' && !/^(TRUE|FALSE|)$/.test(v)) throw bad('Neplatná hodnota.');
      if (k === 'zimbraAccountStatus') {
        if (!SETTABLE.includes(v)) throw bad('Tento stav sa nedá nastaviť.');
        if (this.zimbra.isOwn(f)) throw new AppFault('PROTECTED', 'Stav konta, ktorým ste prihlásený, sa v programe meniť nedá. Mohli by ste sa zamknúť.');
        if (v === 'locked') warnings.push('Používateľ sa neprihlási. Nová pošta bude do schránky chodiť ďalej.');
        if (v === 'closed') warnings.push('Používateľ sa neprihlási a nová pošta sa bude vracať odosielateľom.');
        if (v === 'maintenance') warnings.push('Používateľ sa neprihlási. Nová pošta počká na serveri.');
        if (v === 'pending') warnings.push('Používateľ sa neprihlási a nová pošta sa bude vracať odosielateľom.');
        if (f.isAdmin && v !== 'active') warnings.push('Toto konto má práva správcu.');
      }
      set[k] = v;
      const cos = k === 'zimbraCOSId';
      rows.push({ label: LABEL[k], before: cos ? await this.cosName(f.own[k]) : this.show(k, f.own[k]), after: cos ? await this.cosName(v) : this.show(k, v) });
    }
    if (!rows.length) throw bad('Nič sa nezmenilo.');
    if (set.zimbraMailQuota && set.zimbraMailQuota !== '0') {
      const used = (await this.zimbra.accounts()).find((a) => a.id === f.id)?.usedBytes;
      if (used && used >= Number(set.zimbraMailQuota)) warnings.push(`V schránke je už ${bytes(used)}, viac ako nová kvóta. Nová pošta sa prestane prijímať.`);
    }
    if (set.zimbraCOSId !== undefined && f.own.zimbraMailQuota !== '' && set.zimbraMailQuota === undefined) warnings.push('Konto má vlastnú kvótu, zmena triedy ju neovplyvní.');
    const undoAttrs = Object.fromEntries(Object.keys(set).map((k) => [k, f.own[k as EditAttr]]));
    // Uzamknutie po zlých heslách nastavuje len server, preto sa odomknutie nedá vrátiť.
    const undo = set.zimbraAccountStatus !== undefined && !SETTABLE.includes(f.own.zimbraAccountStatus) ? undefined : { kind: 'modify' as const, id: f.id, attrs: undoAttrs };
    const only = rows.length === 1 ? rows[0]!.label : 'Úprava konta';
    return this.make(only, f.email, rows, [{ call: 'ModifyAccount', fields: { id: f.id }, attrs: set as Record<string, string> }], f,
      (x) => (Object.keys(set) as EditAttr[]).every((k) => (k === 'zimbraPasswordMustChange' ? (x.own[k] || 'FALSE') === (set[k] || 'FALSE') : x.own[k] === set[k])), warnings, undo);
  }

  private async rename(c: Extract<ChangeRequest, { kind: 'rename' }>): Promise<Ready> {
    const f = await this.account(c.id);
    if (this.zimbra.isOwn(f)) throw new AppFault('PROTECTED', 'Konto, ktorým ste prihlásený, sa v programe premenovať nedá.');
    const e = await this.email(c.email);
    if (e === f.email) throw bad('Nová adresa je rovnaká ako doterajšia.');
    const drop = c.alias === 'drop' && f.aliases.includes(e);
    if (f.aliases.includes(e) && !drop) throw bad('Túto adresu má konto ako ďalšiu adresu. Najprv ju odoberte.');
    const keep = c.alias === 'keep';
    const rows: PlanRow[] = [{ label: 'Hlavná adresa', before: f.email, after: e }];
    if (keep) rows.push({ label: 'Ďalšia adresa', before: 'nie je', after: f.email });
    if (drop) rows.push({ label: 'Ďalšia adresa', before: e, after: 'nie je' });
    const steps: Step[] = [
      ...(drop ? [{ call: 'RemoveAccountAlias', fields: { id: f.id, alias: e } }] : []),
      { call: 'RenameAccount', fields: { id: f.id, newName: e } },
      ...(keep ? [{ call: 'AddAccountAlias', fields: { id: f.id, alias: f.email } }] : []),
    ];
    return this.make('Premenovanie konta', f.email, rows, steps, f, (x) => x.email === e && (!keep || x.aliases.includes(f.email)),
      ['Používateľ sa bude prihlasovať novou adresou a v telefóne a poštových programoch si ju musí zmeniť.', ...(keep ? [] : ['Pošta na doterajšiu adresu sa bude vracať odosielateľovi.'])],
      { kind: 'rename', id: f.id, email: f.email, alias: keep ? 'drop' : 'none' });
  }

  async apply(planId: string): Promise<JournalEntry> {
    const r = this.ready;
    if (!r || r.plan.planId !== planId || Date.now() - r.at > PLAN_LIFE) throw new AppFault('NO_PLAN', 'Kontrola zmeny vypršala. Otvorte ju znova.');
    if (this.busy) throw new AppFault('BUSY', 'Predchádzajúca zmena ešte prebieha.');
    if (!this.soap.editsAllowed()) throw new AppFault('EDITS_OFF', 'Úpravy sa medzitým vypli. Zapnite ich a skúste to znova.');
    this.busy = true;
    this.ready = null;
    try {
      if (r.base) {
        const now = await this.zimbra.fresh(r.base.id);
        const key = (f: Fresh) => JSON.stringify([f.email, [...f.aliases].sort(), EDIT_ATTRS.map((k) => f.own[k])]);
        if (key(now) !== key(r.base)) throw new AppFault('CONFLICT', 'Konto sa medzitým zmenilo inde. Nič sa neuložilo, otvorte zmenu znova.');
      }
      const id = this.journal.start({ ...this.who, title: r.plan.title, target: r.plan.target, rows: r.plan.rows, ...(r.undo ? { undo: r.undo } : {}), ...(r.undoOf ? { undoOf: r.undoOf } : {}) });
      let target = r.base?.id ?? '';
      let done = 0;
      let failure: AppFault | null = null;
      try {
        for (const s of r.steps) {
          const reply = await this.soap.write(s.call, s.fields, s.attrs);
          if (s.call === 'CreateAccount') target = String(list(reply.account)[0]?.id ?? '');
          done++;
        }
      } catch (e) { failure = e instanceof AppFault ? e : new AppFault('UNKNOWN', 'Nastala neočakávaná chyba programu.'); }

      let state: JournalEntry['state'] = 'done'; let note: string | undefined;
      let ok: boolean | null = null;
      if (target) { try { ok = r.verify(await this.zimbra.fresh(target)); } catch { ok = null; } }
      if (failure) {
        // Odmietnutie od servera znamená, že krok neprebehol. Pri výpadku spojenia to isté nie je.
        const refused = /^(account|service)\./.test(failure.code) || /^(EDITS_OFF|NOT_ALLOWED|CERT_UNTRUSTED)$/.test(failure.code);
        if (!refused && ok && r.plan.title !== 'Nové heslo') note = 'Spojenie vypadlo, ale zmena sa na serveri uložila.';
        else if (refused && done === 0) { state = 'failed'; note = failure.message; }
        else { state = 'unsure'; note = `${failure.message} ${done ? 'Časť zmeny sa už vykonala.' : 'Zmena mohla prebehnúť.'} Skontrolujte konto.`; }
      } else if (ok !== true) { state = 'unsure'; note = ok === false ? 'Server zmenu prijal, ale konto má inú hodnotu. Skontrolujte ho.' : 'Zmena sa odoslala, ale výsledok sa nepodarilo overiť. Skontrolujte konto.'; }
      this.journal.end(id, state, note);
      if (target) await this.zimbra.refreshRow(target).catch(() => undefined);
      return this.journal.list(this.who.server).find((e) => e.id === id)!;
    } finally { this.busy = false; }
  }
}
