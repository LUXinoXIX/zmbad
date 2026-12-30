/** Formuláre zoznamov a zdrojov. Všetky končia rovnakou kontrolou zmeny v ChangeDialog. */
import { useEffect, useState } from 'react';
import type { AppError, ChangeRequest, EditOptions, ListDetail, Resource, ResourceAttr } from '../shared/types';
import { ErrorBox, readText } from './lib';
import { tr } from '../shared/i18n';

export interface FormProps { busy: boolean; error: AppError | null; onCheck: (c: ChangeRequest) => void; onClose: () => void }

function Frame({ title, sub, p, submit, children, blocked }: { title: string; sub?: string; p: FormProps; submit: () => void; children: React.ReactNode; blocked?: boolean }) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div><h2>{title}</h2>{sub && <div className="muted">{sub}</div>}</div>
      {children}
      <ErrorBox error={p.error} />
      <div className="end"><button type="button" className="btn" disabled={p.busy} onClick={p.onClose}>{tr('Zrušiť')}</button><button className="btn pri" disabled={p.busy || blocked}>{p.busy ? tr('Kontrolujem…') : tr('Skontrolovať zmenu')}</button></div>
    </form>
  );
}
function Address({ local, setLocal, domain, setDomain }: { local: string; setLocal: (s: string) => void; domain: string; setDomain: (s: string) => void }) {
  const [domains, setDomains] = useState<string[]>(domain ? [domain] : []);
  const [error, setError] = useState<AppError | null>(null);
  useEffect(() => { void window.api.editOptions().then((r) => { if (!r.ok) { setError(r.error); return; } setDomains(r.data.domains); if (!domain) setDomain(r.data.domains[0] ?? ''); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <><div className="two"><label className="field"><span>{tr('Adresa pred @')}</span><input type="text" value={local} onChange={(e) => setLocal(e.target.value)} spellCheck={false} required autoFocus /></label>
    <label className="field"><span>{tr('Doména')}</span><select value={domain} onChange={(e) => setDomain(e.target.value)}>{domains.map((d) => <option key={d}>{d}</option>)}</select></label></div><ErrorBox error={error} /></>;
}
const cut = (email: string) => { const i = email.lastIndexOf('@'); return [email.slice(0, i), email.slice(i + 1)] as const; };

export function NewList(p: FormProps) {
  const [local, setLocal] = useState(''); const [domain, setDomain] = useState(''); const [name, setName] = useState('');
  const [by, setBy] = useState<'' | 'domain' | 'cos' | 'ou'>(''); const [value, setValue] = useState(''); const [options, setOptions] = useState<EditOptions | null>(null);
  useEffect(() => { void window.api.editOptions().then((r) => { if (r.ok) setOptions(r.data); }); }, []);
  const choose = (k: typeof by) => { setBy(k); setValue(k === 'domain' ? options?.domains[0] ?? '' : k === 'cos' ? options?.classes[0]?.id ?? '' : ''); };
  return <Frame title={tr('Nový distribučný zoznam')} p={p} submit={() => p.onCheck({ kind: 'listCreate', email: `${local.trim()}@${domain}`, displayName: name, ...(by ? { rule: { by, value } } : {}) })}>
    <Address {...{ local, setLocal, domain, setDomain }} />
    <label className="field"><span>{tr('Zobrazované meno')}</span><input type="text" value={name} onChange={(e) => setName(e.target.value)} /></label>
    <label className="field"><span>{tr('Členovia')}</span><select value={by} onChange={(e) => choose(e.target.value as typeof by)}><option value="">{tr('Pridám ich ručne po založení')}</option><option value="domain">{tr('Automaticky: všetky kontá v doméne')}</option><option value="cos">{tr('Automaticky: všetky kontá s triedou služieb')}</option><option value="ou">{tr('Automaticky: všetky kontá s oddelením')}</option></select></label>
    {by === 'domain' && <label className="field"><span>{tr('Doména členov')}</span><select value={value} onChange={(e) => setValue(e.target.value)}>{options?.domains.map((d) => <option key={d}>{d}</option>)}</select></label>}
    {by === 'cos' && <><label className="field"><span>{tr('Trieda služieb')}</span><select value={value} onChange={(e) => setValue(e.target.value)}>{options?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="small muted">{tr('Počítajú sa len kontá, ktoré majú triedu nastavenú priamo, nie tie s predvolenou.')}</div></>}
    {by === 'ou' && <label className="field"><span>{tr('Oddelenie presne tak, ako je v osobných údajoch kont')}</span><input type="text" value={value} onChange={(e) => setValue(e.target.value)} required /></label>}
    {by && <div className="small muted">{tr('Kto podmienku splní, bude členom hneď. Ručne sa členovia meniť nedajú.')}</div>}
  </Frame>;
}
export function EditList({ list: l, ...p }: FormProps & { list: ListDetail }) {
  const [name, setName] = useState(l.own.displayName); const [visible, setVisible] = useState(!l.hidden); const [receives, setReceives] = useState(l.receives);
  return <Frame title={tr('Upraviť zoznam')} sub={l.email} p={p} submit={() => p.onCheck({ kind: 'listModify', id: l.id, attrs: { displayName: name, zimbraHideInGal: visible ? 'FALSE' : 'TRUE', zimbraMailStatus: receives ? 'enabled' : 'disabled' } })}>
    <label className="field"><span>{tr('Zobrazované meno')}</span><input type="text" value={name} onChange={(e) => setName(e.target.value)} /></label>
    <label className="check"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />{tr('Zobrazovať v adresári firmy')}</label>
    <label className="check"><input type="checkbox" checked={receives} onChange={(e) => setReceives(e.target.checked)} />{tr('Prijímať poštu')}</label>
  </Frame>;
}
export function ListAddress({ list: l, rename, ...p }: FormProps & { list: ListDetail; rename: boolean }) {
  const [a, d] = cut(l.email); const [local, setLocal] = useState(rename ? a : ''); const [domain, setDomain] = useState<string>(d);
  return <Frame title={rename ? tr('Premenovať zoznam') : tr('Pridať ďalšiu adresu')} sub={l.email} p={p} submit={() => { const e = `${local.trim()}@${domain}`; p.onCheck(rename ? { kind: 'listRename', id: l.id, email: e } : { kind: 'listAlias', id: l.id, alias: e.toLowerCase(), on: true }); }}>
    <Address {...{ local, setLocal, domain, setDomain }} />
  </Frame>;
}
const pick = (t: string) => [...new Set((t.toLowerCase().match(/[^\s,;<>"()]+@[^\s,;<>"()]+/g) ?? []))];
export function AddMembers({ list: l, ...p }: FormProps & { list: ListDetail }) {
  const [text, setText] = useState(''); const [problem, setProblem] = useState('');
  const found = pick(text);
  const extra = text.split(/[\n;,\t]+/).filter((x) => x.trim() && !x.includes('@')).length;
  return <Frame title={tr('Pridať členov')} sub={l.email} p={p} blocked={!found.length} submit={() => p.onCheck({ kind: 'listMembers', id: l.id, add: found, remove: [] })}>
    <label className="field"><span>{tr('Adresy, každá na nový riadok. Dajú sa vložiť aj z Excelu alebo Outlooku.')}</span><textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} placeholder={tr('meno@firma.sk\nkolega@firma.sk')} autoFocus /></label>
    <label className="field"><span>{tr('Alebo ich načítajte zo súboru CSV či TXT')}</span><input type="file" accept=".csv,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (f) void readText(f).then((t) => { setText((x) => `${x}${x && !x.endsWith('\n') ? '\n' : ''}${pick(t).join('\n')}`); setProblem(pick(t).length ? '' : tr('V súbore nie sú žiadne adresy.')); }, () => setProblem(tr('Súbor sa nepodarilo prečítať.'))); }} /></label>
    <div className="small muted" role="status">{problem || tr`Nájdené adresy: ${found.length}${extra ? tr(`. Text bez zavináča sa vynechá.`) : ''}`}</div>
  </Frame>;
}
export function AddOwner({ list: l, ...p }: FormProps & { list: ListDetail }) {
  const [email, setEmail] = useState('');
  return <Frame title={tr('Pridať vlastníka')} sub={l.email} p={p} submit={() => p.onCheck({ kind: 'listOwner', id: l.id, who: { email }, on: true })}>
    <label className="field"><span>{tr('Konto, ktoré bude zoznam spravovať vo webmaile')}</span><input type="text" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr('meno@firma.sk')} spellCheck={false} required autoFocus /></label>
  </Frame>;
}
export function RenameResource({ resource: r, ...p }: FormProps & { resource: Resource }) {
  const [a, d] = cut(r.email); const [local, setLocal] = useState<string>(a); const [domain, setDomain] = useState<string>(d);
  return <Frame title={tr('Zmeniť adresu')} sub={r.email} p={p} submit={() => p.onCheck({ kind: 'resourceRename', id: r.id, email: `${local.trim()}@${domain}` })}><Address {...{ local, setLocal, domain, setDomain }} /></Frame>;
}
export function AddSender({ list: l, ...p }: FormProps & { list: ListDetail }) {
  const [mode, setMode] = useState('members'); const [email, setEmail] = useState('');
  return <Frame title={tr('Kto smie písať do zoznamu')} sub={l.email} p={p} submit={() => p.onCheck({ kind: 'listSender', id: l.id, who: mode === 'all' ? { everyone: true } : mode === 'members' ? { members: true } : { email }, on: true })}>
    <label className="field"><span>{tr('Povoliť')}</span><select value={mode} onChange={(e) => setMode(e.target.value)}><option value="members">{tr('Členom tohto zoznamu')}</option><option value="all">{tr('Všetkým vo firme')}</option><option value="one">{tr('Jednej adrese alebo inému zoznamu')}</option></select></label>
    {mode === 'one' && <label className="field"><span>{tr('Adresa (môže byť aj mimo firmy)')}</span><input type="text" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr('meno@firma.sk')} spellCheck={false} required /></label>}
  </Frame>;
}
export function DeleteForm({ title, email, text, make, ...p }: FormProps & { title: string; email: string; text: string; make: (typed: string, reason: string) => ChangeRequest }) {
  const [typed, setTyped] = useState(''); const [reason, setReason] = useState('');
  return <Frame title={title} sub={email} p={p} blocked={typed.trim().toLowerCase() !== email.toLowerCase() || reason.trim().length < 3} submit={() => p.onCheck(make(typed, reason))}>
    <div className="warn">{text}</div>
    <label className="field"><span>{tr('Dôvod (zapíše sa do denníka)')}</span><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></label>
    <label className="field"><span>{tr('Na potvrdenie napíšte ')}{email}</span><input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} /></label>
  </Frame>;
}

export function ResourceForm({ resource: r, ...p }: FormProps & { resource: Resource | null }) {
  const [local, setLocal] = useState(''); const [domain, setDomain] = useState('');
  const [v, setV] = useState<Partial<Record<ResourceAttr, string>>>(() => ({ zimbraCalResType: 'Location', ...(r?.own ?? {}), zimbraPrefCalendarForwardInvitesTo: r?.own.zimbraPrefCalendarForwardInvitesTo.replace(/,/g, ', ') ?? '' }));
  const set = (k: ResourceAttr, x: string) => setV((o) => ({ ...o, [k]: x }));
  const text = (k: ResourceAttr, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label className="field"><span>{label}</span><input type="text" value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)} {...more} /></label>;
  const auto = v.zimbraCalResAutoAcceptDecline !== 'FALSE'; const busy = v.zimbraCalResAutoDeclineIfBusy !== 'FALSE';
  const place = v.zimbraCalResType !== 'Equipment';
  const submit = () => {
    const attrs = { ...v, zimbraCalResAutoAcceptDecline: auto ? 'TRUE' : 'FALSE', zimbraCalResAutoDeclineIfBusy: busy ? 'TRUE' : 'FALSE', zimbraCalResAutoDeclineRecurring: v.zimbraCalResAutoDeclineRecurring === 'TRUE' ? 'TRUE' : 'FALSE' };
    p.onCheck(r ? { kind: 'resourceModify', id: r.id, attrs } : { kind: 'resourceCreate', email: `${local.trim()}@${domain}`, attrs });
  };
  return <Frame title={r ? tr('Upraviť zdroj') : tr('Nová miestnosť alebo zariadenie')} sub={r?.email} p={p} submit={submit}>
    {!r && <Address {...{ local, setLocal, domain, setDomain }} />}
    <div className="two">{text('displayName', tr('Názov'), { required: true })}<label className="field"><span>{tr('Druh')}</span><select value={v.zimbraCalResType} onChange={(e) => set('zimbraCalResType', e.target.value)}><option value="Location">{tr('Miestnosť')}</option><option value="Equipment">{tr('Zariadenie (auto, projektor…)')}</option></select></label></div>
    {place && <><div className="two">{text('zimbraCalResLocationDisplayName', tr('Miesto (ukáže sa v pozvánke)'))}{text('zimbraCalResCapacity', tr('Počet miest'), { inputMode: 'numeric' })}</div>
      <div className="three">{text('zimbraCalResBuilding', tr('Budova'))}{text('zimbraCalResFloor', tr('Poschodie'))}{text('zimbraCalResRoom', tr('Miestnosť'))}</div></>}
    <fieldset><legend>{tr('Rezervácie')}</legend>
      <label className="field"><span>{tr('Pozvánky')}</span><select value={auto ? (busy ? 'auto' : 'all') : 'manual'} onChange={(e) => { set('zimbraCalResAutoAcceptDecline', e.target.value === 'manual' ? 'FALSE' : 'TRUE'); if (e.target.value !== 'manual') set('zimbraCalResAutoDeclineIfBusy', e.target.value === 'all' ? 'FALSE' : 'TRUE'); }}><option value="auto">{tr('Prijať, ak je voľno, inak odmietnuť')}</option><option value="all">{tr('Prijať vždy, aj keď sa prekrývajú')}</option><option value="manual">{tr('Nevybavovať automaticky, rozhodne človek')}</option></select></label>
      <label className="check"><input type="checkbox" checked={v.zimbraCalResAutoDeclineRecurring === 'TRUE'} onChange={(e) => set('zimbraCalResAutoDeclineRecurring', e.target.checked ? 'TRUE' : 'FALSE')} />{tr('Odmietať opakované rezervácie')}</label>
      {text('zimbraPrefCalendarForwardInvitesTo', tr('Kópiu pozvánok posielať na'), { placeholder: tr('meno@firma.sk'), spellCheck: false })}
    </fieldset>
    <fieldset><legend>{tr('Zodpovedná osoba')}</legend><div className="three">{text('zimbraCalResContactName', tr('Meno'))}{text('zimbraCalResContactEmail', tr('E-mail'), { spellCheck: false })}{text('zimbraCalResContactPhone', tr('Telefón'))}</div></fieldset>
  </Frame>;
}
