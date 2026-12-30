/**
 * Zmeny na serveri. Postup je vždy rovnaký: plán (teraz → po zmene) → potvrdenie správcom →
 * kontrola, že sa konto medzitým nezmenilo → zápis do denníka → zmena → overenie na serveri.
 */
import { randomUUID } from 'node:crypto';
import { bytes, STATUS } from '../shared/format';
import type { ChangeRequest, EditAttr, JournalEntry, Plan, PlanRow } from '../shared/types';
import { AppFault } from './errors';
import type { Journal, UndoRequest } from './journal';
import { Objects } from './objects';
import { ServerAdmin } from './serveradmin';
import type { SoapClient } from './soap';
import { EDIT_ATTRS, ldapTime, list, type Fresh, type Zimbra } from './zimbra';
import { lang, locale, tr } from '../shared/i18n';

type Step = { call: string; fields: Record<string, string>; attrs?: Record<string, string> } | { exec: () => Promise<unknown> };
export interface Ready {
  plan: Plan; at: number; base: Fresh | null; steps: Step[]; undo?: UndoRequest; undoOf?: string;
  verify: (f: Fresh) => boolean;
  /** Po zmene konto na serveri nemá existovať. */
  gone?: boolean;
  /** Zmeny mimo konta (schránka, zoznam, zdroj): vlastné overenie. Text = zmena platí, ale treba niečo dodať. */
  check?: () => Promise<boolean | string>;
  /** Zmenilo sa medzitým niečo na serveri? Pri kontách to rieši base. */
  conflict?: () => Promise<boolean>;
}
const PLAN_LIFE = 10 * 60_000;
const LABEL: Record<EditAttr, string> = {
  displayName: tr('Zobrazované meno'), zimbraCOSId: tr('Trieda služieb'), zimbraMailQuota: tr('Kvóta'), zimbraAccountStatus: tr('Stav'), zimbraPasswordMustChange: tr('Zmeniť heslo pri prihlásení'),
  zimbraPrefMailForwardingAddress: tr('Presmerovanie'), zimbraMailForwardingAddress: tr('Skryté presmerovanie'), zimbraPrefMailLocalDeliveryDisabled: tr('Kópia v schránke'), zimbraFeatureMailForwardingEnabled: tr('Vlastné presmerovanie používateľa'),
  zimbraPrefOutOfOfficeReplyEnabled: tr('Automatická odpoveď'), zimbraPrefOutOfOfficeFromDate: tr('Odpoveď platí od'), zimbraPrefOutOfOfficeUntilDate: tr('Odpoveď platí do'), zimbraPrefOutOfOfficeReply: tr('Text odpovede'), zimbraImapEnabled: 'IMAP', zimbraPop3Enabled: 'POP3',
  givenName: tr('Krstné meno'), sn: tr('Priezvisko'), title: tr('Funkcia'), company: tr('Firma'), ou: tr('Oddelenie'), telephoneNumber: tr('Telefón'), mobile: tr('Mobil'), physicalDeliveryOfficeName: tr('Kancelária'), street: tr('Ulica'), l: tr('Mesto'), postalCode: tr('PSČ'), zimbraNotes: tr('Poznámka správcu'),
  zimbraPrefCalendarAutoAddInvites: tr('Pozvánky pridať do kalendára'), zimbraPrefCalendarAllowForwardedInvite: tr('Preposlané pozvánky pridať do kalendára'), zimbraPrefCalendarSendInviteDeniedAutoReply: tr('Oznámiť odosielateľovi, že pozývať nesmie'), zimbraPrefCalendarFirstDayOfWeek: tr('Týždeň začína'), zimbraPrefCalendarWorkingHours: tr('Pracovný čas'), zimbraPrefCalendarForwardInvitesTo: tr('Kópia pozvánok na'),
  zimbraFeatureCalendarEnabled: tr('Kalendár'), zimbraFeatureContactsEnabled: tr('Kontakty'), zimbraFeatureTasksEnabled: tr('Úlohy'), zimbraFeatureBriefcasesEnabled: tr('Aktovka'), zimbraFeatureSharingEnabled: tr('Zdieľanie'), zimbraFeatureFiltersEnabled: tr('Filtre'), zimbraFeatureOutOfOfficeReplyEnabled: tr('Nastaviť automatickú odpoveď'), zimbraFeatureSignaturesEnabled: tr('Podpisy'), zimbraFeatureIdentitiesEnabled: tr('Viac odosielateľov'), zimbraFeatureReadReceiptsEnabled: tr('Potvrdenia o prečítaní'), zimbraFeatureGalEnabled: tr('Adresár firmy'), zimbraFeatureChangePasswordEnabled: tr('Zmeniť si heslo'), zimbraFeatureImportFolderEnabled: tr('Import'), zimbraFeatureExportFolderEnabled: tr('Export'), zimbraFeatureOptionsEnabled: tr('Nastavenia webmailu'),
  zimbraDumpsterEnabled: tr('Uchovávať zmazané správy'),
};
/** Prázdna hodnota znamená „nie“; ostatné prepínače sa pri prázdnej hodnote preberajú z triedy. */
const PLAIN_FLAGS: readonly EditAttr[] = ['zimbraPasswordMustChange', 'zimbraPrefMailLocalDeliveryDisabled', 'zimbraPrefOutOfOfficeReplyEnabled'];
const CLASS_FLAGS: readonly EditAttr[] = EDIT_ATTRS.filter((k) => /^zimbraFeature/.test(k) || ['zimbraImapEnabled', 'zimbraPop3Enabled', 'zimbraDumpsterEnabled', 'zimbraPrefCalendarAutoAddInvites', 'zimbraPrefCalendarAllowForwardedInvite', 'zimbraPrefCalendarSendInviteDeniedAutoReply'].includes(k));
const TEXTS: readonly EditAttr[] = ['givenName', 'sn', 'title', 'company', 'ou', 'telephoneNumber', 'mobile', 'physicalDeliveryOfficeName', 'street', 'l', 'postalCode', 'zimbraNotes'];
const DAYS = [tr('nedeľa'), tr('pondelok'), tr('utorok'), tr('streda'), tr('štvrtok'), tr('piatok'), tr('sobota')];
const FORWARDS: readonly EditAttr[] = ['zimbraPrefMailForwardingAddress', 'zimbraMailForwardingAddress'];
const ADDRESSES: readonly EditAttr[] = [...FORWARDS, 'zimbraPrefCalendarForwardInvitesTo'];
const norm = (k: EditAttr, v: string) => (PLAIN_FLAGS.includes(k) ? v || 'FALSE' : TEXTS.includes(k) ? v.trim() : ADDRESSES.includes(k) ? v.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).sort().join(',') : k === 'zimbraPrefOutOfOfficeReply' ? v.replace(/\r\n?/g, '\n').trim() : /Date$/.test(k) ? v.replace(/\.\d+Z$/, 'Z') : v);
/** Pevné označenie „všetci prihlásení“ v Zimbre. */
export const EVERYONE = '00000000-0000-0000-0000-000000000000';
export const permText = (p: string) => (p.includes('a') ? tr('úplná správa') : p.includes('w') ? tr('úpravy') : p.includes('r') ? tr('len čítanie') : p.includes('f') ? tr('len voľno/obsadené') : tr('bez práv'));
export const granteeName = (g: { gt: string; name: string }) => (g.gt === 'all' ? tr('všetkých vo firme') : g.gt === 'pub' ? tr('verejnosť') : g.name || tr('zmazané konto'));
export const REASON = tr('Dôvod');
const SETTABLE = ['active', 'locked', 'closed', 'maintenance', 'pending'];
export const bad = (m: string) => new AppFault('BAD_INPUT', m);
export const str = (v: unknown): string => { if (typeof v !== 'string' || v.length > 8192) throw bad(tr('Neplatná hodnota.')); return v; };

export class Edits {
  private ready: Ready | null = null;
  private busy = false;
  private readonly objects: Objects;
  private readonly admin: ServerAdmin;
  constructor(private readonly soap: SoapClient, private readonly zimbra: Zimbra, private readonly journal: Journal, private readonly who: { server: string; admin: string }) { this.objects = new Objects(this, soap, zimbra); this.admin = new ServerAdmin(this, soap, zimbra); }

  get running(): boolean { return this.busy; }
  /** Pripraví zmenu bez toho, aby nahradila tú, ktorá čaká na potvrdenie. Používajú ju hromadné zmeny. */
  prepare(c: ChangeRequest): Promise<Ready> { return this.build(c); }
  /** Kým beží dávka, iná zmena sa nespustí. */
  async exclusive<T>(run: () => Promise<T>): Promise<T> {
    if (this.busy) throw new AppFault('BUSY', tr('Predchádzajúca zmena ešte prebieha.'));
    this.busy = true;
    this.ready = null;
    try { return await run(); } finally { this.busy = false; }
  }

  async plan(c: ChangeRequest, undoOf?: string): Promise<Plan> {
    if (!this.soap.editsAllowed()) throw new AppFault('EDITS_OFF', tr('Úpravy sú vypnuté. Zapnite ich a skúste to znova.'));
    this.ready = null;
    const r = await this.build(c);
    if (undoOf) r.undoOf = undoOf;
    this.ready = r;
    return r.plan;
  }

  async planUndo(entryId: string): Promise<Plan> {
    const e = this.journal.get(entryId, this.who.server);
    if (!e?.undo || !e.canUndo) throw new AppFault('NO_UNDO', tr('Táto zmena sa nedá vrátiť späť.'));
    const p = await this.plan(e.undo.kind === 'modify' || e.undo.kind === 'settings' ? { ...e.undo, reason: tr('Vrátenie zmeny späť') } : e.undo, entryId);
    const r = this.ready!;
    const same = (a: PlanRow[], b: PlanRow[]) => a.every((x) => x.label === REASON || b.some((y) => y.label === x.label && y.after === x.before));
    // Názvy a hodnoty sú v denníku v jazyku, v ktorom zmena vznikla; v inom sa porovnať nedajú.
    if ((e.lang ?? 'sk') !== lang()) p.warnings.unshift(tr('Zmena je v denníku zapísaná v inom jazyku, preto program nevie porovnať, či sa údaje odvtedy nezmenili. Skontrolujte hodnoty po vrátení.'));
    else if (!same(p.rows, e.rows)) p.warnings.unshift(tr('Od tejto zmeny sa údaje menili aj inak. Skontrolujte, či sú hodnoty po vrátení správne.'));
    p.title = tr`Vrátiť späť: ${e.title}`;
    r.plan = p;
    return p;
  }

  private async account(id: string): Promise<Fresh> {
    const f = await this.zimbra.fresh(str(id));
    if (f.isSystem) throw new AppFault('PROTECTED', tr('Systémové kontá Zimbry program nemení.'));
    return f;
  }

  async email(v: string, what = tr('Adresa')): Promise<string> {
    const e = str(v).trim().toLowerCase();
    const m = /^([a-z0-9_](?:[a-z0-9._+-]{0,62}[a-z0-9_])?)@([a-z0-9.-]+)$/.exec(e);
    if (!m || m[1]!.includes('..')) throw bad(tr`${what} nie je správna. Použite písmená bez diakritiky, číslice, bodku, pomlčku alebo podčiarkovník.`);
    if (!(await this.zimbra.editOptions()).domains.includes(m[2]!)) throw bad(tr`Doména ${m[2]} na serveri neexistuje.`);
    return e;
  }

  private password(v: string): string {
    const p = str(v);
    if (p.length < 8) throw bad(tr('Heslo musí mať aspoň 8 znakov.'));
    return p;
  }

  make(title: string, target: string, rows: PlanRow[], steps: Step[], base: Fresh | null, verify: Ready['verify'], warnings: string[] = [], undo?: UndoRequest): Ready {
    return { plan: { planId: randomUUID(), title, target, rows, warnings, canUndo: !!undo }, at: Date.now(), base, steps, verify, ...(undo ? { undo } : {}) };
  }

  private async build(c: ChangeRequest): Promise<Ready> {
    switch (c.kind) {
      case 'modify': return this.modify(c.id, c.attrs, c.reason);
      case 'share': return this.share(c);
      case 'delete': {
        const f = await this.account(c.id); const why = this.reason(c.reason);
        if (this.zimbra.isOwn(f) || f.isAdmin) throw new AppFault('PROTECTED', tr('Konto s právami správcu sa v programe zmazať nedá.'));
        if (f.own.zimbraAccountStatus !== 'closed') throw bad(tr('Zmazať sa dá len zatvorené konto. Najprv ho zatvorte.'));
        if (str(c.typed).trim().toLowerCase() !== f.email.toLowerCase()) throw bad(tr('Prepísaná adresa sa nezhoduje s adresou konta.'));
        const r = this.make(tr('Zmazanie konta'), f.email, [{ label: tr('Konto'), before: f.email, after: tr('natrvalo zmazané') }, { label: REASON, before: '', after: why }], [{ call: 'DeleteAccount', fields: { id: f.id } }], f, () => false, [tr('Zmazanie sa nedá vrátiť späť. Pošta, kalendáre, kontakty aj súbory sa odstránia natrvalo.')]);
        r.gone = true;
        return r;
      }
      case 'password': {
        const f = await this.account(c.id);
        if (this.zimbra.isOwn(f)) throw new AppFault('PROTECTED', tr('Heslo konta, ktorým ste prihlásený, zmeňte v pôvodnej správe Zimbry.'));
        const p = this.password(c.password);
        const must = c.mustChange === true ? 'TRUE' : 'FALSE';
        return this.make(tr('Nové heslo'), f.email, [{ label: tr('Heslo'), before: tr('doterajšie'), after: tr('nové (nezapisuje sa)') }, { label: LABEL.zimbraPasswordMustChange, before: this.show('zimbraPasswordMustChange', f.own.zimbraPasswordMustChange), after: this.show('zimbraPasswordMustChange', must) }],
          [{ call: 'SetPassword', fields: { id: f.id, newPassword: p } }, ...(must !== (f.own.zimbraPasswordMustChange || 'FALSE') ? [{ call: 'ModifyAccount', fields: { id: f.id }, attrs: { zimbraPasswordMustChange: must } }] : [])],
          f, (x) => (x.own.zimbraPasswordMustChange || 'FALSE') === must,
          [tr('Používateľ sa bude musieť znova prihlásiť vo všetkých zariadeniach a poštových programoch.'), ...(p.length < 12 ? [tr('Heslo je krátke. Odporúčame aspoň 12 znakov.')] : [])]);
      }
      case 'logoutAll': {
        const f = await this.account(c.id);
        if (this.zimbra.isOwn(f)) throw new AppFault('PROTECTED', tr('Týmto kontom ste prihlásený, odhlásili by ste aj seba.'));
        const next = f.tokenValue + 1;
        return this.make(tr('Odhlásenie zo všetkých zariadení'), f.email, [{ label: tr('Prihlásenia do webmailu'), before: tr('platné'), after: tr('zrušené') }], [{ call: 'ModifyAccount', fields: { id: f.id }, attrs: { zimbraAuthTokenValidityValue: String(next) } }], f, (x) => x.tokenValue === next,
          [tr('Používateľ sa vo webmaile bude musieť prihlásiť znova. Neuložená rozpísaná správa sa môže stratiť.'), tr('Poštové programy a telefóny, ktoré majú heslo uložené, sa prihlásia znova samy. Pri podozrení na zneužitie konta nastavte aj nové heslo.')]);
      }
      case 'aliasAdd': {
        const f = await this.account(c.id); const a = await this.email(c.alias);
        if (a === f.email || f.aliases.includes(a)) throw bad(tr('Toto konto už túto adresu má.'));
        return this.make(tr('Pridať ďalšiu adresu'), f.email, [{ label: tr('Ďalšia adresa'), before: tr('nie je'), after: a }], [{ call: 'AddAccountAlias', fields: { id: f.id, alias: a } }], f, (x) => x.aliases.includes(a), [], { kind: 'aliasRemove', id: f.id, alias: a });
      }
      case 'aliasRemove': {
        const f = await this.account(c.id); const a = str(c.alias);
        if (!f.aliases.includes(a)) throw bad(tr('Toto konto už túto adresu nemá.'));
        return this.make(tr('Odobrať ďalšiu adresu'), f.email, [{ label: tr('Ďalšia adresa'), before: a, after: tr('nie je') }], [{ call: 'RemoveAccountAlias', fields: { id: f.id, alias: a } }], f, (x) => !x.aliases.includes(a), [tr('Pošta na túto adresu sa bude vracať odosielateľovi.')], { kind: 'aliasAdd', id: f.id, alias: a });
      }
      case 'rename': return this.rename(c);
      case 'create': {
        const e = await this.email(c.email); const p = this.password(c.password); const name = this.name(c.displayName);
        await this.checkCos(str(c.cosId));
        const must = c.mustChange === true ? 'TRUE' : 'FALSE';
        const a: Record<string, string> = { zimbraPasswordMustChange: must, ...(name ? { displayName: name } : {}), ...(c.cosId ? { zimbraCOSId: c.cosId } : {}) };
        return this.make(tr('Nové konto'), e, [
          { label: tr('Adresa'), before: '', after: e }, { label: LABEL.displayName, before: '', after: this.show('displayName', name) },
          { label: LABEL.zimbraCOSId, before: '', after: await this.cosName(c.cosId) }, { label: LABEL.zimbraPasswordMustChange, before: '', after: this.show('zimbraPasswordMustChange', must) },
        ], [{ call: 'CreateAccount', fields: { name: e, password: p }, attrs: a }], null, (x) => x.email === e, p.length < 12 ? [tr('Heslo je krátke. Odporúčame aspoň 12 znakov.')] : []);
      }
      case 'settings': case 'domainCreate': case 'domainDelete': case 'cosCreate': case 'cosRename': case 'cosDelete': case 'zimlet': return this.admin.build(c);
      default: return this.objects.build(c);
    }
  }

  reason(v: unknown): string {
    const r = str(v ?? '').trim();
    if (r.length < 3) throw bad(tr('Napíšte dôvod. Zapíše sa do denníka.'));
    if (r.length > 300) throw bad(tr('Dôvod je príliš dlhý.'));
    return r;
  }
  name(v: string): string {
    const n = str(v).trim();
    if (n.length > 200) throw bad(tr('Meno je príliš dlhé.'));
    return n;
  }
  private async checkCos(id: string) {
    if (id && !(await this.zimbra.editOptions()).classes.some((k) => k.id === id)) throw bad(tr('Trieda služieb na serveri neexistuje.'));
  }
  private async cosName(id: string): Promise<string> {
    return id ? ((await this.zimbra.editOptions()).classes.find((k) => k.id === id)?.name ?? tr('neznáma')) : tr('predvolená pre doménu');
  }
  private show(k: EditAttr, v: string): string {
    if (k === 'displayName') return v || tr('prázdne');
    if (k === 'zimbraMailQuota') return v === '' ? tr('podľa triedy') : v === '0' ? tr('bez obmedzenia') : bytes(Number(v));
    if (k === 'zimbraAccountStatus') return STATUS[v as keyof typeof STATUS] ?? v;
    if (TEXTS.includes(k)) return v || tr('prázdne');
    if (k === 'zimbraPrefCalendarFirstDayOfWeek') return v === '' ? tr('podľa triedy') : DAYS[Number(v)] ?? v;
    if (k === 'zimbraPrefCalendarWorkingHours') return v === '' ? tr('podľa triedy') : v.split(',').map((d) => d.split(':')).filter((d) => d[1] === 'Y').map((d) => `${DAYS[Number(d[0]) - 1]} ${d[2]!.slice(0, 2)}:${d[2]!.slice(2)}–${d[3]!.slice(0, 2)}:${d[3]!.slice(2)}`).join('\n') || tr('žiadny pracovný deň');
    if (ADDRESSES.includes(k)) return v ? v.split(',').map((x) => x.trim()).join('\n') : tr('nie je');
    if (k === 'zimbraPrefMailLocalDeliveryDisabled') return v === 'TRUE' ? tr('neostáva') : tr('ostáva');
    if (k === 'zimbraPrefOutOfOfficeReply') return v || tr('prázdny');
    if (/Date$/.test(k)) { const t = ldapTime(v); return t === null ? tr('bez obmedzenia') : new Date(t).toLocaleDateString(locale()); }
    if (CLASS_FLAGS.includes(k)) return v === '' ? tr('podľa triedy') : v === 'TRUE' ? tr('povolené') : tr('vypnuté');
    if (k === 'zimbraPrefOutOfOfficeReplyEnabled') return v === 'TRUE' ? tr('zapnutá') : tr('vypnutá');
    return v === 'TRUE' ? tr('áno') : tr('nie');
  }

  private async modify(id: string, wanted: Partial<Record<EditAttr, string>>, why?: string): Promise<Ready> {
    const f = await this.account(id);
    if (typeof wanted !== 'object' || !wanted || Object.keys(wanted).some((k) => !EDIT_ATTRS.includes(k as EditAttr))) throw bad(tr('Neznáma vlastnosť konta.'));
    const set: Partial<Record<EditAttr, string>> = {};
    const rows: PlanRow[] = []; const warnings: string[] = [];
    for (const k of EDIT_ATTRS) {
      if (wanted[k] === undefined) continue;
      let v = str(wanted[k]);
      if (k === 'displayName') v = this.name(v);
      if (norm(k, v) === norm(k, f.own[k])) continue;
      if (k !== 'displayName') v = norm(k, v);
      if (k === 'zimbraCOSId') await this.checkCos(v);
      if (k === 'zimbraMailQuota' && !/^(\d{1,15})?$/.test(v)) throw bad(tr('Kvóta musí byť číslo.'));
      if (PLAIN_FLAGS.includes(k) && !/^(TRUE|FALSE)$/.test(v)) throw bad(tr('Neplatná hodnota.'));
      if (CLASS_FLAGS.includes(k) && !/^(TRUE|FALSE|)$/.test(v)) throw bad(tr('Neplatná hodnota.'));
      if (/Date$/.test(k) && v && ldapTime(v) === null) throw bad(tr('Dátum nie je správny.'));
      if (TEXTS.includes(k) && v.length > (k === 'zimbraNotes' ? 1024 : 256)) throw bad(tr`${LABEL[k]}: text je príliš dlhý.`);
      if (k === 'sn' && !v) throw bad(tr('Priezvisko nemôže byť prázdne.'));
      if (k === 'zimbraPrefCalendarFirstDayOfWeek' && !/^[0-6]?$/.test(v)) throw bad(tr('Neplatný deň.'));
      if (k === 'zimbraPrefCalendarWorkingHours' && v) {
        const d = v.split(',').map((x) => /^([1-7]):[YN]:([01]\d|2[0-3])([0-5]\d):([01]\d|2[0-3])([0-5]\d)$/.exec(x));
        if (d.length !== 7 || d.some((x) => !x) || new Set(d.map((x) => x![1])).size !== 7) throw bad(tr('Pracovný čas nie je správny.'));
        if (d.some((x) => `${x![2]}${x![3]}` >= `${x![4]}${x![5]}`)) throw bad(tr('Pracovný čas sa musí končiť neskôr, ako začína.'));
      }
      if (/^zimbraFeature/.test(k) && v === 'FALSE' && k !== 'zimbraFeatureMailForwardingEnabled' && !warnings.some((x) => x.startsWith(tr('Vypnuté funkcie')))) warnings.push(tr('Vypnuté funkcie používateľ vo webmaile neuvidí. Jeho údaje v nich ostanú.'));
      if (k === 'zimbraDumpsterEnabled' && v === 'TRUE') warnings.push(tr('Obnoviť sa budú dať len správy zmazané po tejto zmene.'));
      if (k === 'zimbraDumpsterEnabled' && v === 'FALSE') warnings.push(tr('Správy zmazané po tejto zmene sa už nebudú dať obnoviť.'));
      if (ADDRESSES.includes(k)) {
        const to = v ? v.split(',') : [];
        if (to.length > 20) throw bad(tr('Presmerovaní je príliš veľa.'));
        for (const x of to) {
          if (!/^[a-z0-9._%+'=-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(x)) throw bad(tr`Adresa ${x} nie je správna.`);
          if (x === f.email || f.aliases.includes(x)) throw bad(tr('Konto sa nedá presmerovať samo na seba.'));
        }
        const before = norm(k, f.own[k]).split(',');
        const fresh = to.filter((x) => !before.includes(x));
        const out: string[] = [];
        for (const x of fresh) if (await this.zimbra.isExternal(x)) out.push(x);
        if (out.length) warnings.push(tr`Pošta bude odchádzať mimo firmy: ${out.join(', ')}.`);
        if (k === 'zimbraMailForwardingAddress' && fresh.length) warnings.push(tr('Používateľ toto presmerovanie neuvidí. Použite ho len vtedy, ak to pravidlá firmy dovoľujú.'));
      }
      if (k === 'zimbraAccountStatus') {
        if (!SETTABLE.includes(v)) throw bad(tr('Tento stav sa nedá nastaviť.'));
        if (this.zimbra.isOwn(f)) throw new AppFault('PROTECTED', tr('Stav konta, ktorým ste prihlásený, sa v programe meniť nedá. Mohli by ste sa zamknúť.'));
        if (v === 'locked') warnings.push(tr('Používateľ sa neprihlási. Nová pošta bude do schránky chodiť ďalej.'));
        if (v === 'closed') warnings.push(tr('Používateľ sa neprihlási a nová pošta sa bude vracať odosielateľom.'));
        if (v === 'maintenance') warnings.push(tr('Používateľ sa neprihlási. Nová pošta počká na serveri.'));
        if (v === 'pending') warnings.push(tr('Používateľ sa neprihlási a nová pošta sa bude vracať odosielateľom.'));
        if (f.isAdmin && v !== 'active') warnings.push(tr('Toto konto má práva správcu.'));
      }
      set[k] = v;
      const cos = k === 'zimbraCOSId';
      rows.push({ label: LABEL[k], before: cos ? await this.cosName(f.own[k]) : this.show(k, f.own[k]), after: cos ? await this.cosName(v) : this.show(k, v) });
    }
    if (!rows.length) throw bad(tr('Nič sa nezmenilo.'));
    if (set.zimbraMailQuota && set.zimbraMailQuota !== '0') {
      const used = (await this.zimbra.accounts()).find((a) => a.id === f.id)?.usedBytes;
      if (used && used >= Number(set.zimbraMailQuota)) warnings.push(tr`V schránke je už ${bytes(used)}, viac ako nová kvóta. Nová pošta sa prestane prijímať.`);
    }
    if (set.zimbraCOSId !== undefined && f.own.zimbraMailQuota !== '' && set.zimbraMailQuota === undefined) warnings.push(tr('Konto má vlastnú kvótu, zmena triedy ju neovplyvní.'));
    const after = (k: EditAttr) => norm(k, set[k] ?? f.own[k]);
    if ((['zimbraPrefMailLocalDeliveryDisabled', ...FORWARDS] as EditAttr[]).some((k) => set[k] !== undefined) && after('zimbraPrefMailLocalDeliveryDisabled') === 'TRUE') {
      if (!FORWARDS.some((k) => after(k))) throw bad(tr('Bez presmerovania musí kópia ostať v schránke, inak by sa pošta stratila.'));
      if (set.zimbraPrefMailLocalDeliveryDisabled !== undefined) warnings.push(tr('V schránke neostane kópia. Ak presmerovanie zlyhá, správy sa môžu stratiť.'));
    }
    if (after('zimbraPrefOutOfOfficeReplyEnabled') === 'TRUE' && (set.zimbraPrefOutOfOfficeReplyEnabled !== undefined || set.zimbraPrefOutOfOfficeReply !== undefined) && !after('zimbraPrefOutOfOfficeReply')) throw bad(tr('Napíšte text automatickej odpovede.'));
    const from = ldapTime(after('zimbraPrefOutOfOfficeFromDate')); const until = ldapTime(after('zimbraPrefOutOfOfficeUntilDate'));
    if ((set.zimbraPrefOutOfOfficeFromDate !== undefined || set.zimbraPrefOutOfOfficeUntilDate !== undefined) && from !== null && until !== null && until < from) throw bad(tr('Automatická odpoveď sa končí skôr, ako začína.'));
    if (set.zimbraMailForwardingAddress !== undefined) rows.push({ label: REASON, before: '', after: this.reason(why) });
    const undoAttrs = Object.fromEntries(Object.keys(set).map((k) => [k, f.own[k as EditAttr]]));
    // Uzamknutie po zlých heslách nastavuje len server, preto sa odomknutie nedá vrátiť.
    const undo = set.zimbraAccountStatus !== undefined && !SETTABLE.includes(f.own.zimbraAccountStatus) ? undefined : { kind: 'modify' as const, id: f.id, attrs: undoAttrs };
    const real = rows.filter((x) => x.label !== REASON);
    const only = real.length === 1 ? real[0]!.label : tr('Úprava konta');
    return this.make(only, f.email, rows, [{ call: 'ModifyAccount', fields: { id: f.id }, attrs: set as Record<string, string> }], f,
      (x) => (Object.keys(set) as EditAttr[]).every((k) => norm(k, x.own[k]) === norm(k, set[k]!)), warnings, undo);
  }

  private async share(c: Extract<ChangeRequest, { kind: 'share' }>): Promise<Ready> {
    const f = await this.account(c.id);
    const perm = str(c.perm); const folderId = str(c.folderId);
    if (perm && !/^r[widxapfc]{0,8}$/.test(perm)) throw bad(tr('Neplatné práva.'));
    const token = await this.soap.delegate(f.id);
    const find = async () => (await this.zimbra.shares(token)).folders.find((x) => x.id === folderId);
    const folder = await find();
    if (!folder) throw bad(tr('Priečinok sa v schránke nenašiel.'));
    const g = 'everyone' in c.grantee ? { zid: EVERYONE, gt: 'all', name: '' } : 'email' in c.grantee ? await this.zimbra.grantee(await this.email(c.grantee.email)) : { zid: str(c.grantee.zid), gt: str(c.grantee.gt), name: str(c.grantee.name) };
    if (g.zid === f.id) throw bad(tr('Priečinok sa nedá zdieľať s jeho vlastníkom.'));
    const now = folder.grants.find((x) => x.zid === g.zid);
    if ((now?.perm ?? '') === perm) throw bad(perm ? tr('Tieto práva už má.') : tr('Zdieľanie už neexistuje.'));
    // Nové verejné alebo hosťovské zdieľanie program nevytvára, len ho vie zrušiť.
    if (perm && !['usr', 'grp', 'all'].includes(g.gt)) throw bad(tr('Zdieľať mimo firmy sa v programe nedá.'));
    const who = granteeName(g);
    const r = this.make(perm ? (now ? tr('Zmena práv zdieľania') : tr('Zdieľanie priečinka')) : tr('Zrušenie zdieľania'), f.email, [{ label: tr`${folder.path} pre ${who}`, before: now ? permText(now.perm) : tr('nezdieľa sa'), after: perm ? permText(perm) : tr('nezdieľa sa') }], [], f, () => false,
      g.gt === 'all' && perm ? [tr('Priečinok uvidí každý, kto má na serveri konto.')] : [],
      ['usr', 'grp', 'all'].includes(g.gt) ? { kind: 'share', id: f.id, folderId, grantee: g, perm: now?.perm ?? '' } : undefined);
    r.steps = [{ exec: () => this.soap.share(token, folderId, g, perm) }];
    r.check = async () => ((await find())?.grants.find((x) => x.zid === g.zid)?.perm ?? '') === perm;
    return r;
  }

  private async rename(c: Extract<ChangeRequest, { kind: 'rename' }>): Promise<Ready> {
    const f = await this.account(c.id);
    if (this.zimbra.isOwn(f)) throw new AppFault('PROTECTED', tr('Konto, ktorým ste prihlásený, sa v programe premenovať nedá.'));
    const e = await this.email(c.email);
    if (e === f.email) throw bad(tr('Nová adresa je rovnaká ako doterajšia.'));
    const drop = c.alias === 'drop' && f.aliases.includes(e);
    if (f.aliases.includes(e) && !drop) throw bad(tr('Túto adresu má konto ako ďalšiu adresu. Najprv ju odoberte.'));
    const keep = c.alias === 'keep';
    const rows: PlanRow[] = [{ label: tr('Hlavná adresa'), before: f.email, after: e }];
    if (keep) rows.push({ label: tr('Ďalšia adresa'), before: tr('nie je'), after: f.email });
    if (drop) rows.push({ label: tr('Ďalšia adresa'), before: e, after: tr('nie je') });
    const steps: Step[] = [
      ...(drop ? [{ call: 'RemoveAccountAlias', fields: { id: f.id, alias: e } }] : []),
      { call: 'RenameAccount', fields: { id: f.id, newName: e } },
      ...(keep ? [{ call: 'AddAccountAlias', fields: { id: f.id, alias: f.email } }] : []),
    ];
    return this.make(tr('Premenovanie konta'), f.email, rows, steps, f, (x) => x.email === e && (!keep || x.aliases.includes(f.email)),
      [tr('Používateľ sa bude prihlasovať novou adresou a v telefóne a poštových programoch si ju musí zmeniť.'), ...(keep ? [] : [tr('Pošta na doterajšiu adresu sa bude vracať odosielateľovi.')])],
      { kind: 'rename', id: f.id, email: f.email, alias: keep ? 'drop' : 'none' });
  }

  async apply(planId: string): Promise<JournalEntry> {
    const r = this.ready;
    if (!r || r.plan.planId !== planId || Date.now() - r.at > PLAN_LIFE) throw new AppFault('NO_PLAN', tr('Kontrola zmeny vypršala. Otvorte ju znova.'));
    return this.exclusive(() => this.perform(r));
  }

  /** Vykoná jednu pripravenú zmenu: kontrola konfliktu, denník, zmena, overenie. */
  async perform(r: Ready): Promise<JournalEntry> {
    if (!this.soap.editsAllowed()) throw new AppFault('EDITS_OFF', tr('Úpravy sa medzitým vypli. Zapnite ich a skúste to znova.'));
    {
      if (await r.conflict?.()) throw new AppFault('CONFLICT', tr('Údaje sa medzitým zmenili inde. Nič sa neuložilo, otvorte zmenu znova.'));
      if (r.base) {
        const now = await this.zimbra.fresh(r.base.id);
        const key = (f: Fresh) => JSON.stringify([f.email, [...f.aliases].sort(), EDIT_ATTRS.map((k) => f.own[k])]);
        if (key(now) !== key(r.base)) throw new AppFault('CONFLICT', tr('Konto sa medzitým zmenilo inde. Nič sa neuložilo, otvorte zmenu znova.'));
      }
      const id = this.journal.start({ ...this.who, title: r.plan.title, target: r.plan.target, rows: r.plan.rows, ...(r.undo ? { undo: r.undo } : {}), ...(r.undoOf ? { undoOf: r.undoOf } : {}) });
      let target = r.base?.id ?? '';
      let done = 0;
      let failure: AppFault | null = null;
      try {
        for (const s of r.steps) {
          if ('exec' in s) { await s.exec(); done++; continue; }
          const reply = await this.soap.write(s.call, s.fields, s.attrs);
          if (s.call === 'CreateAccount') target = String(list(reply.account)[0]?.id ?? '');
          done++;
        }
      } catch (e) { failure = e instanceof AppFault ? e : new AppFault('UNKNOWN', tr('Nastala neočakávaná chyba programu.')); }

      let state: JournalEntry['state'] = 'done'; let note: string | undefined;
      let ok: boolean | null = null;
      let extra = '';
      if (target || r.check) {
        try { const c = r.check ? await r.check() : null; if (typeof c === 'string') extra = c; ok = c !== null ? c !== false : r.verify(await this.zimbra.fresh(target)); } catch (e) {
          ok = r.gone && e instanceof AppFault && e.code === 'account.NO_SUCH_ACCOUNT' ? true : null;
        }
      }
      if (failure) {
        // Odmietnutie od servera znamená, že krok neprebehol. Pri výpadku spojenia to isté nie je.
        const refused = /^(account|service|mail)\./.test(failure.code) || /^(EDITS_OFF|NOT_ALLOWED|CERT_UNTRUSTED)$/.test(failure.code);
        if (!refused && ok && r.plan.title !== tr('Nové heslo')) note = tr('Spojenie vypadlo, ale zmena sa na serveri uložila.');
        else if (refused && done === 0) { state = 'failed'; note = failure.message; }
        else { state = 'unsure'; note = tr`${failure.message} ${done ? tr('Časť zmeny sa už vykonala.') : tr('Zmena mohla prebehnúť.')} Skontrolujte stav na serveri.`; }
      } else if (ok !== true) { state = 'unsure'; note = ok === false ? tr('Server zmenu prijal, ale hodnota na ňom je iná. Skontrolujte ju.') : tr('Zmena sa odoslala, ale výsledok sa nepodarilo overiť. Skontrolujte stav na serveri.'); }
      if (state === 'done' && extra) note = [note, extra].filter(Boolean).join(' ');
      this.zimbra.forgetAddresses(); this.zimbra.forgetClasses();
      this.journal.end(id, state, note);
      if (r.gone && ok) this.zimbra.dropRow(target);
      else if (target) await this.zimbra.refreshRow(target).catch(() => undefined);
      return this.journal.list(this.who.server).find((e) => e.id === id)!;
    }
  }
}
