import { useEffect, useMemo, useState } from 'react';
import type { ListDetail, Member, Sender } from '../shared/types';
import { ChangeDialog, type Open } from './ChangeDialog';
import { count, EditSwitch, ErrorBox, KV, plain, plural, Refresh, useEdits, useLoad } from './lib';
import { AddMembers, AddOwner, AddSender, DeleteForm, EditList, ListAddress, NewList } from './ListForms';
import { tr } from '../shared/i18n';

const who = (s: Sender, id: string) => (s.gt === 'all' ? tr('Všetci vo firme') : s.gt === 'pub' ? tr('Ktokoľvek') : s.zid === id ? tr('Členovia zoznamu') : s.gt === 'dom' || s.gt === 'edom' ? tr`Doména ${s.name || s.zid}` : s.name || (s.gt === 'gst' ? s.zid : tr('Zmazané konto')));
const form = (title: string, render: Extract<Open, { kind: 'form' }>['render']): Open => ({ kind: 'form', title, render });

export function Lists({ onExpired }: { onExpired: () => void }) {
  const [tick, setTick] = useState(0);
  const s = useLoad(() => window.api.lists(), [tick], onExpired);
  const edits = useEdits();
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Open | null>(null);
  const rows = useMemo(() => (s.data ?? []).filter((l) => plain(`${l.displayName} ${l.email}`).includes(plain(q.trim()))), [s.data, q]);
  useEffect(() => { if (selected && s.data && !s.data.some((l) => l.id === selected)) setSelected(null); }, [s.data, selected]);
  return (
    <>
      <header><h1>{tr('Distribučné zoznamy')}</h1><Refresh s={s} />{edits && <button className="btn pri" onClick={() => setDialog(form(tr('Nový zoznam'), (p) => <NewList {...p} />))}>{tr('Nový zoznam')}</button>}<EditSwitch /></header>
      <div className="bar"><input type="search" aria-label={tr('Hľadať zoznam')} placeholder={tr('Názov alebo adresa')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <ErrorBox error={s.error} />
      <div className="row top">
        <section className="card tcard w3">
          {rows.length ? <table><thead><tr><th>{tr('Zoznam')}</th><th>{tr('V adresári')}</th><th>{tr('Pošta')}</th></tr></thead><tbody>
            {rows.map((l) => <tr key={l.id} className={`click ${l.id === selected ? 'sel' : ''}`} onClick={() => setSelected(l.id)}>
              <th scope="row"><button className="rowbtn" aria-pressed={l.id === selected}>{l.displayName || l.email.split('@')[0]}</button><div className="small muted addr">{l.email}</div></th>
              <td>{l.hidden ? tr('Skrytý') : tr('Viditeľný')}</td><td>{l.receives ? tr('Prijíma') : <span className="bad">{tr('Vypnutá')}</span>}</td></tr>)}
          </tbody></table> : <div className="pages muted">{!s.data ? (s.loading ? tr('Načítavam zoznamy…') : tr('Údaje sa nenačítali.')) : s.data.length ? tr('Nič sa nenašlo.') : tr('Na serveri nie je žiadny distribučný zoznam.')}</div>}
          {s.data && <div className="pages small muted"><span>{tr('Zobrazené ')}{count(rows.length)}{tr(' z ')}{count(s.data.length)}</span></div>}
        </section>
        {selected ? <Detail key={selected} id={selected} tick={tick} open={setDialog} onExpired={onExpired} /> : <section className="card w2 muted">{tr('Kliknutím na zoznam zobrazíte členov.')}</section>}
      </div>
      {dialog && <ChangeDialog open={dialog} onClose={() => setDialog(null)} onChanged={() => setTick((t) => t + 1)} onExpired={onExpired} />}
    </>
  );
}

function Detail({ id, tick, open, onExpired }: { id: string; tick: number; open: (o: Open) => void; onExpired: () => void }) {
  const s = useLoad(() => window.api.list(id), [id, tick], onExpired);
  const edits = useEdits();
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(100);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setMarked(new Set()), [s.data]);
  const l = s.data;
  if (!l) return <section className="card w2" aria-label={tr('Detail zoznamu')}>{s.error ? <ErrorBox error={s.error} /> : <span className="muted">{tr('Načítavam…')}</span>}</section>;
  const can = edits && !l.byRule;
  const found = l.members.filter((m) => m.email.toLowerCase().includes(q.trim().toLowerCase()));
  const dead = l.members.filter((m) => m.where === 'missing');
  const act = (title: string, render: (p: Parameters<Extract<Open, { kind: 'form' }>['render']>[0], l: ListDetail) => React.ReactNode) => open(form(title, (p) => render(p, l)));
  const drop = (emails: string[]) => open({ kind: 'direct', change: { kind: 'listMembers', id: l.id, add: [], remove: emails } });
  const toggle = (e: string) => setMarked((o) => { const n = new Set(o); if (!n.delete(e)) n.add(e); return n; });
  return (
    <section className="card w2 stick" aria-label={tr('Detail zoznamu')}>
      <div><h2>{l.displayName || l.email}</h2><div className="muted">{l.email}</div></div>
      <ErrorBox error={s.error} />
      {edits && <div className="bar tight">
        <button className="btn pri" onClick={() => act(tr('Upraviť zoznam'), (p, x) => <EditList {...p} list={x} />)}>{tr('Upraviť')}</button>
        <button className="btn" onClick={() => act(tr('Premenovať zoznam'), (p, x) => <ListAddress {...p} list={x} rename />)}>{tr('Premenovať')}</button>
        <button className="btn danger" onClick={() => act(tr('Zmazať zoznam'), (p, x) => <DeleteForm {...p} title={tr('Zmazať zoznam')} email={x.email} text={tr('Pošta na túto adresu sa bude vracať odosielateľom. Schránky členov ostanú. Zoznam členov sa uloží do denníka.')} make={(typed, reason) => ({ kind: 'listDelete', id: x.id, typed, reason })} />)}>{tr('Zmazať')}</button>
      </div>}
      <KV k={tr('V adresári firmy')}>{l.hidden ? tr('skrytý') : tr('viditeľný')}</KV><KV k={tr('Príjem pošty')}>{l.receives ? tr('zapnutý') : <span className="bad">{tr('vypnutý')}</span>}</KV>
      <div className="sep"><h3>{tr('Kto smie písať')}</h3>
        {l.senders === null ? <div className="muted">{tr('Nepodarilo sa zistiť.')}</div> : !l.senders.length ? <div>{tr('Ktokoľvek, aj zvonku.')}</div> : l.senders.map((x) => <div className="line" key={`${x.gt}${x.zid}${x.deny}`}><span>{who(x, l.id)}{x.deny && <span className="bad">{tr(' (zakázané)')}</span>}</span>{edits && !x.deny && <button className="link" aria-label={tr`Zrušiť oprávnenie: ${who(x, l.id)}`} onClick={() => open({ kind: 'direct', change: { kind: 'listSender', id: l.id, who: x, on: false } })}>{tr('Zrušiť')}</button>}</div>)}
        {l.enforced === false && <div className={l.senders?.length ? 'warn' : 'small muted'}>{tr('Server toto obmedzenie nevynucuje, lebo má vypnutú službu milter. Kým ju správca servera nezapne, do zoznamu môže písať ktokoľvek.')}</div>}
        {edits && l.senders !== null && <div><button className="link" onClick={() => act(tr('Kto smie písať'), (p, x) => <AddSender {...p} list={x} />)}>{l.senders.length ? tr('Povoliť ďalším') : tr('Obmedziť')}</button></div>}
      </div>
      <div className="sep"><h3>{tr('Vlastníci')}</h3>{l.owners.length ? l.owners.map((o) => <div className="line" key={o.zid}><span>{o.name || tr('Zmazané konto')}</span>{edits && <button className="link" aria-label={tr`Odobrať vlastníka ${o.name}`} onClick={() => open({ kind: 'direct', change: { kind: 'listOwner', id: l.id, who: o, on: false } })}>{tr('Odobrať')}</button>}</div>) : <div className="muted">{tr('Nikto, zoznam spravuje len správca servera.')}</div>}{edits && <div><button className="link" onClick={() => act(tr('Pridať vlastníka'), (p, x) => <AddOwner {...p} list={x} />)}>{tr('Pridať vlastníka')}</button></div>}</div>
      <div className="sep"><h3>{tr('Ďalšie adresy')}</h3>{l.aliases.length ? l.aliases.map((x) => <div key={x} className="line"><span>{x}</span>{edits && <button className="link" aria-label={tr`Odobrať adresu ${x}`} onClick={() => open({ kind: 'direct', change: { kind: 'listAlias', id: l.id, alias: x, on: false } })}>{tr('Odobrať')}</button>}</div>) : <div className="muted">{tr('Žiadne.')}</div>}{edits && <div><button className="link" onClick={() => act(tr('Pridať adresu'), (p, x) => <ListAddress {...p} list={x} rename={false} />)}>{tr('Pridať adresu')}</button></div>}</div>
      <div className="sep"><div className="line"><h3>{tr('Členovia (')}{count(l.members.length)})</h3>{can && <button className="btn" onClick={() => act(tr('Pridať členov'), (p, x) => <AddMembers {...p} list={x} />)}>{tr('Pridať členov')}</button>}</div>
        {l.byRule && <div className="small muted">{tr('Členov určuje pravidlo na serveri, ručne sa meniť nedajú.')}</div>}
        {dead.length > 0 && <div className="warn">{plural(dead.length, tr('1 adresa už neexistuje'), tr`${dead.length} adresy už neexistujú`, tr`${dead.length} adries už neexistuje`)}{tr('. Pošta pre ')}{plural(dead.length, tr('ňu'), tr('ne'), tr('ne'))}{tr(' sa vracia odosielateľom.')}{can && <> <button className="link" onClick={() => drop(dead.map((m) => m.email))}>{tr('Odobrať neexistujúce')}</button></>}</div>}
        {l.members.length > 10 && <input type="search" aria-label={tr('Hľadať člena')} placeholder={tr('Adresa člena')} value={q} onChange={(e) => { setQ(e.target.value); setLimit(100); }} />}
        {!l.members.length && <div className="muted">{tr('Zoznam je prázdny.')}</div>}
        {found.slice(0, limit).map((m: Member) => <label key={m.email} className="member">{can && <input type="checkbox" checked={marked.has(m.email)} onChange={() => toggle(m.email)} />}<span>{m.email}</span>{m.where !== 'in' && <span className={m.where === 'missing' ? 'bad small' : 'muted small'}>{m.where === 'missing' ? tr('neexistuje') : tr('mimo firmy')}</span>}</label>)}
        {found.length > limit && <div><button className="btn" onClick={() => setLimit(limit + 200)}>{tr('Zobraziť ďalších')}</button></div>}
        {marked.size > 0 && <div className="pick"><button className="btn danger" onClick={() => drop([...marked])}>{tr('Odobrať označených (')}{marked.size})</button></div>}
      </div>
    </section>
  );
}
