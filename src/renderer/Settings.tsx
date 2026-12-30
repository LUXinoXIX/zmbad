/** Nastavenia servera: domény, triedy služieb, celý server, zimlety a certifikáty. */
import { useState } from 'react';
import { durationText, isMulti, seconds, SETTINGS, type Setting, type SettingsOf } from '../shared/settings';
import type { CertRow, Entity, ServerSettings } from '../shared/types';
import { ChangeDialog, type Open } from './ChangeDialog';
import { bytes, count, date, EditSwitch, ErrorBox, KV, plural, Refresh, useEdits, useLoad } from './lib';
import { DeleteForm, type FormProps } from './ListForms';
import { tr } from '../shared/i18n';

const GB = 1024 ** 3; const MB = 1024 ** 2;
const nice = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
const parse = (s: string) => { const n = Number(s.replace(/\s/g, '').replace(',', '.')); return s.trim() === '' || !Number.isFinite(n) || n < 0 ? null : n; };
type Tab = 'domain' | 'cos' | 'config' | 'zimlet' | 'cert';
const TABS: [Tab, string][] = [['domain', tr('Domény')], ['cos', tr('Triedy služieb')], ['config', tr('Celý server')], ['zimlet', tr('Zimlety')], ['cert', tr('Certifikáty')]];

function show(s: Setting, v: string, classes: Entity[]): string {
  if (s.kind === 'cos') return v ? classes.find((c) => c.id === v)?.name ?? tr('neznáma') : 'default';
  if (s.kind === 'enum') return s.options!.find(([k]) => k === v)?.[1] ?? tr('nenastavené');
  if (s.kind === 'bool') return v === 'TRUE' ? tr('áno') : v === 'FALSE' ? tr('nie') : tr('nenastavené');
  if (v === '') return isMulti(s.kind) ? tr('žiadne') : tr('nenastavené');
  if (s.zero && (v === '0' || seconds(v) === 0)) return s.zero;
  if (s.kind === 'mb' || s.kind === 'gb') return bytes(Number(v));
  return s.kind === 'days' || s.kind === 'duration' ? durationText(v) : isMulti(s.kind) ? v.split('\n').join(', ') : v;
}

export function SettingsPage({ tab: first, onExpired }: { tab?: 'cert'; onExpired: () => void }) {
  const [tab, setTab] = useState<Tab>(first ?? 'domain');
  const [tick, setTick] = useState(0);
  const [dialog, setDialog] = useState<Open | null>(null);
  const edits = useEdits();
  const s = useLoad(() => window.api.settings(), [tick], onExpired);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const d = s.data;
  const list = tab === 'domain' ? d?.domains : tab === 'cos' ? d?.classes : undefined;
  const e = tab === 'config' ? d?.config : list?.find((x) => x.id === picked[tab]) ?? list?.[0];
  const form = (title: string, render: Extract<Open, { kind: 'form' }>['render']) => setDialog({ kind: 'form', title, render });
  return (
    <>
      <header><h1>{tr('Nastavenia servera')}</h1>{tab !== 'cert' && <Refresh s={s} />}{edits && d && tab === 'domain' && <button className="btn pri" onClick={() => form(tr('Nová doména'), (p) => <NewDomain {...p} classes={d.classes} />)}>{tr('Nová doména')}</button>}{edits && d && tab === 'cos' && <button className="btn pri" onClick={() => form(tr('Nová trieda'), (p) => <NewCos {...p} classes={d.classes} />)}>{tr('Nová trieda')}</button>}<EditSwitch /></header>
      <div className="bar tight" role="group" aria-label={tr('Časť nastavení')}>{TABS.map(([k, l]) => <button key={k} className="btn" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      <ErrorBox error={s.error} />
      {tab === 'zimlet' ? <Zimlets tick={tick} open={setDialog} onExpired={onExpired} /> : tab === 'cert' ? <Certs onExpired={onExpired} /> : !d ? <section className="card muted">{s.loading ? tr('Načítavam nastavenia…') : tr('Údaje sa nenačítali.')}</section>
        : <div className="row top">
          {list && <section className="card tcard side"><table><thead><tr><th>{tab === 'domain' ? tr('Doména') : tr('Trieda')}</th><th>{tr('Kontá')}</th></tr></thead><tbody>{list.map((x) => <tr key={x.id} className={`click ${x.id === e?.id ? 'sel' : ''}`} onClick={() => setPicked((o) => ({ ...o, [tab]: x.id }))}><th scope="row"><button className="rowbtn" aria-pressed={x.id === e?.id}>{x.name}</button>{x.alias && <div className="small muted addr">{tr('zástupná')}</div>}</th><td>{x.accounts === null ? '?' : count(x.accounts)}</td></tr>)}</tbody></table></section>}
          {e && <View key={`${tab}${e.id}`} of={tab} e={e} d={d} edits={edits} form={form} />}
        </div>}
      {dialog && <ChangeDialog open={dialog} onClose={() => setDialog(null)} onChanged={() => setTick((t) => t + 1)} onExpired={onExpired} />}
    </>
  );
}

function View({ of, e, d, edits, form }: { of: SettingsOf; e: Entity; d: ServerSettings; edits: boolean; form: (t: string, r: Extract<Open, { kind: 'form' }>['render']) => void }) {
  return (
    <section className="card w3" aria-label={tr('Nastavenia')}>
      <div className="line"><div><h2>{e.name}</h2>{e.accounts !== null && <div className="muted">{count(e.accounts)} {plural(e.accounts, tr('konto'), tr('kontá'), tr('kont'))}</div>}</div></div>
      {e.alias ? <div className="muted">{tr('Zástupná doména: pošta na ňu sa doručuje do inej domény. Vlastné nastavenia nemá.')}</div> : <>
        {of === 'cos' && <div className="small muted">{tr('Kontá s vlastnou hodnotou sa triedou neriadia.')}</div>}
        {edits && of !== 'config' && !e.protected && <div className="bar tight">
          {of === 'cos' && <button className="btn" onClick={() => form(tr('Premenovať triedu'), (p) => <RenameCos {...p} e={e} />)}>{tr('Premenovať')}</button>}
          <button className="btn danger" disabled={!!e.accounts} title={e.accounts ? tr('Zmazať sa dá len bez kont') : undefined} onClick={() => form(tr('Zmazať'), (p) => <DeleteForm {...p} title={of === 'domain' ? tr('Zmazať doménu') : tr('Zmazať triedu')} email={e.name} text={of === 'domain' ? tr('Zmazať sa dá len prázdna doména. Pošta na ňu sa potom bude vracať.') : tr('Zmazať sa dá len trieda, ktorú nikto nepoužíva.')} make={(typed, reason) => ({ kind: of === 'domain' ? 'domainDelete' : 'cosDelete', id: e.id, typed, reason })} />)}>{tr('Zmazať')}</button>
        </div>}
        {SETTINGS[of].map((g) => <div className="sep" key={g.title}><div className="line"><h3>{g.title}</h3>{edits && <button className="link" aria-label={tr`Upraviť: ${g.title}`} onClick={() => form(g.title, (p) => <SettingsForm {...p} of={of} e={e} d={d} title={g.title} />)}>{tr('Upraviť')}</button>}</div>
          {g.items.map((s) => <KV key={s.attr} k={s.label}>{show(s, e.values[s.attr]!, d.classes)}</KV>)}</div>)}
      </>}
    </section>
  );
}

function split(s: Setting, v: string): { a: string; b: string } {
  if (s.kind === 'gb') return { a: v === '' ? '' : nice(Number(v) / GB), b: '' };
  if (s.kind === 'mb') return { a: v === '' ? '' : nice(Number(v) / MB), b: '' };
  const n = seconds(v);
  if (s.kind === 'days') return { a: n === null ? '' : nice(n / 86_400), b: '' };
  if (s.kind === 'duration') { if (n === null) return { a: '', b: 'h' }; for (const [u, k] of [['d', 86_400], ['h', 3600], ['m', 60]] as const) if (n >= k && n % k === 0) return { a: String(n / k), b: u }; return n === 0 ? { a: '0', b: 'h' } : { a: String(n), b: 's' }; }
  return { a: v, b: '' };
}
/** null = zadaná hodnota nie je číslo */
function join(s: Setting, a: string, b: string): string | null {
  if (!['gb', 'mb', 'days', 'duration'].includes(s.kind)) return a;
  const n = parse(a); if (n === null) return null;
  if (s.kind === 'gb') return String(Math.round(n * GB)); if (s.kind === 'mb') return String(Math.round(n * MB));
  if (!Number.isInteger(n)) return null;
  return n === 0 ? '0' : `${n}${s.kind === 'days' ? 'd' : b}`;
}

function SettingsForm({ of, e, d, title, ...p }: FormProps & { of: SettingsOf; e: Entity; d: ServerSettings; title: string }) {
  const items = SETTINGS[of].find((g) => g.title === title)!.items;
  const start = Object.fromEntries(items.map((s) => [s.attr, split(s, e.values[s.attr]!)]));
  const [v, setV] = useState(start); const [reason, setReason] = useState(''); const [problem, setProblem] = useState('');
  const set = (k: string, x: Partial<{ a: string; b: string }>) => setV((o) => ({ ...o, [k]: { ...o[k]!, ...x } }));
  function submit() {
    const attrs: Record<string, string> = {};
    // Posiela sa len to, čo správca naozaj zmenil, aby zaokrúhlenie nezmenilo nič navyše.
    for (const s of items) { const x = v[s.attr]!; const o = start[s.attr]!; if (x.a === o.a && x.b === o.b) continue; const j = join(s, x.a, x.b); if (j === null) { setProblem(tr`${s.label}: zadajte číslo.`); return; } attrs[s.attr] = j; }
    setProblem('');
    p.onCheck({ kind: 'settings', of, id: e.id, attrs, ...(of === 'config' ? { reason } : {}) });
  }
  return <form onSubmit={(x) => { x.preventDefault(); submit(); }}>
    <div><h2>{title}</h2><div className="muted">{e.name}</div></div>
    {items.map((s) => { const x = v[s.attr]!; const hint = [s.help, s.zero && `0 = ${s.zero}`].filter(Boolean).join('; ');
      if (s.kind === 'bool') return <label className="tri" key={s.attr}><span>{s.label}{hint && <span className="small muted"> ({hint})</span>}</span><select value={x.a} onChange={(y) => set(s.attr, { a: y.target.value })}>{start[s.attr]!.a === '' && <option value="">{tr('nenastavené')}</option>}<option value="TRUE">{tr('Áno')}</option><option value="FALSE">{tr('Nie')}</option></select></label>;
      return <label className="field" key={s.attr}><span>{s.label}{hint && ` (${hint})`}</span>
        {s.kind === 'enum' ? <select value={x.a} onChange={(y) => set(s.attr, { a: y.target.value })}>{!s.options!.some(([k]) => k === x.a) && <option value={x.a}>{tr('nenastavené')}</option>}{s.options!.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          : s.kind === 'cos' ? <select value={x.a} onChange={(y) => set(s.attr, { a: y.target.value })}><option value="">{tr('default')}</option>{d.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          : isMulti(s.kind) || s.kind === 'note' ? <textarea rows={isMulti(s.kind) ? 6 : 3} value={x.a} onChange={(y) => set(s.attr, { a: y.target.value })} spellCheck={false} />
          : s.kind === 'duration' ? <div className="dur"><input type="text" inputMode="numeric" aria-label={s.label} value={x.a} onChange={(y) => set(s.attr, { a: y.target.value })} /><select aria-label={tr`${s.label}: jednotka`} value={x.b} onChange={(y) => set(s.attr, { b: y.target.value })}><option value="s">{tr('sekúnd')}</option><option value="m">{tr('minút')}</option><option value="h">{tr('hodín')}</option><option value="d">{tr('dní')}</option></select></div>
          : <input type="text" inputMode={s.kind === 'text' ? undefined : 'decimal'} value={x.a} onChange={(y) => set(s.attr, { a: y.target.value })} spellCheck={false} />}</label>; })}
    {of === 'config' && <label className="field"><span>{tr('Dôvod (zapíše sa do denníka)')}</span><input type="text" value={reason} onChange={(y) => setReason(y.target.value)} required /></label>}
    {problem && <div className="warn" role="alert">{problem}</div>}<ErrorBox error={p.error} />
    <div className="end"><button type="button" className="btn" disabled={p.busy} onClick={p.onClose}>{tr('Zrušiť')}</button><button className="btn pri" disabled={p.busy}>{p.busy ? tr('Kontrolujem…') : tr('Skontrolovať zmenu')}</button></div>
  </form>;
}

function Small({ title, p, submit, children }: { title: string; p: FormProps; submit: () => void; children: React.ReactNode }) {
  return <form onSubmit={(e) => { e.preventDefault(); submit(); }}><h2>{title}</h2>{children}<ErrorBox error={p.error} /><div className="end"><button type="button" className="btn" disabled={p.busy} onClick={p.onClose}>{tr('Zrušiť')}</button><button className="btn pri" disabled={p.busy}>{p.busy ? tr('Kontrolujem…') : tr('Skontrolovať zmenu')}</button></div></form>;
}
function NewDomain({ classes, ...p }: FormProps & { classes: Entity[] }) {
  const [name, setName] = useState(''); const [cos, setCos] = useState('');
  return <Small title={tr('Nová doména')} p={p} submit={() => p.onCheck({ kind: 'domainCreate', name, cosId: cos })}><label className="field"><span>{tr('Názov domény')}</span><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('firma.sk')} spellCheck={false} required autoFocus /></label><label className="field"><span>{tr('Predvolená trieda služieb')}</span><select value={cos} onChange={(e) => setCos(e.target.value)}><option value="">{tr('default')}</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></Small>;
}
function NewCos({ classes, ...p }: FormProps & { classes: Entity[] }) {
  const [name, setName] = useState(''); const [from, setFrom] = useState(classes.find((c) => c.name === 'default')?.id ?? classes[0]?.id ?? '');
  return <Small title={tr('Nová trieda služieb')} p={p} submit={() => p.onCheck({ kind: 'cosCreate', name, from })}><label className="field"><span>{tr('Názov')}</span><input type="text" value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></label><label className="field"><span>{tr('Prevziať nastavenia z triedy')}</span><select value={from} onChange={(e) => setFrom(e.target.value)}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="small muted">{tr('Hodnoty potom upravíte v jej nastaveniach.')}</div></Small>;
}
function RenameCos({ e, ...p }: FormProps & { e: Entity }) {
  const [name, setName] = useState(e.name);
  return <Small title={tr('Premenovať triedu')} p={p} submit={() => p.onCheck({ kind: 'cosRename', id: e.id, name })}><label className="field"><span>{tr('Nový názov')}</span><input type="text" value={name} onChange={(x) => setName(x.target.value)} required autoFocus /></label></Small>;
}

function Zimlets({ tick, open, onExpired }: { tick: number; open: (o: Open) => void; onExpired: () => void }) {
  const s = useLoad(() => window.api.zimlets(), [tick], onExpired); const edits = useEdits();
  const rows = s.data?.filter((z) => !z.system) ?? [];
  return <><ErrorBox error={s.error} /><section className="card tcard">{rows.length ? <table><thead><tr><th>{tr('Zimlet')}</th><th>{tr('Stav')}</th>{edits && <th></th>}</tr></thead><tbody>{rows.map((z) => <tr key={z.name}><th scope="row">{z.name}</th><td>{z.on ? <span className="good">{tr('Zapnutý')}</span> : tr('Vypnutý')}</td>{edits && <td><button className="link" aria-label={`${z.on ? tr('Vypnúť') : tr('Zapnúť')} ${z.name}`} onClick={() => open({ kind: 'direct', change: { kind: 'zimlet', name: z.name, on: !z.on } })}>{z.on ? tr('Vypnúť') : tr('Zapnúť')}</button></td>}</tr>)}</tbody></table> : <div className="pages muted">{s.loading ? tr('Načítavam…') : tr('Žiadne zimlety.')}</div>}</section>
    <div className="small muted">{tr('Zimlety sú doplnky webmailu. Nové sa inštalujú priamo na serveri. Rozšírenia pôvodnej správy Zimbry sa tu neukazujú.')}</div></>;
}

const SERVICE: Record<string, string> = { mta: tr('Doručovanie pošty (mta)'), proxy: tr('Webmail a poštové programy (proxy)'), mailboxd: tr('Správa a schránky (mailboxd)'), ldap: tr('Adresár (ldap)') };
function Certs({ onExpired }: { onExpired: () => void }) {
  const s = useLoad((r) => window.api.certs(r), [], onExpired);
  const left = (c: CertRow) => { const t = Date.parse(c.validTo); return Number.isNaN(t) ? null : { t, days: Math.floor((t - Date.now()) / 86_400_000) }; };
  return <><div><Refresh s={s} /></div><ErrorBox error={s.error} />{!s.data && s.loading && <section className="card muted">{tr('Server číta certifikáty, môže to chvíľu trvať…')}</section>}
    {s.data?.map((c) => { const l = left(c); return <section className="card" key={`${c.server}${c.service}`}><h2>{SERVICE[c.service] ?? c.service}</h2><div><KV k={tr('Platí do')}><span className={l && l.days < 30 ? 'bad' : ''}>{l ? `${date(l.t, false)} (${l.days < 0 ? tr('už neplatí') : tr`ešte ${count(l.days)} ${plural(l.days, tr('deň'), tr('dni'), tr('dní'))}`})` : c.validTo || tr('neznáme')}</span></KV><KV k={tr('Vydaný pre')}>{c.subject || tr('neznáme')}</KV><KV k={tr('Vydal')}>{c.issuer || tr('neznáme')}</KV>{c.names && <KV k={tr('Platí pre adresy')}>{c.names}</KV>}</div></section>; })}
    {s.data?.length === 0 && <section className="card muted">{tr('Server certifikáty nevrátil.')}</section>}
    <div className="small muted">{tr('Certifikát sa vymieňa priamo na serveri príkazom zmcertmgr, lebo po výmene treba reštartovať služby. Po výmene si program vyžiada potvrdenie nového odtlačku.')}</div></>;
}
