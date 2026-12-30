import { useMemo, useState } from 'react';
import type { JournalEntry } from '../shared/types';
import { ChangeDialog } from './ChangeDialog';
import { count, date, EditSwitch, ErrorBox, Refresh, useEdits, useLoad } from './lib';

const STATE = { done: 'Hotovo', failed: 'Nevykonané', unsure: 'Neisté', pending: 'Nedokončené' };

export function JournalPage({ onExpired }: { onExpired: () => void }) {
  const [tick, setTick] = useState(0);
  const s = useLoad(() => window.api.journal(), [tick], onExpired);
  const edits = useEdits();
  const [saved, setSaved] = useState('');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(100);
  const [undo, setUndo] = useState<string | null>(null);
  const rows = useMemo(() => { const t = q.trim().toLowerCase(); return (s.data ?? []).filter((e) => !t || `${e.title} ${e.target} ${e.rows.map((r) => `${r.before} ${r.after}`).join(' ')}`.toLowerCase().includes(t)); }, [s.data, q]);
  const back = (e: JournalEntry) => (e.undone ? <span className="muted">Vrátené</span> : !e.canUndo ? <span className="muted">Nedá sa</span> : edits ? <button className="link" onClick={() => setUndo(e.id)}>Vrátiť späť</button> : <span className="muted">Dá sa</span>);
  return (
    <>
      <header><h1>Denník zmien</h1><Refresh s={s} /><button className="btn" disabled={!s.data?.length} onClick={() => void window.api.exportJournal().then((r) => { if (!r.ok) setSaved(r.error.message); else if (r.data !== null) setSaved(`Uložených záznamov: ${r.data}.`); })}>Uložiť do CSV</button><EditSwitch /></header>
      {saved && <div className="okbox" role="status">{saved}</div>}
      <div className="muted">Zmeny vykonané týmto programom. Denník je uložený len v tomto počítači a heslá v ňom nie sú. Server si vedie vlastný záznam v súbore audit.log.</div>
      <div className="bar"><input type="search" aria-label="Hľadať v denníku" placeholder="Konto, zmena alebo hodnota" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <ErrorBox error={s.error} />
      <section className="card tcard">
        {rows.length ? <table><thead><tr><th>Zmena</th><th>Konto</th><th>Bolo a je</th><th>Výsledok</th><th>Vrátiť späť</th><th>Čas</th></tr></thead><tbody>
          {rows.slice(0, limit).map((e) => <tr key={e.id}><th scope="row">{e.title}</th><td>{e.target}</td>
            <td>{e.rows.map((r) => <div key={r.label}><span className="muted">{r.label}:</span> {r.before ? `${r.before} → ${r.after}` : r.after}</div>)}</td>
            <td><span className={e.state === 'done' ? 'good' : 'bad'}>{STATE[e.state]}</span>{e.note && <div className="small muted">{e.note}</div>}</td><td>{back(e)}</td><td>{date(e.at)}</td></tr>)}
        </tbody></table> : <div className="pages muted">{s.loading ? 'Načítavam…' : q ? 'Nič sa nenašlo.' : 'Zatiaľ žiadne zmeny.'}</div>}
        {rows.length > limit && <div className="pages small muted"><span>Zobrazené {count(limit)} z {count(rows.length)}</span><button className="btn" onClick={() => setLimit(limit + 100)}>Zobraziť ďalšie</button></div>}
      </section>
      {undo && <ChangeDialog open={{ kind: 'undo', entryId: undo }} onClose={() => setUndo(null)} onChanged={() => setTick((t) => t + 1)} onExpired={onExpired} />}
    </>
  );
}
