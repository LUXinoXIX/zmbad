import { useEffect, useMemo, useState } from 'react';
import type { AccountDetail, AccountRow, AccountStatus } from '../shared/types';
import { count, date, ErrorBox, KV, EditSwitch, plain, Refresh, STATUS, StatusText, Usage, useEdits, useLoad } from './lib';
import { CalendarForm, FeaturesForm, PersonForm, RepairDialog, TrashDialog } from './AccountForms';
import { BulkDialog } from './BulkDialog';
import { ChangeDialog, type Open } from './ChangeDialog';
import { DeleteDialog } from './DeleteDialog';
import { SharesDialog } from './SharesDialog';
import { MailboxDialog } from './MailboxDialog';
import { Menu } from './Menu';
import type { AccountFilter } from './main';
import { lang, tr } from '../shared/i18n';

const PAGE = 100;
const INACTIVE = 180 * 86_400_000;

function special(a: AccountRow, k: string): boolean {
  if (k === 'full') return !a.isSystem && a.usedBytes !== null && !!a.quotaBytes && a.usedBytes / a.quotaBytes >= 0.95;
  if (k === 'inactive') return !a.isSystem && a.status === 'active' && (a.lastLogin ?? a.created ?? Infinity) < Date.now() - INACTIVE;
  if (k === 'admin') return a.isAdmin;
  if (k === 'system') return a.isSystem;
  return !a.isSystem;
}

export function Accounts({ filter, open, onExpired }: { filter: AccountFilter; open?: string; onExpired: () => void }) {
  const [tick, setTick] = useState(0);
  const [dialog, setDialog] = useState<Open | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [sharing, setSharing] = useState<AccountDetail | null>(null);
  const [mailbox, setMailbox] = useState<AccountDetail | null>(null);
  const [repairing, setRepairing] = useState<AccountDetail | null>(null);
  const [trash, setTrash] = useState<AccountDetail | null>(null);
  const edits = useEdits();
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [bulk, setBulk] = useState<string[] | 'import' | null>(null);
  const s = useLoad((r) => window.api.accounts(r), [tick], onExpired);
  const [q, setQ] = useState('');
  const [domain, setDomain] = useState('');
  const [status, setStatus] = useState<string>(filter.status ?? '');
  const [cos, setCos] = useState('');
  const [kind, setKind] = useState<string>(filter.special ?? '');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string | null>(open ?? null);
  useEffect(() => { setPage(0); setMarked(new Set()); }, [q, domain, status, cos, kind]);

  const all = s.data ?? [];
  const domains = useMemo(() => [...new Set(all.map((a) => a.email.split('@')[1] ?? ''))].sort(), [all]);
  const classes = useMemo(() => [...new Set(all.map((a) => a.cos))].sort((a, b) => a.localeCompare(b, lang())), [all]);
  const rows = useMemo(() => {
    const t = plain(q.trim());
    return all.filter((a) => special(a, kind) && (!domain || a.email.endsWith(`@${domain}`)) && (!status || a.status === status) && (!cos || a.cos === cos) && (!t || plain(`${a.displayName} ${a.email}`).includes(t)));
  }, [all, q, domain, status, cos, kind]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
  const some = rows.filter((a) => marked.has(a.id));
  const mark = (ids: string[], on: boolean) => setMarked((o) => { const n = new Set(o); for (const i of ids) if (on) n.add(i); else n.delete(i); return n; });

  return (
    <>
      <header><h1>{tr('Kontá')}</h1><Refresh s={s} />{edits && <button className="btn pri" onClick={() => setDialog({ kind: 'create' })}>{tr('Nové konto')}</button>}{edits && <button className="btn" onClick={() => setBulk('import')}>{tr('Import z CSV')}</button>}<EditSwitch /></header>
      <div className="bar">
        <input type="search" aria-label={tr('Hľadať konto')} placeholder={tr('Meno alebo adresa')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label={tr('Doména')} value={domain} onChange={(e) => setDomain(e.target.value)}><option value="">{tr('Všetky domény')}</option>{domains.map((d) => <option key={d}>{d}</option>)}</select>
        <select aria-label={tr('Stav')} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">{tr('Každý stav')}</option>{(Object.keys(STATUS) as AccountStatus[]).filter((k) => k !== 'unknown').map((k) => <option key={k} value={k}>{STATUS[k]}</option>)}</select>
        <select aria-label={tr('Trieda služieb')} value={cos} onChange={(e) => setCos(e.target.value)}><option value="">{tr('Každá trieda')}</option>{classes.map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label={tr('Výber')} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">{tr('Bežné kontá')}</option><option value="full">{tr('Zaplnené nad 95 %')}</option><option value="inactive">{tr('Bez prihlásenia 180 dní')}</option><option value="admin">{tr('Správcovia')}</option><option value="system">{tr('Systémové kontá')}</option></select>
      </div>
      <ErrorBox error={s.error} />
      {edits && some.length > 0 && <div className="picked" role="status"><strong>{tr('Vybrané: ')}{count(some.length)}</strong>{some.length < rows.length && <button className="link" onClick={() => mark(rows.map((a) => a.id), true)}>{tr('Vybrať všetkých ')}{count(rows.length)}{tr(' vyfiltrovaných')}</button>}<button className="link" onClick={() => setMarked(new Set())}>{tr('Zrušiť výber')}</button><button className="btn pri" onClick={() => setBulk(some.map((a) => a.id))}>{tr('Hromadná zmena')}</button></div>}
      <div className="row top">
        <section className="card tcard w3">
          {!s.data && s.loading ? <div className="muted">{tr('Načítavam kontá…')}</div> : <>
            <table><thead><tr>{edits && <th className="tick"><input type="checkbox" aria-label={tr('Vybrať všetky na tejto strane')} checked={shown.length > 0 && shown.every((a) => marked.has(a.id))} onChange={(e) => mark(shown.map((a) => a.id), e.target.checked)} /></th>}<th>{tr('Konto')}</th><th>{tr('Stav')}</th><th>{tr('Zaplnenie')}</th></tr></thead><tbody>
              {shown.map((a) => <tr key={a.id} className={`click ${a.id === selected ? 'sel' : ''}`} onClick={() => setSelected(a.id)}>
                {edits && <td className="tick" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={tr`Vybrať ${a.email}`} checked={marked.has(a.id)} onChange={(e) => mark([a.id], e.target.checked)} /></td>}<th scope="row"><button className="rowbtn" aria-pressed={a.id === selected}>{a.displayName || a.email.split('@')[0]}</button><div className="small muted addr">{a.email}</div></th><td className="nowrap"><StatusText s={a.status} /></td><td><Usage a={a} /></td></tr>)}
            </tbody></table>
            {!shown.length && <div className="muted pages">{tr('Týmto podmienkam nezodpovedá žiadne konto.')}</div>}
            <div className="pages small muted"><span>{tr('Zobrazené ')}{count(shown.length)}{tr(' z ')}{count(rows.length)}</span>{pages > 1 && <><button className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>{tr('Predchádzajúce')}</button>{page + 1} / {pages}<button className="btn" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>{tr('Ďalšie')}</button></>}</div>
          </>}
        </section>
        {selected ? <Detail key={selected} id={selected} tick={tick} openDialog={setDialog} onRemove={setRemoving} onMailbox={setMailbox} onShares={setSharing} onRepair={setRepairing} onTrash={setTrash} onExpired={onExpired} /> : <section className="card w2 muted">{tr('Kliknutím na konto zobrazíte podrobnosti.')}</section>}
      </div>
      {removing && <DeleteDialog id={removing} onClose={() => setRemoving(null)} onDeleted={() => { setSelected(null); setTick((t) => t + 1); }} onExpired={onExpired} />}
      {sharing && <SharesDialog account={sharing} onClose={() => setSharing(null)} onExpired={onExpired} />}
      {repairing && <RepairDialog account={repairing} onClose={() => setRepairing(null)} onExpired={onExpired} />}
      {trash && <TrashDialog account={trash} onClose={() => setTrash(null)} onExpired={onExpired} />}
      {mailbox && <MailboxDialog account={mailbox} onClose={() => setMailbox(null)} onExpired={onExpired} />}
      {bulk && <BulkDialog ids={bulk === 'import' ? null : bulk} onClose={() => { setBulk(null); setMarked(new Set()); }} onChanged={() => setTick((t) => t + 1)} onExpired={onExpired} />}
      {dialog && <ChangeDialog open={dialog} onClose={() => setDialog(null)} onChanged={() => setTick((t) => t + 1)} onExpired={onExpired} />}
    </>
  );
}

const yes = (v: boolean | null) => (v === null ? tr('neznáme') : v ? tr('povolené') : tr('vypnuté'));

function Detail({ id, tick, openDialog, onRemove, onMailbox, onShares, onRepair, onTrash, onExpired }: { id: string; tick: number; openDialog: (o: Open) => void; onRemove: (id: string) => void; onMailbox: (a: AccountDetail) => void; onShares: (a: AccountDetail) => void; onRepair: (a: AccountDetail) => void; onTrash: (a: AccountDetail) => void; onExpired: () => void }) {
  const s = useLoad(() => window.api.account(id), [id, tick], onExpired);
  const edits = useEdits() && s.data !== null && !s.data.isSystem;
  const a = s.data;
  if (!a) return <section className="card w2" aria-label={tr('Detail konta')}>{s.error ? <ErrorBox error={s.error} /> : <span className="muted">{tr('Načítavam…')}</span>}</section>;
  const works = a.status !== 'maintenance';
  const status = (v: string) => openDialog({ kind: 'direct', change: { kind: 'modify', id: a.id, attrs: { zimbraAccountStatus: v } } });
  const forwards = [...a.forwardUser.map((x) => ({ x, hidden: false })), ...a.forwardHidden.map((x) => ({ x, hidden: true }))];
  return (
    <section className="card w2 stick" aria-label={tr('Detail konta')}>
      <div><h2>{a.displayName || a.email}</h2><div className="muted">{a.email}</div></div>
      <ErrorBox error={s.error} />
      {edits && <div className="bar tight">
        <button className="btn pri" onClick={() => openDialog({ kind: 'modify', account: a })}>{tr('Upraviť')}</button>
        {!a.isOwn && a.status === 'lockout' && <button className="btn" onClick={() => status('active')}>{tr('Odomknúť')}</button>}
        {!a.isOwn && <button className="btn" onClick={() => openDialog({ kind: 'password', account: a })}>{tr('Nové heslo')}</button>}
        <Menu label={tr('Nastavenia')} items={[
          { label: tr('Pošta a presmerovanie'), run: () => openDialog({ kind: 'mail', account: a }) },
          { label: tr('Kalendár'), run: () => openDialog({ kind: 'form', title: tr('Nastavenia kalendára'), render: (p) => <CalendarForm {...p} account={a} /> }) },
          works && { label: tr('Zdieľanie'), run: () => onShares(a) },
          { label: tr('Osobné údaje'), run: () => openDialog({ kind: 'form', title: tr('Osobné údaje'), render: (p) => <PersonForm {...p} account={a} /> }) },
          { label: tr('Funkcie'), run: () => openDialog({ kind: 'form', title: tr('Funkcie konta'), render: (p) => <FeaturesForm {...p} account={a} /> }) },
        ]} />
        <Menu label={tr('Schránka')} items={[
          works && { label: tr('Otvoriť schránku'), run: () => onMailbox(a) },
          works && { label: tr('Obnoviť zmazané správy'), run: () => onTrash(a) },
          { label: tr('Opraviť schránku'), run: () => onRepair(a) },
        ]} />
        <Menu label={tr('Konto')} items={[
          !a.isOwn && { label: tr('Premenovať'), run: () => openDialog({ kind: 'rename', account: a }) },
          !a.isOwn && { label: tr('Odhlásiť zo všetkých zariadení'), run: () => openDialog({ kind: 'direct', change: { kind: 'logoutAll', id: a.id } }) },
          !a.isOwn && !a.isAdmin && a.status !== 'closed' && { label: tr('Zatvoriť konto'), run: () => status('closed') },
          !a.isOwn && !a.isAdmin && a.status === 'closed' && { label: tr('Zmazať konto'), danger: true, run: () => onRemove(a.id) },
        ]} />
      </div>}
      {edits && !a.isOwn && !a.isAdmin && a.status !== 'closed' && <div className="small muted">{tr('Zmazať sa dá až zatvorené konto.')}</div>}
      {edits && a.isOwn && <div className="small muted">{tr('Týmto kontom ste prihlásený, preto sa jeho stav, heslo a adresa tu meniť nedajú.')}</div>}
      <KV k={tr('Stav')}><StatusText s={a.status} /></KV><KV k={tr('Trieda služieb')}>{a.cos}</KV>{a.isAdmin && <KV k={tr('Oprávnenie')}>{tr('Správca')}</KV>}
      <KV k={tr('Posledné prihlásenie')}>{date(a.lastLogin)}</KV><KV k={tr('Založené')}>{a.created === null ? tr('neznáme') : date(a.created, false)}</KV>
      <Usage a={a} />
      {(a.own.title || a.own.ou || a.own.telephoneNumber || a.own.mobile || a.own.zimbraNotes) && <div className="sep"><h3>{tr('Osobné údaje')}</h3>{(a.own.title || a.own.ou) && <div>{[a.own.title, a.own.ou].filter(Boolean).join(', ')}</div>}{(a.own.telephoneNumber || a.own.mobile) && <div>{[a.own.telephoneNumber, a.own.mobile].filter(Boolean).join(', ')}</div>}{a.own.zimbraNotes && <div className="muted pre">{a.own.zimbraNotes}</div>}</div>}
      <div className="sep"><h3>{tr('Presmerovanie')}</h3>{forwards.length ? <>{forwards.map((f) => <div key={`${f.x}${f.hidden}`}>{f.x}{f.hidden && <span className="bad">{tr(' (skryté pred používateľom)')}</span>}</div>)}<div className="small muted">{a.keepsCopy ? tr('Kópia ostáva v schránke.') : tr('Kópia v schránke neostáva.')}</div></> : <div className="muted">{tr('Nie je nastavené.')}</div>}{a.forwardAllowed === false && <div className="small muted">{tr('Používateľ si ho sám nastaviť nemôže.')}</div>}</div>
      {a.own.zimbraPrefOutOfOfficeReplyEnabled === 'TRUE' && <div className="sep"><h3>{tr('Automatická odpoveď je zapnutá')}</h3><div className="pre">{a.own.zimbraPrefOutOfOfficeReply}</div></div>}
      <div className="sep"><h3>{tr('Ďalšie adresy')}</h3>{a.aliases.length ? a.aliases.map((x) => <div key={x} className="line"><span>{x}</span>{edits && <button className="link" aria-label={tr`Odobrať ${x}`} onClick={() => openDialog({ kind: 'direct', change: { kind: 'aliasRemove', id: a.id, alias: x } })}>{tr('Odobrať')}</button>}</div>) : <div className="muted">{tr('Žiadne.')}</div>}{edits && <div><button className="link" onClick={() => openDialog({ kind: 'alias', account: a })}>{tr('Pridať adresu')}</button></div>}</div>
      <div className="sep"><h3>{tr('Distribučné zoznamy')}</h3>{a.lists === null ? <div className="muted">{tr('Nepodarilo sa načítať.')}</div> : a.lists.length ? a.lists.map((l) => <div key={l.name}>{l.name}{l.via && <span className="muted">{tr(' cez ')}{l.via}</span>}</div>) : <div className="muted">{tr('Nie je v žiadnom.')}</div>}</div>
      <div className="sep"><h3>{tr('Poštové programy')}</h3><KV k="IMAP">{yes(a.imap)}</KV><KV k="POP3">{yes(a.pop3)}</KV></div>
    </section>
  );
}
