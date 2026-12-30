/** Domény, triedy služieb, globálne nastavenia a zimlety. Chyba tu zasiahne všetkých, preto má každá zmena vysvetlený dosah. */
import { isMulti, seconds, durationText, settingsOf, type Setting, type SettingsOf } from '../shared/settings';
import type { ChangeRequest, Entity, PlanRow } from '../shared/types';
import { bad, REASON, str, type Edits, type Ready } from './edits';
import { AppFault } from './errors';
import type { UndoRequest } from './journal';
import type { SoapClient } from './soap';
import type { Zimbra } from './zimbra';
import { locale, tr } from '../shared/i18n';

type Of<K extends ChangeRequest['kind']> = Extract<ChangeRequest, { kind: K }>;
const GB = 1024 ** 3; const MB = 1024 ** 2;
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const WHAT: Record<SettingsOf, string> = { domain: tr('Nastavenie domény'), cos: tr('Nastavenie triedy'), config: tr('Globálne nastavenie') };
const nf = new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 });
const konta = (n: number | null) => (n === null ? tr('neznámy počet kont') : `${n} ${n === 1 ? tr('konto') : n > 1 && n < 5 ? tr('kontá') : tr('kont')}`);

/** Rovnaká hodnota zapísaná inak (30d a 2592000s) nie je zmena. */
function same(s: Setting, a: string, b: string): boolean {
  if (s.kind === 'days' || s.kind === 'duration') { const x = seconds(a); return a === b || (x !== null && x === seconds(b)); }
  if (s.kind === 'bool') return (a || '') === (b || '');
  return a === b;
}

export class ServerAdmin {
  constructor(private readonly edits: Edits, private readonly soap: SoapClient, private readonly zimbra: Zimbra) {}

  async build(c: ChangeRequest): Promise<Ready> {
    switch (c.kind) {
      case 'settings': return this.settings(c);
      case 'domainCreate': return this.domainCreate(c);
      case 'domainDelete': return this.domainDelete(c);
      case 'cosCreate': return this.cosCreate(c);
      case 'cosRename': return this.cosRename(c);
      case 'cosDelete': return this.cosDelete(c);
      case 'zimlet': return this.zimlet(c);
      default: throw bad(tr('Neznáma zmena.'));
    }
  }
  private ready(title: string, target: string, rows: PlanRow[], run: () => Promise<unknown>, check: () => Promise<boolean>, warnings: string[], undo?: UndoRequest, conflict?: () => Promise<boolean>): Ready {
    const r = this.edits.make(title, target, rows, [{ exec: run }], null, () => false, warnings, undo);
    r.check = check;
    if (conflict) r.conflict = conflict;
    return r;
  }
  private async one(of: SettingsOf, id: string): Promise<Entity> {
    const s = await this.zimbra.settings();
    const e = of === 'config' ? s.config : (of === 'domain' ? s.domains : of === 'cos' ? s.classes : []).find((x) => x.id === id);
    if (!e) throw new AppFault('GONE', of === 'domain' ? tr('Doména na serveri už neexistuje.') : tr('Trieda služieb na serveri už neexistuje.'));
    return e;
  }
  private typed(v: unknown, name: string) { if (str(v).trim().toLowerCase() !== name.toLowerCase()) throw bad(tr('Prepísaný názov sa nezhoduje.')); }

  private async show(s: Setting, v: string): Promise<string> {
    if (s.kind === 'cos') return v ? (await this.zimbra.editOptions()).classes.find((k) => k.id === v)?.name ?? tr('neznáma') : 'default';
    if (s.kind === 'enum') return s.options!.find(([k]) => k === v)?.[1] ?? (v || tr('nenastavené'));
    if (s.kind === 'bool') return v === 'TRUE' ? tr('áno') : v === 'FALSE' ? tr('nie') : tr('nenastavené');
    if (v === '') return isMulti(s.kind) ? tr('žiadne') : tr('nenastavené');
    if (s.zero && (v === '0' || seconds(v) === 0)) return s.zero;
    if (s.kind === 'mb') return `${nf.format(Number(v) / MB)} MB`;
    if (s.kind === 'gb') return `${nf.format(Number(v) / GB)} GB`;
    return s.kind === 'days' || s.kind === 'duration' ? durationText(v) : v;
  }
  private clean(s: Setting, raw: string): string {
    const v = str(raw).trim(); const no = (m: string) => bad(`${s.label}: ${m}`);
    switch (s.kind) {
      case 'bool': if (!/^(TRUE|FALSE)$/.test(v)) throw no(tr('neplatná hodnota.')); return v;
      case 'enum': if (!s.options!.some(([k]) => k === v)) throw no(tr('neplatná hodnota.')); return v;
      case 'cos': return v;
      case 'int': {
        if (v === '' && s.attr === 'zimbraDomainMaxAccounts') return v;
        if (!/^\d{1,9}$/.test(v)) throw no(tr('zadajte celé číslo.'));
        const n = Number(v); if (n < (s.min ?? 0) || n > (s.max ?? 1e9)) throw no(tr`povolené je ${s.min ?? 0} až ${s.max ?? '1 000 000 000'}.`);
        return String(n);
      }
      case 'mb': case 'gb': if (!/^\d{1,16}$/.test(v)) throw no(tr('neplatná veľkosť.')); if (s.kind === 'mb' && v !== '0' && Number(v) < MB) throw no(tr('najmenej 1 MB.')); if (v === '0' && !s.zero) throw no(tr('nula nie je povolená.')); return v;
      case 'days': case 'duration': {
        const n = seconds(v); if (n === null) throw no(tr('neplatné trvanie.'));
        if (n === 0 && !s.zero) throw no(tr('nula nie je povolená.'));
        if (s.min && n > 0 && n < s.min * 86_400) throw no(tr`najmenej ${s.min} dní.`);
        return v;
      }
      case 'list': case 'rbl': {
        const a = [...new Set(v.toLowerCase().split(/[\s,;]+/).filter(Boolean))].sort();
        if (a.length > 200) throw no(tr('príliš veľa hodnôt.'));
        for (const x of a) if (s.attr === 'zimbraMtaBlockedExtension' ? !/^[a-z0-9]{1,20}$/.test(x) : !HOST.test(x)) throw no(tr`„${x.slice(0, 60)}“ nie je správne.`);
        return a.join('\n');
      }
      case 'text': if (v.length > (s.max ?? 256)) throw no(tr('text je príliš dlhý.')); if (/Hostname$/.test(s.attr) && v && !HOST.test(v.toLowerCase())) throw no(tr('zadajte len názov servera, napríklad mail.firma.sk.')); return v;
      default: if (v.length > 1024) throw no(tr('text je príliš dlhý.')); return v;
    }
  }

  private async settings(c: Of<'settings'>): Promise<Ready> {
    const of = str(c.of) as SettingsOf; const e = await this.one(of, str(c.id));
    if (e.alias) throw bad(tr('Zástupná doména nemá vlastné nastavenia.'));
    const all = settingsOf(of);
    if (typeof c.attrs !== 'object' || !c.attrs || Object.keys(c.attrs).some((k) => !all.some((s) => s.attr === k))) throw bad(tr('Neznáme nastavenie.'));
    const set: Record<string, string> = {}; const rows: PlanRow[] = []; const warnings: string[] = [];
    for (const s of all) {
      if (c.attrs[s.attr] === undefined || same(s, str(c.attrs[s.attr]).trim(), e.values[s.attr]!)) continue;
      const v = this.clean(s, c.attrs[s.attr]!); const old = e.values[s.attr]!;
      if (same(s, v, old)) continue;
      if (s.kind === 'cos' && v && !(await this.zimbra.editOptions()).classes.some((k) => k.id === v)) throw bad(tr('Trieda služieb na serveri neexistuje.'));
      if (s.attr === 'zimbraDomainStatus' && e.protected && v !== 'active') throw new AppFault('PROTECTED', tr('V tejto doméne je konto, ktorým ste prihlásený. Stav sa meniť nedá, mohli by ste sa zamknúť.'));
      set[s.attr] = v; rows.push({ label: s.label, before: await this.show(s, old), after: await this.show(s, v) });
      const loosens = v === '' || (s.zero !== undefined && (v === '0' || seconds(v) === 0)) || (s.attr === 'zimbraDomainStatus' && v === 'active');
      if (s.risk && !loosens) warnings.push(s.risk);
    }
    if (!rows.length) throw bad(tr('Nič sa nezmenilo.'));
    const now = (k: string) => set[k] ?? e.values[k] ?? '';
    if (of === 'config' && Number(now('zimbraSpamKillPercent')) <= Number(now('zimbraSpamTagPercent')) && (set.zimbraSpamKillPercent ?? set.zimbraSpamTagPercent) !== undefined) throw bad(tr('Hranica na zahodenie musí byť vyššia ako hranica na označenie spamu.'));
    if (of === 'cos') {
      if (set.zimbraPasswordMinLength !== undefined && Number(set.zimbraPasswordMinLength) < 8) warnings.push(tr('Heslá kratšie ako 8 znakov sa dajú ľahko uhádnuť.'));
      if (Object.keys(set).some((k) => /^zimbraPasswordMin/.test(k))) { warnings.push(tr('Nové pravidlá platia pri najbližšej zmene hesla, doterajšie heslá ostanú platné.')); if (['UpperCase', 'LowerCase', 'Numeric', 'Punctuation'].reduce((n, k) => n + Number(now(`zimbraPasswordMin${k}Chars`) || 0), 0) > Number(now('zimbraPasswordMinLength') || 0)) throw bad(tr('Povinných znakov je viac ako najmenšia dĺžka hesla.')); }
    }
    warnings.unshift(of === 'config' ? tr('Zmena platí pre celý server.') : of === 'cos' ? tr`Zmena platí pre všetky kontá s touto triedou (priamo ju má ${konta(e.accounts)}), okrem tých, ktoré majú vlastnú hodnotu.` : tr`Zmena platí pre celú doménu (${konta(e.accounts)}).`);
    if (of === 'config') { warnings.push(tr('Server zmenu zvyčajne prevezme do niekoľkých minút a dotknuté služby pri tom sám reštartuje. Ak sa neprejaví, treba službu reštartovať na serveri.')); rows.push({ label: REASON, before: '', after: this.edits.reason(c.reason) }); }
    const undo: UndoRequest = { kind: 'settings', of, id: e.id, attrs: Object.fromEntries(Object.keys(set).map((k) => [k, e.values[k]!])) };
    // Hodnotu, ktorá predtým nebola nastavená, formulár zapísať nevie, preto sa taká zmena vrátiť nedá.
    const canUndo = Object.keys(set).every((k) => { try { this.clean(all.find((s) => s.attr === k)!, e.values[k]!); return true; } catch { return false; } });
    return this.ready(WHAT[of], e.name, rows, async () => {
      const out: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(set)) { const s = all.find((x) => x.attr === k)!; const a = isMulti(s.kind) ? v.split('\n').filter(Boolean) : [v]; out[k] = s.kind === 'rbl' ? [...(await this.zimbra.otherRestrictions()), ...a.map((x) => `reject_rbl_client ${x}`)] : a; }
      await this.soap.settings(of, e.id, out);
    }, async () => { const n = await this.one(of, e.id); return all.every((s) => set[s.attr] === undefined || same(s, n.values[s.attr]!, set[s.attr]!)); }, warnings, canUndo ? undo : undefined,
    async () => { const n = await this.one(of, e.id); return JSON.stringify(n.values) !== JSON.stringify(e.values); });
  }

  private async domainCreate(c: Of<'domainCreate'>): Promise<Ready> {
    const name = str(c.name).trim().toLowerCase(); const cos = str(c.cosId);
    if (!HOST.test(name)) throw bad(tr('Názov domény nie je správny. Príklad: firma.sk'));
    const s = await this.zimbra.settings();
    if (s.domains.some((d) => d.name === name)) throw bad(tr('Táto doména už na serveri existuje.'));
    const k = s.classes.find((x) => x.id === cos);
    if (cos && !k) throw bad(tr('Trieda služieb na serveri neexistuje.'));
    return this.ready(tr('Nová doména'), name, [{ label: tr('Doména'), before: '', after: name }, { label: tr('Predvolená trieda služieb'), before: '', after: k?.name ?? 'default' }], () => this.soap.domain({ create: name, cosId: cos }), async () => (await this.zimbra.settings()).domains.some((d) => d.name === name),
      [tr('Aby na doménu chodila pošta, treba u správcu domény nastaviť záznam MX na tento server. Odporúčame aj SPF a DKIM; kľúč DKIM sa vytvára priamo na serveri.')]);
  }
  private async domainDelete(c: Of<'domainDelete'>): Promise<Ready> {
    const e = await this.one('domain', str(c.id)); const why = this.edits.reason(c.reason); this.typed(c.typed, e.name);
    if (e.protected) throw new AppFault('PROTECTED', tr('V tejto doméne je konto, ktorým ste prihlásený.'));
    if (e.accounts === null) throw bad(tr('Nepodarilo sa overiť, či je doména prázdna.'));
    const used = [...await this.zimbra.addresses(true)].filter((a) => a.endsWith(`@${e.name}`));
    if (used.length) throw bad(tr`Doména nie je prázdna, je v nej ${used.length} adries (${used.slice(0, 3).join(', ')}${used.length > 3 ? '…' : ''}). Zmazať sa dá len prázdna.`);
    return this.ready(tr('Zmazanie domény'), e.name, [{ label: tr('Doména'), before: e.name, after: tr('zmazaná') }, { label: REASON, before: '', after: why }], () => this.soap.domain({ remove: e.id }), async () => !(await this.zimbra.settings()).domains.some((d) => d.id === e.id), [tr('Pošta na adresy v tejto doméne sa bude vracať. Zmazanie sa nedá vrátiť späť, doménu treba založiť a nastaviť znova.')]);
  }

  private cosLabel(v: unknown, s: Entity[]): string {
    const n = str(v).trim().toLowerCase();
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,62}$/u.test(n)) throw bad(tr('Názov triedy môže mať písmená, číslice, medzeru, bodku, pomlčku a podčiarkovník.'));
    if (s.some((x) => x.name.toLowerCase() === n)) throw bad(tr('Trieda s týmto názvom už existuje.'));
    return n;
  }
  private async cosCreate(c: Of<'cosCreate'>): Promise<Ready> {
    const all = (await this.zimbra.settings()).classes; const from = all.find((x) => x.id === str(c.from)); const n = this.cosLabel(c.name, all);
    if (!from) throw bad(tr('Vyberte triedu, z ktorej sa má vychádzať.'));
    return this.ready(tr('Nová trieda služieb'), n, [{ label: tr('Názov'), before: '', after: n }, { label: tr('Nastavenia ako'), before: '', after: from.name }], () => this.soap.cos({ copy: from.id, name: n }), async () => (await this.zimbra.settings()).classes.some((x) => x.name.toLowerCase() === n), []);
  }
  private async cosRename(c: Of<'cosRename'>): Promise<Ready> {
    const all = (await this.zimbra.settings()).classes; const e = await this.one('cos', str(c.id)); const n = this.cosLabel(c.name, all);
    if (e.protected) throw new AppFault('PROTECTED', tr('Základnú triedu Zimbra premenovať nedovolí.'));
    return this.ready(tr('Premenovanie triedy'), e.name, [{ label: tr('Názov'), before: e.name, after: n }], () => this.soap.cos({ rename: e.id, name: n }), async () => (await this.one('cos', e.id)).name.toLowerCase() === n, [tr('Kontá ostanú v tej istej triede.')], { kind: 'cosRename', id: e.id, name: e.name });
  }
  private async cosDelete(c: Of<'cosDelete'>): Promise<Ready> {
    const s = await this.zimbra.settings(); const e = await this.one('cos', str(c.id)); const why = this.edits.reason(c.reason); this.typed(c.typed, e.name);
    if (e.protected) throw new AppFault('PROTECTED', tr('Základná trieda sa zmazať nedá.'));
    if (e.accounts === null) throw bad(tr('Nepodarilo sa overiť, či triedu niekto používa.'));
    if (e.accounts) throw bad(tr`Triedu používa ${konta(e.accounts)}. Najprv im nastavte inú, napríklad hromadnou zmenou.`);
    const d = s.domains.filter((x) => x.values.zimbraDomainDefaultCOSId === e.id);
    if (d.length) throw bad(tr`Trieda je predvolená pre doménu ${d.map((x) => x.name).join(', ')}. Najprv jej nastavte inú.`);
    return this.ready(tr('Zmazanie triedy'), e.name, [{ label: tr('Trieda služieb'), before: e.name, after: tr('zmazaná') }, { label: REASON, before: '', after: why }], () => this.soap.cos({ remove: e.id }), async () => !(await this.zimbra.settings()).classes.some((x) => x.id === e.id), [tr('Zmazanie sa nedá vrátiť späť.')]);
  }
  private async zimlet(c: Of<'zimlet'>): Promise<Ready> {
    const n = str(c.name); const on = c.on === true; const get = async () => (await this.zimbra.zimlets()).find((x) => x.name === n); const z = await get();
    if (!z) throw bad(tr('Zimlet na serveri neexistuje.'));
    if (z.system) throw new AppFault('PROTECTED', tr('Rozšírenie pôvodnej správy Zimbry program nemení.'));
    if (z.on === on) throw bad(tr('Nič sa nezmenilo.'));
    const t = (x: boolean) => (x ? tr('zapnutý') : tr('vypnutý'));
    return this.ready(tr('Zimlet'), n, [{ label: tr('Stav'), before: t(z.on), after: t(on) }], () => this.soap.zimlet(n, on), async () => (await get())?.on === on, [tr('Zmena platí pre celý server. Používatelia ju uvidia po novom prihlásení do webmailu.')], { kind: 'zimlet', name: n, on: !on });
  }
}
