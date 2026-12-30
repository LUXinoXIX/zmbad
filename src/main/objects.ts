/** Zmeny distribučných zoznamov, zasadačiek a zdrojov. Vykonáva ich Edits rovnakým postupom ako zmeny kont. */
import { randomInt } from 'node:crypto';
import { STATUS } from '../shared/format';
import type { ChangeRequest, ListAttr, PlanRow, Resource, ResourceAttr } from '../shared/types';
import { bad, EVERYONE, REASON, str, type Edits, type Ready } from './edits';
import { AppFault } from './errors';
import type { UndoRequest } from './journal';
import { LIST_WRITE_ATTRS, RESOURCE_WRITE_ATTRS, type SoapClient } from './soap';
import type { Zimbra } from './zimbra';
import { tr } from '../shared/i18n';

type Of<K extends ChangeRequest['kind']> = Extract<ChangeRequest, { kind: K }>;
const MAIL = /^[a-z0-9._%+'=&/-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z0-9-]{2,}$/;
const LIST_LABEL: Record<ListAttr, string> = { displayName: tr('Zobrazované meno'), zimbraHideInGal: tr('V adresári firmy'), zimbraMailStatus: tr('Príjem pošty') };
const RES_LABEL: Record<ResourceAttr, string> = {
  displayName: tr('Názov'), zimbraCalResType: tr('Druh'), zimbraAccountStatus: tr('Stav'), zimbraCalResLocationDisplayName: tr('Miesto'), zimbraCalResBuilding: tr('Budova'), zimbraCalResFloor: tr('Poschodie'), zimbraCalResRoom: tr('Miestnosť'), zimbraCalResCapacity: tr('Počet miest'),
  zimbraCalResContactName: tr('Zodpovedná osoba'), zimbraCalResContactEmail: tr('E-mail zodpovednej osoby'), zimbraCalResContactPhone: tr('Telefón zodpovednej osoby'),
  zimbraCalResAutoAcceptDecline: tr('Pozvánky vybavuje automaticky'), zimbraCalResAutoDeclineIfBusy: tr('Odmietne, ak je obsadené'), zimbraCalResAutoDeclineRecurring: tr('Odmietne opakované rezervácie'), zimbraPrefCalendarForwardInvitesTo: tr('Kópia pozvánok na'),
};
/** Hodnota, ktorú Zimbra použije, keď vlastnosť nie je nastavená. */
const RES_DEFAULT: Partial<Record<ResourceAttr, string>> = { zimbraCalResAutoAcceptDecline: 'TRUE', zimbraCalResAutoDeclineIfBusy: 'TRUE', zimbraCalResAutoDeclineRecurring: 'FALSE', zimbraAccountStatus: 'active' };
const RES_FLAGS: readonly ResourceAttr[] = ['zimbraCalResAutoAcceptDecline', 'zimbraCalResAutoDeclineIfBusy', 'zimbraCalResAutoDeclineRecurring'];
const MAX_MEMBERS = 1000;

const listNorm = (k: ListAttr, v: string) => (k === 'zimbraHideInGal' ? v || 'FALSE' : k === 'zimbraMailStatus' ? v || 'enabled' : v);
const listShow = (k: ListAttr, v: string) => (k === 'zimbraHideInGal' ? (v === 'TRUE' ? tr('skrytý') : tr('viditeľný')) : k === 'zimbraMailStatus' ? (v === 'disabled' ? tr('vypnutý') : tr('zapnutý')) : v || tr('prázdne'));
const resNorm = (k: ResourceAttr, v: string) => v || RES_DEFAULT[k] || '';
function resShow(k: ResourceAttr, v: string): string {
  if (k === 'zimbraCalResType') return v === 'Equipment' ? tr('zariadenie') : tr('miestnosť');
  if (k === 'zimbraAccountStatus') return STATUS[v as keyof typeof STATUS] ?? v;
  return RES_FLAGS.includes(k) ? (v === 'TRUE' ? tr('áno') : tr('nie')) : v.replace(/,/g, k === 'zimbraPrefCalendarForwardInvitesTo' ? '\n' : ',') || tr('prázdne');
}
const missing = (e: unknown, code: string) => e instanceof AppFault && e.code === code;
/** Heslo, ktoré nikto nepozná: zdroj sa neprihlasuje, len prijíma pozvánky. */
function secret(): string {
  const sets = ['abcdefghijkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '-_.!'];
  return Array.from({ length: 32 }, (_, i) => { const s = sets[i % sets.length]!; return s[randomInt(s.length)]; }).join('');
}
export const senderName = (g: { gt: string; name: string; zid: string }, listId?: string) => (g.gt === 'all' ? tr('všetci vo firme') : g.gt === 'pub' ? tr('ktokoľvek') : g.zid === listId ? tr('členovia zoznamu') : g.gt === 'dom' || g.gt === 'edom' ? tr`doména ${g.name || g.zid}` : g.name || (g.gt === 'gst' ? g.zid : tr('zmazané konto')));

export class Objects {
  constructor(private readonly edits: Edits, private readonly soap: SoapClient, private readonly zimbra: Zimbra) {}

  async build(c: ChangeRequest): Promise<Ready> {
    switch (c.kind) {
      case 'listCreate': return this.listCreate(c);
      case 'listModify': return this.listModify(c);
      case 'listRename': return this.listRename(c);
      case 'listMembers': return this.listMembers(c);
      case 'listAlias': return this.listAlias(c);
      case 'listSender': return this.listSender(c);
      case 'listDelete': return this.listDelete(c);
      case 'listOwner': return this.listOwner(c);
      case 'resourceRename': return this.resourceRename(c);
      case 'resourceCreate': return this.resourceCreate(c);
      case 'resourceModify': return this.resourceModify(c);
      case 'resourceDelete': return this.resourceDelete(c);
      default: throw bad(tr('Neznáma zmena.'));
    }
  }

  private ready(title: string, target: string, rows: PlanRow[], steps: Ready['steps'], check: NonNullable<Ready['check']>, o: { warnings?: string[]; undo?: UndoRequest; state?: () => Promise<unknown>; before?: unknown } = {}): Ready {
    const r = this.edits.make(title, target, rows, steps, null, () => false, o.warnings ?? [], o.undo);
    r.check = check;
    if (o.state) { const was = JSON.stringify(o.before); const now = o.state; r.conflict = async () => JSON.stringify(await now()) !== was; }
    return r;
  }
  private raw(id: unknown) { return this.zimbra.rawList('id', str(id)); }
  private typed(v: unknown, email: string) { if (str(v).trim().toLowerCase() !== email.toLowerCase()) throw bad(tr('Prepísaná adresa sa nezhoduje.')); }

  private async listCreate(c: Of<'listCreate'>): Promise<Ready> {
    const e = await this.edits.email(c.email); const name = this.edits.name(c.displayName);
    const rule = c.rule ? await this.rule(c.rule) : null;
    return this.ready(tr('Nový distribučný zoznam'), e, [{ label: tr('Adresa'), before: '', after: e }, { label: LIST_LABEL.displayName, before: '', after: name || tr('prázdne') }, ...(rule ? [{ label: tr('Členovia'), before: '', after: rule.text }] : [])],
      [{ call: 'CreateDistributionList', fields: { name: e, ...(rule ? { dynamic: '1' } : {}) }, attrs: { ...(name ? { displayName: name } : {}), ...(rule ? { memberURL: rule.url, zimbraIsACLGroup: 'FALSE' } : {}) } }],
      async () => (await this.zimbra.rawList('name', e)).row.email.toLowerCase() === e, { warnings: [tr('Do nového zoznamu smie písať ktokoľvek, aj zvonku. Obmedziť sa to dá v jeho detaile.')] });
  }

  /** Pravidlo členstva ako adresa LDAP. Zimbra ho vyhodnocuje sama, členovia sa menia bez zásahu správcu. */
  private async rule(r: NonNullable<Of<'listCreate'>['rule']>): Promise<{ url: string; text: string }> {
    const v = str(r.value).trim(); const o = await this.zimbra.editOptions();
    let base = ''; let extra = ''; let text = '';
    if (r.by === 'domain') { if (!o.domains.includes(v)) throw bad(tr('Doména na serveri neexistuje.')); base = `ou=people,${v.split('.').map((x) => `dc=${x}`).join(',')}`; text = tr`všetky aktívne kontá v doméne ${v}`; }
    else if (r.by === 'cos') { const k = o.classes.find((x) => x.id === v); if (!k) throw bad(tr('Trieda služieb na serveri neexistuje.')); extra = `(zimbraCOSId=${v})`; text = tr`všetky aktívne kontá s triedou ${k.name}`; }
    else if (r.by === 'ou') { if (!v || v.length > 100) throw bad(tr('Zadajte názov oddelenia.')); extra = `(ou=${v.replace(/[\\*()\0]/g, (c) => `\\${c.charCodeAt(0).toString(16).padStart(2, '0')}`)})`; text = tr`všetky aktívne kontá s oddelením ${v}`; }
    else throw bad(tr('Neplatné pravidlo.'));
    const enc = (s: string) => s.replace(/[^A-Za-z0-9()&|!=*.,_-]/gu, (c) => encodeURIComponent(c));
    return { text, url: `ldap:///${base}??sub?${enc(`(&(objectClass=zimbraAccount)(!(objectClass=zimbraCalendarResource))(!(zimbraIsSystemAccount=TRUE))(!(zimbraIsSystemResource=TRUE))(zimbraAccountStatus=active)${extra})`)}` };
  }

  private async listOwner(c: Of<'listOwner'>): Promise<Ready> {
    const l = await this.raw(c.id); const on = c.on === true; const w = c.who;
    if (typeof w !== 'object' || !w) throw bad(tr('Neplatná hodnota.'));
    const g = 'email' in w ? await this.zimbra.grantee(await this.edits.email(w.email)) : { zid: str(w.zid), gt: str(w.gt), name: str(w.name) };
    if (l.owners.some((x) => x.zid === g.zid) === on) throw bad(on ? tr('Toto konto už zoznam vlastní.') : tr('Toto konto už zoznam nevlastní.'));
    const show = (a: { name: string }[]) => a.map((x) => x.name || tr('zmazané konto')).join('\n') || tr('nikto');
    return this.ready(tr('Vlastník zoznamu'), l.row.email, [{ label: tr('Vlastníci'), before: show(l.owners), after: show(on ? [...l.owners, g] : l.owners.filter((x) => x.zid !== g.zid)) }], [{ exec: () => this.soap.sender(on ? 'Grant' : 'Revoke', l.row.id, g, 'ownDistList') }],
      async () => (await this.raw(c.id)).owners.some((x) => x.zid === g.zid) === on, { warnings: on ? [tr('Vlastník môže vo webmaile meniť členov aj nastavenia zoznamu a zoznam zmazať.')] : [], undo: { kind: 'listOwner', id: l.row.id, who: g, on: !on }, before: l.owners, state: async () => (await this.raw(c.id)).owners });
  }

  private async resourceRename(c: Of<'resourceRename'>): Promise<Ready> {
    const r = await this.zimbra.resource('id', str(c.id)); const e = await this.edits.email(c.email);
    if (e === r.email) throw bad(tr('Nová adresa je rovnaká ako doterajšia.'));
    return this.ready(tr('Premenovanie zdroja'), r.email, [{ label: tr('Adresa'), before: r.email, after: e }], [{ call: 'RenameCalendarResource', fields: { id: r.id, newName: e } }], async () => (await this.zimbra.resource('id', r.id)).email === e,
      { warnings: [tr('Pozvánky na doterajšiu adresu sa budú vracať. V existujúcich stretnutiach ostane stará adresa.')], undo: { kind: 'resourceRename', id: r.id, email: r.email }, before: r.email, state: async () => (await this.zimbra.resource('id', r.id)).email });
  }

  private async listModify(c: Of<'listModify'>): Promise<Ready> {
    const l = await this.raw(c.id);
    if (typeof c.attrs !== 'object' || !c.attrs || Object.keys(c.attrs).some((k) => !LIST_WRITE_ATTRS.includes(k as ListAttr))) throw bad(tr('Neznáma vlastnosť zoznamu.'));
    const set: Partial<Record<ListAttr, string>> = {}; const rows: PlanRow[] = [];
    for (const k of LIST_WRITE_ATTRS) {
      if (c.attrs[k] === undefined) continue;
      const v = k === 'displayName' ? this.edits.name(c.attrs[k]) : listNorm(k, str(c.attrs[k]));
      if (k === 'zimbraHideInGal' && !/^(TRUE|FALSE)$/.test(v)) throw bad(tr('Neplatná hodnota.'));
      if (k === 'zimbraMailStatus' && !/^(enabled|disabled)$/.test(v)) throw bad(tr('Neplatná hodnota.'));
      if (v === listNorm(k, l.own[k])) continue;
      set[k] = v; rows.push({ label: LIST_LABEL[k], before: listShow(k, l.own[k]), after: listShow(k, v) });
    }
    if (!rows.length) throw bad(tr('Nič sa nezmenilo.'));
    return this.ready(tr('Úprava zoznamu'), l.row.email, rows, [{ call: 'ModifyDistributionList', fields: { id: l.row.id }, attrs: set as Record<string, string> }],
      async () => { const n = await this.raw(c.id); return (Object.keys(set) as ListAttr[]).every((k) => listNorm(k, n.own[k]) === set[k]); },
      { warnings: set.zimbraMailStatus === 'disabled' ? [tr('Pošta poslaná na tento zoznam sa bude vracať odosielateľovi.')] : [], undo: { kind: 'listModify', id: l.row.id, attrs: Object.fromEntries(Object.keys(set).map((k) => [k, l.own[k as ListAttr]])) }, before: l.own, state: async () => (await this.raw(c.id)).own });
  }

  private async listRename(c: Of<'listRename'>): Promise<Ready> {
    const l = await this.raw(c.id); const e = await this.edits.email(c.email);
    if (e === l.row.email) throw bad(tr('Nová adresa je rovnaká ako doterajšia.'));
    if (l.aliases.includes(e)) throw bad(tr('Túto adresu má zoznam ako ďalšiu adresu. Najprv ju odoberte.'));
    return this.ready(tr('Premenovanie zoznamu'), l.row.email, [{ label: tr('Adresa'), before: l.row.email, after: e }], [{ call: 'RenameDistributionList', fields: { id: l.row.id, newName: e } }],
      async () => (await this.raw(c.id)).row.email === e, { warnings: [tr('Pošta na doterajšiu adresu sa bude vracať. Ak ju ľudia poznajú, pridajte ju potom ako ďalšiu adresu.')], undo: { kind: 'listRename', id: l.row.id, email: l.row.email }, before: l.row.email, state: async () => (await this.raw(c.id)).row.email });
  }

  private emails(v: unknown): string[] {
    if (!Array.isArray(v)) throw bad(tr('Neplatná hodnota.'));
    const out = [...new Set(v.map((x) => str(x).trim().toLowerCase()).filter(Boolean))];
    if (out.length > MAX_MEMBERS) throw bad(tr`Naraz sa dá zmeniť najviac ${MAX_MEMBERS} členov.`);
    return out;
  }
  private async listMembers(c: Of<'listMembers'>): Promise<Ready> {
    const l = await this.raw(c.id);
    if (l.byRule) throw bad(tr('Členov tohto zoznamu určuje pravidlo na serveri, ručne sa meniť nedajú.'));
    const now = new Map(l.members.map((m) => [m.toLowerCase(), m]));
    const wanted = this.emails(c.add);
    const wrong = wanted.filter((e) => !MAIL.test(e));
    if (wrong.length) throw bad(tr`Tieto adresy nie sú správne: ${wrong.slice(0, 5).join(', ')}${wrong.length > 5 ? tr` a ďalšie (${wrong.length - 5})` : ''}.`);
    if (wanted.some((e) => e === l.row.email.toLowerCase() || l.aliases.includes(e))) throw bad(tr('Zoznam nemôže byť členom sám seba.'));
    const add = wanted.filter((e) => !now.has(e));
    const remove = this.emails(c.remove).filter((e) => now.has(e)).map((e) => now.get(e)!);
    if (!add.length && !remove.length) throw bad(wanted.length ? tr('Všetky tieto adresy už v zozname sú.') : tr('Nič sa nezmenilo.'));
    const rows: PlanRow[] = [{ label: tr('Počet členov'), before: String(l.members.length), after: String(l.members.length + add.length - remove.length) }];
    if (add.length) rows.push({ label: tr('Pridať'), before: '', after: add.join('\n') });
    if (remove.length) rows.push({ label: tr('Odobrať'), before: remove.join('\n'), after: tr('nie sú v zozname') });
    const where = await this.zimbra.whereIs(add);
    const out = where.filter((m) => m.where === 'out').map((m) => m.email); const gone = where.filter((m) => m.where === 'missing').map((m) => m.email);
    const short = (a: string[]) => `${a.slice(0, 10).join(', ')}${a.length > 10 ? tr` a ďalšie (${a.length - 10})` : ''}`;
    const warnings = [
      ...(gone.length ? [tr`Tieto adresy na serveri neexistujú, pošta pre ne sa bude vracať: ${short(gone)}.`] : []),
      ...(out.length ? [tr`Adresy mimo firmy: ${short(out)}.`] : []),
      ...(wanted.length > add.length ? [tr`Vynechané adresy, ktoré už v zozname sú: ${wanted.length - add.length}.`] : []),
    ];
    return this.ready(tr('Členovia zoznamu'), l.row.email, rows, [
      ...(add.length ? [{ exec: () => this.soap.members('Add', l.row.id, add) }] : []), ...(remove.length ? [{ exec: () => this.soap.members('Remove', l.row.id, remove) }] : []),
    ], async () => {
      const after = new Set((await this.raw(c.id)).members.map((m) => m.toLowerCase()));
      const cut = new Set(remove.map((m) => m.toLowerCase()));
      if (add.some((e) => !after.has(e)) || [...cut].some((e) => after.has(e))) return false;
      // Zimbra odoberie s adresou aj ostatné adresy toho istého konta.
      const also = l.members.filter((m) => !cut.has(m.toLowerCase()) && !after.has(m.toLowerCase()));
      return also.length ? tr`Server odobral aj ďalšie adresy tých istých kont: ${also.join(', ')}. Vrátenie späť ich nepridá.` : true;
    }, { warnings, undo: { kind: 'listMembers', id: l.row.id, add: remove, remove: add }, before: [...l.members].sort(), state: async () => [...(await this.raw(c.id)).members].sort() });
  }

  private async listAlias(c: Of<'listAlias'>): Promise<Ready> {
    const l = await this.raw(c.id); const on = c.on === true;
    const a = on ? await this.edits.email(c.alias) : str(c.alias);
    if (on && (a === l.row.email || l.aliases.includes(a))) throw bad(tr('Zoznam už túto adresu má.'));
    if (!on && !l.aliases.includes(a)) throw bad(tr('Zoznam už túto adresu nemá.'));
    return this.ready(on ? tr('Pridať ďalšiu adresu zoznamu') : tr('Odobrať ďalšiu adresu zoznamu'), l.row.email, [{ label: tr('Ďalšia adresa'), before: on ? tr('nie je') : a, after: on ? a : tr('nie je') }], [{ call: on ? 'AddDistributionListAlias' : 'RemoveDistributionListAlias', fields: { id: l.row.id, alias: a } }],
      async () => (await this.raw(c.id)).aliases.includes(a) === on, { warnings: on ? [] : [tr('Pošta na túto adresu sa bude vracať odosielateľovi.')], undo: { kind: 'listAlias', id: l.row.id, alias: a, on: !on } });
  }

  private async listSender(c: Of<'listSender'>): Promise<Ready> {
    const l = await this.raw(c.id); const on = c.on === true; const w = c.who;
    if (typeof w !== 'object' || !w) throw bad(tr('Neplatná hodnota.'));
    let g: { zid: string; gt: string; name: string };
    if ('everyone' in w) g = { zid: EVERYONE, gt: 'all', name: '' };
    else if ('members' in w) g = { zid: l.row.id, gt: 'grp', name: l.row.email };
    else if ('email' in w) {
      const e = str(w.email).trim().toLowerCase();
      if (!MAIL.test(e)) throw bad(tr`Adresa ${e || ''} nie je správna.`);
      g = (await this.zimbra.isExternal(e)) ? { zid: e, gt: 'gst', name: e } : await this.zimbra.grantee(e);
    } else g = { zid: str(w.zid), gt: str(w.gt), name: str(w.name) };
    const now = (await this.zimbra.senders(l.row.id)).filter((x) => !x.deny);
    const has = (a: { zid: string; gt: string }[]) => a.some((x) => x.gt === g.gt && (g.gt === 'all' || g.gt === 'pub' || x.zid === g.zid));
    if (has(now) === on) throw bad(on ? tr('Toto oprávnenie už je nastavené.') : tr('Toto oprávnenie už neexistuje.'));
    const show = (a: { gt: string; name: string; zid: string }[]) => (a.length ? a.map((x) => senderName(x, l.row.id)).join('\n') : tr('ktokoľvek, aj zvonku'));
    const after = on ? [...now, g] : now.filter((x) => !(x.gt === g.gt && (g.gt === 'all' || g.gt === 'pub' || x.zid === g.zid)));
    return this.ready(tr('Kto smie písať do zoznamu'), l.row.email, [{ label: tr('Písať smú'), before: show(now), after: show(after) }], [{ exec: () => this.soap.sender(on ? 'Grant' : 'Revoke', l.row.id, g) }],
      async () => has((await this.zimbra.senders(l.row.id)).filter((x) => !x.deny)) === on,
      { warnings: on && !now.length ? [tr('Ostatným sa správa na tento zoznam vráti. Pridajte každého, kto doň potrebuje písať.')] : !after.length ? [tr('Do zoznamu bude môcť písať ktokoľvek, aj zvonku.')] : [], undo: { kind: 'listSender', id: l.row.id, who: g, on: !on }, before: now, state: async () => (await this.zimbra.senders(l.row.id)).filter((x) => !x.deny) });
  }

  private async listDelete(c: Of<'listDelete'>): Promise<Ready> {
    const l = await this.raw(c.id); const why = this.edits.reason(c.reason);
    this.typed(c.typed, l.row.email);
    const rows: PlanRow[] = [{ label: tr('Zoznam'), before: [l.row.displayName, l.row.email].filter(Boolean).join('\n'), after: tr('zmazaný') }, { label: tr('Členovia'), before: l.members.join('\n') || tr('žiadni'), after: tr('schránky ostávajú') }];
    if (l.aliases.length) rows.push({ label: tr('Ďalšie adresy'), before: l.aliases.join('\n'), after: tr('zaniknú') });
    rows.push({ label: REASON, before: '', after: why });
    return this.ready(tr('Zmazanie zoznamu'), l.row.email, rows, [{ call: 'DeleteDistributionList', fields: { id: l.row.id } }],
      async () => { try { await this.raw(c.id); return false; } catch (e) { if (missing(e, 'account.NO_SUCH_DISTRIBUTION_LIST')) return true; throw e; } },
      { warnings: [tr('Zmazanie sa nedá vrátiť späť jedným kliknutím. Členovia sa uložia do denníka, zoznam sa podľa nich dá založiť znova.'), tr('Pošta na adresu zoznamu sa bude vracať odosielateľovi.')], before: [l.row.email, [...l.members].sort()], state: async () => { const n = await this.raw(c.id); return [n.row.email, [...n.members].sort()]; } });
  }

  private resourceSet(attrs: unknown, now: Resource['own'] | null): { set: Partial<Record<ResourceAttr, string>>; rows: PlanRow[]; warnings: string[] } {
    if (typeof attrs !== 'object' || !attrs || Object.keys(attrs).some((k) => !RESOURCE_WRITE_ATTRS.includes(k as ResourceAttr))) throw bad(tr('Neznáma vlastnosť zdroja.'));
    const given = attrs as Partial<Record<ResourceAttr, string>>;
    const set: Partial<Record<ResourceAttr, string>> = {}; const rows: PlanRow[] = [];
    for (const k of RESOURCE_WRITE_ATTRS) {
      if (given[k] === undefined) continue;
      let v = str(given[k]).trim();
      const old = resNorm(k, now?.[k] ?? '');
      if (k === 'displayName' && (!v || v.length > 200)) throw bad(tr('Zadajte názov miestnosti alebo zdroja.'));
      if (k === 'zimbraCalResType' && !/^(Location|Equipment)$/.test(v)) throw bad(tr('Neplatný druh.'));
      if (k === 'zimbraAccountStatus' && !/^(active|closed)$/.test(v) && v !== old) throw bad(tr('Tento stav sa nedá nastaviť.'));
      if (RES_FLAGS.includes(k) && !/^(TRUE|FALSE|)$/.test(v)) throw bad(tr('Neplatná hodnota.'));
      if (k === 'zimbraCalResCapacity' && !/^\d{0,5}$/.test(v)) throw bad(tr('Počet miest musí byť celé číslo.'));
      if (/(Building|Floor|Room|ContactPhone)$/.test(k) && v.length > 32) throw bad(tr`${RES_LABEL[k]}: najviac 32 znakov.`);
      if (/(LocationDisplayName|ContactName)$/.test(k) && v.length > 256) throw bad(tr`${RES_LABEL[k]}: text je príliš dlhý.`);
      if (k === 'zimbraCalResContactEmail' && v && !MAIL.test(v.toLowerCase())) throw bad(tr`Adresa ${v} nie je správna.`);
      if (k === 'zimbraPrefCalendarForwardInvitesTo') {
        const to = [...new Set(v.toLowerCase().split(/[\s,;]+/).filter(Boolean))].sort();
        for (const x of to) if (!MAIL.test(x)) throw bad(tr`Adresa ${x} nie je správna.`);
        v = to.join(',');
      }
      if (now ? resNorm(k, v) === old : v === '') continue;
      set[k] = v; rows.push({ label: RES_LABEL[k], before: now ? resShow(k, old) : '', after: resShow(k, resNorm(k, v)) });
    }
    const after = (k: ResourceAttr) => resNorm(k, set[k] ?? now?.[k] ?? '');
    const warnings: string[] = [];
    if (after('zimbraCalResAutoAcceptDecline') === 'FALSE' && !after('zimbraPrefCalendarForwardInvitesTo') && (set.zimbraCalResAutoAcceptDecline !== undefined || set.zimbraPrefCalendarForwardInvitesTo !== undefined)) warnings.push(tr('Pozvánky nikto nevybaví automaticky a nikto o nich nedostane správu. Zadajte, komu sa má posielať kópia.'));
    if (after('zimbraCalResAutoAcceptDecline') === 'TRUE' && set.zimbraCalResAutoDeclineIfBusy === 'FALSE') warnings.push(tr('Zdroj prijme aj rezervácie, ktoré sa prekrývajú.'));
    if (set.zimbraAccountStatus === 'closed') warnings.push(tr('Zdroj sa nebude dať rezervovať a pozvánky sa budú vracať.'));
    return { set, rows, warnings };
  }
  private async resourceCreate(c: Of<'resourceCreate'>): Promise<Ready> {
    const e = await this.edits.email(c.email); const { set, rows, warnings } = this.resourceSet(c.attrs, null);
    if (!set.displayName) throw bad(tr('Zadajte názov miestnosti alebo zdroja.'));
    if (!set.zimbraCalResType) throw bad(tr('Vyberte druh.'));
    return this.ready(set.zimbraCalResType === 'Equipment' ? tr('Nové zariadenie') : tr('Nová miestnosť'), e, [{ label: tr('Adresa'), before: '', after: e }, ...rows], [{ call: 'CreateCalendarResource', fields: { name: e, password: secret() }, attrs: set as Record<string, string> }],
      async () => (await this.zimbra.resource('name', e)).email.toLowerCase() === e, { warnings });
  }
  private async resourceModify(c: Of<'resourceModify'>): Promise<Ready> {
    const r = await this.zimbra.resource('id', str(c.id)); const { set, rows, warnings } = this.resourceSet(c.attrs, r.own);
    if (!rows.length) throw bad(tr('Nič sa nezmenilo.'));
    return this.ready(tr('Úprava zdroja'), r.email, rows, [{ call: 'ModifyCalendarResource', fields: { id: r.id }, attrs: set as Record<string, string> }],
      async () => { const n = await this.zimbra.resource('id', r.id); return (Object.keys(set) as ResourceAttr[]).every((k) => resNorm(k, n.own[k]) === resNorm(k, set[k]!)); },
      { warnings, undo: { kind: 'resourceModify', id: r.id, attrs: Object.fromEntries(Object.keys(set).map((k) => [k, r.own[k as ResourceAttr]])) }, before: r.own, state: async () => (await this.zimbra.resource('id', r.id)).own });
  }
  private async resourceDelete(c: Of<'resourceDelete'>): Promise<Ready> {
    const r = await this.zimbra.resource('id', str(c.id)); const why = this.edits.reason(c.reason);
    this.typed(c.typed, r.email);
    return this.ready(tr('Zmazanie zdroja'), r.email, [{ label: tr('Zdroj'), before: [r.own.displayName, r.email].filter(Boolean).join('\n'), after: tr('natrvalo zmazaný') }, { label: REASON, before: '', after: why }], [{ call: 'DeleteCalendarResource', fields: { id: r.id } }],
      async () => { try { await this.zimbra.resource('id', r.id); return false; } catch (e) { if (missing(e, 'account.NO_SUCH_CALENDAR_RESOURCE')) return true; throw e; } },
      { warnings: [tr('Zmazanie sa nedá vrátiť späť. Zmaže sa aj kalendár so všetkými rezerváciami.'), tr('V kalendároch ľudí rezervácie ostanú, len bez tejto miestnosti alebo zariadenia.')], before: r.own, state: async () => (await this.zimbra.resource('id', r.id)).own });
  }
}
