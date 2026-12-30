/** Osobné údaje, kalendár a funkcie jedného konta. */
import { useEffect, useRef, useState } from 'react';
import type { AccountDetail, AppError, EditAttr, JournalEntry, Reindex, Result, TrashPage } from '../shared/types';
import { bytes, count, date, ErrorBox } from './lib';
import type { FormProps } from './ListForms';

type Values = Partial<Record<EditAttr, string>>;
type P = FormProps & { account: AccountDetail };
function Shell({ title, account: a, busy, error, onClose, submit, children }: P & { title: string; submit: () => void; children: React.ReactNode }) {
  return <form onSubmit={(e) => { e.preventDefault(); submit(); }}><div><h2>{title}</h2><div className="muted">{a.email}</div></div>{children}<ErrorBox error={error} />
    <div className="end"><button type="button" className="btn" disabled={busy} onClick={onClose}>Zrušiť</button><button className="btn pri" disabled={busy}>{busy ? 'Kontrolujem…' : 'Skontrolovať zmenu'}</button></div></form>;
}
const effective = (a: AccountDetail, k: EditAttr) => (a.eff[k] === 'TRUE' ? 'teraz zapnuté' : a.eff[k] === 'FALSE' ? 'teraz vypnuté' : 'predvolené');
function Tri({ a, k, label, v, set }: { a: AccountDetail; k: EditAttr; label: string; v: Values; set: (k: EditAttr, x: string) => void }) {
  return <label className="tri"><span>{label}</span><select value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)}><option value="">Podľa triedy{a.own[k] === '' ? ` (${effective(a, k)})` : ''}</option><option value="TRUE">Zapnuté</option><option value="FALSE">Vypnuté</option></select></label>;
}
function useValues(a: AccountDetail, keys: readonly EditAttr[]) {
  const [v, setV] = useState<Values>(() => Object.fromEntries(keys.map((k) => [k, a.own[k]])));
  return { v, set: (k: EditAttr, x: string) => setV((o) => ({ ...o, [k]: x })) };
}

const PERSON: readonly EditAttr[] = ['givenName', 'sn', 'title', 'company', 'ou', 'physicalDeliveryOfficeName', 'telephoneNumber', 'mobile', 'street', 'l', 'postalCode', 'zimbraNotes'];
export function PersonForm(p: P) {
  const { v, set } = useValues(p.account, PERSON);
  const t = (k: EditAttr, label: string) => <label className="field"><span>{label}</span><input type="text" value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></label>;
  return <Shell {...p} title="Osobné údaje" submit={() => { const attrs = { ...v }; if (!attrs.sn && !p.account.own.sn) delete attrs.sn; p.onCheck({ kind: 'modify', id: p.account.id, attrs }); }}>
    <div className="small muted">Okrem poznámky ich kolegovia uvidia v adresári firmy.</div>
    <div className="two">{t('givenName', 'Krstné meno')}{t('sn', 'Priezvisko')}{t('title', 'Funkcia')}{t('ou', 'Oddelenie')}{t('company', 'Firma')}{t('physicalDeliveryOfficeName', 'Kancelária')}{t('telephoneNumber', 'Telefón')}{t('mobile', 'Mobil')}{t('street', 'Ulica')}{t('l', 'Mesto')}{t('postalCode', 'PSČ')}</div>
    <label className="field"><span>Poznámka správcu (používateľ ju nevidí)</span><textarea rows={3} value={v.zimbraNotes ?? ''} onChange={(e) => set('zimbraNotes', e.target.value)} /></label>
  </Shell>;
}

const FEATURES: [string, [EditAttr, string][]][] = [
  ['Časti webmailu', [['zimbraFeatureCalendarEnabled', 'Kalendár'], ['zimbraFeatureContactsEnabled', 'Kontakty'], ['zimbraFeatureTasksEnabled', 'Úlohy'], ['zimbraFeatureBriefcasesEnabled', 'Aktovka'], ['zimbraFeatureOptionsEnabled', 'Nastavenia'], ['zimbraFeatureGalEnabled', 'Adresár firmy']]],
  ['Čo smie používateľ', [['zimbraFeatureSharingEnabled', 'Zdieľať priečinky a kalendáre'], ['zimbraFeatureFiltersEnabled', 'Vytvárať filtre'], ['zimbraFeatureOutOfOfficeReplyEnabled', 'Nastaviť automatickú odpoveď'], ['zimbraFeatureSignaturesEnabled', 'Používať podpisy'], ['zimbraFeatureIdentitiesEnabled', 'Mať viac odosielateľov'], ['zimbraFeatureReadReceiptsEnabled', 'Žiadať potvrdenie o prečítaní'], ['zimbraFeatureChangePasswordEnabled', 'Zmeniť si heslo'], ['zimbraFeatureImportFolderEnabled', 'Importovať údaje'], ['zimbraFeatureExportFolderEnabled', 'Exportovať údaje']]],
  ['Zmazané správy', [['zimbraDumpsterEnabled', 'Uchovávať na obnovu']]],
];
export function FeaturesForm(p: P) {
  const { v, set } = useValues(p.account, FEATURES.flatMap(([, x]) => x.map(([k]) => k)));
  return <Shell {...p} title="Funkcie konta" submit={() => p.onCheck({ kind: 'modify', id: p.account.id, attrs: v })}>
    {FEATURES.map(([title, items]) => <fieldset key={title}><legend>{title}</legend>{items.map(([k, label]) => <Tri key={k} a={p.account} k={k} label={label} v={v} set={set} />)}</fieldset>)}
  </Shell>;
}

const DAYS = ['Nedeľa', 'Pondelok', 'Utorok', 'Streda', 'Štvrtok', 'Piatok', 'Sobota'];
const CAL: readonly EditAttr[] = ['zimbraPrefCalendarAutoAddInvites', 'zimbraPrefCalendarAllowForwardedInvite', 'zimbraPrefCalendarSendInviteDeniedAutoReply', 'zimbraPrefCalendarFirstDayOfWeek', 'zimbraPrefCalendarForwardInvitesTo'];
interface Day { on: boolean; from: string; to: string }
const parseHours = (s: string): Day[] => DAYS.map((_, i) => { const x = new RegExp(`(?:^|,)${i + 1}:([YN]):(\\d\\d)(\\d\\d):(\\d\\d)(\\d\\d)`).exec(s); return x ? { on: x[1] === 'Y', from: `${x[2]}:${x[3]}`, to: `${x[4]}:${x[5]}` } : { on: i > 0 && i < 6, from: '08:00', to: '17:00' }; });
const joinHours = (d: Day[]) => d.map((x, i) => `${i + 1}:${x.on ? 'Y' : 'N'}:${x.from.replace(':', '')}:${x.to.replace(':', '')}`).join(',');
export function CalendarForm(p: P) {
  const a = p.account; const { v, set } = useValues(a, CAL);
  const [mine, setMine] = useState(a.own.zimbraPrefCalendarWorkingHours !== '');
  const [days, setDays] = useState(() => parseHours(a.eff.zimbraPrefCalendarWorkingHours));
  const day = (i: number, x: Partial<Day>) => setDays((o) => o.map((d, j) => (j === i ? { ...d, ...x } : d)));
  return <Shell {...p} title="Nastavenia kalendára" submit={() => p.onCheck({ kind: 'modify', id: a.id, attrs: { ...v, zimbraPrefCalendarWorkingHours: mine ? joinHours(days) : '' } })}>
    <fieldset><legend>Pozvánky</legend>
      <Tri a={a} k="zimbraPrefCalendarAutoAddInvites" label="Pridať do kalendára hneď po doručení" v={v} set={set} /><Tri a={a} k="zimbraPrefCalendarAllowForwardedInvite" label="Pridať aj preposlané pozvánky" v={v} set={set} /><Tri a={a} k="zimbraPrefCalendarSendInviteDeniedAutoReply" label="Oznámiť odosielateľovi, že pozývať nesmie" v={v} set={set} />
      <label className="field"><span>Kópiu pozvánok posielať na (napríklad asistentke)</span><input type="text" value={v.zimbraPrefCalendarForwardInvitesTo ?? ''} onChange={(e) => set('zimbraPrefCalendarForwardInvitesTo', e.target.value.replace(/[\s;]+/g, ','))} placeholder="meno@firma.sk" spellCheck={false} /></label>
    </fieldset>
    <fieldset><legend>Pracovný čas</legend>
      <label className="check"><input type="checkbox" checked={!mine} onChange={(e) => setMine(!e.target.checked)} />Podľa triedy služieb</label>
      {[1, 2, 3, 4, 5, 6, 0].map((i) => { const d = days[i]!; return <div className="day" key={i}><label className="check"><input type="checkbox" disabled={!mine} checked={d.on} onChange={(e) => day(i, { on: e.target.checked })} />{DAYS[i]}</label><input type="time" aria-label={`${DAYS[i]} od`} disabled={!mine || !d.on} value={d.from} onChange={(e) => day(i, { from: e.target.value })} required /><span>až</span><input type="time" aria-label={`${DAYS[i]} do`} disabled={!mine || !d.on} value={d.to} onChange={(e) => day(i, { to: e.target.value })} required /></div>; })}
      <label className="field"><span>Týždeň začína</span><select value={v.zimbraPrefCalendarFirstDayOfWeek} onChange={(e) => set('zimbraPrefCalendarFirstDayOfWeek', e.target.value)}><option value="">Podľa triedy</option>{[1, 0, 6].map((i) => <option key={i} value={String(i)}>{DAYS[i]}</option>)}</select></label>
    </fieldset>
  </Shell>;
}

export function RepairDialog({ account: a, onClose, onExpired }: { account: AccountDetail; onClose: () => void; onExpired: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [st, setSt] = useState<Reindex | null>(null); const [busy, setBusy] = useState(false); const [note, setNote] = useState(''); const [error, setError] = useState<AppError | null>(null);
  const failed = (e: AppError) => { if (/^service\.AUTH_/.test(e.code)) onExpired(); else setError(e); };
  const look = async () => { const r = await window.api.repairStatus(a.id); if (r.ok) setSt(r.data); else failed(r.error); return r; };
  useEffect(() => { ref.current?.showModal(); void look(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!st?.running) return; const t = setTimeout(() => void look(), 2000); return () => clearTimeout(t); }, [st]); // eslint-disable-line react-hooks/exhaustive-deps
  async function run(op: 'counts' | 'reindex' | 'cancel', text: string) {
    setBusy(true); setError(null); setNote('');
    const r: Result<JournalEntry> = await window.api.repair(a.id, op);
    if (r.ok) setNote(text); else failed(r.error);
    await look(); setBusy(false);
  }
  const total = st ? st.done + st.left + st.failed : 0;
  return <dialog ref={ref} aria-label="Oprava schránky" onClose={onClose}><div className="dlg">
    <div><h2>Oprava schránky</h2><div className="muted">{a.email}</div></div>
    <div className="sep"><h3>Nesedia počty správ alebo zaplnenie</h3><div className="muted">Server znova spočíta správy v priečinkoch. Trvá to krátko a nič sa nemaže.</div><div><button className="btn" disabled={busy} onClick={() => void run('counts', 'Počty sú prepočítané.')}>Prepočítať správy</button></div></div>
    <div className="sep"><h3>Vyhľadávanie nenachádza správy</h3><div className="muted">Server vytvorí nový index celej schránky. Pri veľkej schránke to môže trvať dlho a server bude viac zaťažený, preto je lepšie robiť to mimo pracovného času.</div>
      {st?.running ? <><div role="status">Spracované {count(st.done + st.failed)} z {count(total)}</div><progress max={Math.max(1, total)} value={st.done + st.failed} aria-label="Priebeh indexu" /><div><button className="btn" disabled={busy} onClick={() => void run('cancel', 'Vytváranie indexu sa zastavilo.')}>Zastaviť</button></div></> : <div><button className="btn" disabled={busy || !st} onClick={() => void run('reindex', 'Vytváranie indexu sa spustilo. Okno môžete zavrieť, server pokračuje sám.')}>Vytvoriť nový index</button></div>}</div>
    {note && <div className="okbox" role="status">{note}</div>}<ErrorBox error={error} />
    <div className="end"><button className="btn pri" onClick={() => ref.current?.close()}>Zavrieť</button></div>
  </div></dialog>;
}

export function TrashDialog({ account: a, onClose, onExpired }: { account: AccountDetail; onClose: () => void; onExpired: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState(''); const [data, setData] = useState<TrashPage | null>(null); const [q, setQ] = useState(''); const [offset, setOffset] = useState(0);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set()); const [busy, setBusy] = useState(false); const [note, setNote] = useState(''); const [error, setError] = useState<AppError | null>(null);
  useEffect(() => { ref.current?.showModal(); return () => { void window.api.trashClose(); }; }, []);
  async function get(f: () => Promise<Result<TrashPage>>, at = 0) {
    setBusy(true); setError(null); const r = await f(); setBusy(false);
    if (r.ok) { setData(r.data); setOffset(at); setMarked(new Set()); } else if (/^service\.AUTH_/.test(r.error.code)) onExpired(); else setError(r.error);
  }
  async function recover() {
    setBusy(true); setError(null); setNote(''); const n = marked.size; const r = await window.api.trashRecover([...marked]); setBusy(false);
    if (!r.ok) { if (/^service\.AUTH_/.test(r.error.code)) onExpired(); else setError(r.error); return; }
    setNote(`Obnovené správy: ${n}. Používateľ ich nájde v priečinku Doručené.`); await get(() => window.api.trashSearch(q, offset), offset);
  }
  const toggle = (id: string) => setMarked((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  return <dialog ref={ref} className="wide" aria-label="Zmazané správy" onClose={onClose}><div className="dlg">
    <div><h2>Obnova zmazaných správ</h2><div className="muted">{a.email}</div></div>
    {!data ? <form className="inline stack" onSubmit={(e) => { e.preventDefault(); void get(() => window.api.trashOpen(a.id, reason)); }}>
      <div>Uvidíte odosielateľa a predmet správ, ktoré používateľ zmazal aj z koša. Obsah program neotvára.</div>
      <label className="field"><span>Dôvod (zapíše sa do denníka)</span><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} required autoFocus /></label>
      <ErrorBox error={error} /><div className="end"><button type="button" className="btn" onClick={() => ref.current?.close()}>Zrušiť</button><button className="btn pri" disabled={busy || reason.trim().length < 3}>{busy ? 'Hľadám…' : 'Zobraziť zmazané správy'}</button></div>
    </form> : <>
      {!data.enabled && <div className="warn">Toto konto má uchovávanie zmazaných správ vypnuté, preto sa nové zmazané správy nedajú obnoviť. Zapnete ho cez „Funkcie“. Predtým zmazané správy sa už vrátiť nedajú.</div>}
      <form className="bar inline" onSubmit={(e) => { e.preventDefault(); void get(() => window.api.trashSearch(q, 0)); }}><input type="search" aria-label="Hľadať v zmazaných" placeholder="Slovo z predmetu, textu alebo adresa" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn" disabled={busy}>Hľadať</button></form>
      {note && <div className="okbox" role="status">{note}</div>}<ErrorBox error={error} />
      {data.items.length ? <div className="scroll"><table><thead><tr><th className="tick"><input type="checkbox" aria-label="Vybrať všetky správy" checked={marked.size === data.items.length} onChange={(e) => setMarked(e.target.checked ? new Set(data.items.map((i) => i.id)) : new Set())} /></th><th>Predmet</th><th>Odosielateľ</th><th>Prijaté</th></tr></thead><tbody>
        {data.items.map((i) => <tr key={i.id}><td className="tick"><input type="checkbox" aria-label={`Vybrať ${i.subject || 'správu bez predmetu'}`} checked={marked.has(i.id)} onChange={() => toggle(i.id)} /></td><th scope="row">{i.subject || 'bez predmetu'}{i.sizeBytes !== null && <div className="small muted addr">{bytes(i.sizeBytes)}</div>}</th><td>{i.from}</td><td className="nowrap">{i.at === null ? '' : date(i.at)}</td></tr>)}
      </tbody></table></div> : <div className="muted">{busy ? 'Hľadám…' : q ? 'Nič sa nenašlo.' : 'Žiadne zmazané správy na obnovu.'}</div>}
      <div className="end">{offset > 0 && <button className="btn" disabled={busy} onClick={() => void get(() => window.api.trashSearch(q, offset - 100), offset - 100)}>Novšie</button>}{data.more && <button className="btn" disabled={busy} onClick={() => void get(() => window.api.trashSearch(q, offset + 100), offset + 100)}>Staršie</button>}
        <button className="btn" disabled={busy} onClick={() => ref.current?.close()}>Zavrieť</button><button className="btn pri" disabled={busy || !marked.size} onClick={() => void recover()}>Obnoviť vybrané ({marked.size})</button></div>
    </>}
  </div></dialog>;
}
