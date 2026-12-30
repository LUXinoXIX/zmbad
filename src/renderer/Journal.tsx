import { useMemo, useState } from 'react';
import type { JournalEntry } from '../shared/types';
import { ChangeDialog } from './ChangeDialog';
import { count, date, EditSwitch, ErrorBox, Refresh, useEdits, useLoad } from './lib';
import { tr } from '../shared/i18n';

const STATE = { done: tr('Hotovo'), failed: tr('Nevykonané'), unsure: tr('Neisté'), pending: tr('Nedokončené') };

export function JournalPage({ onExpired }: { onExpired: () => void }) {
  const [tick, setTick] = useState(0);
  const s = useLoad(() => window.api.journal(), [tick], onExpired);
  const edits = useEdits();
  const [saved, setSaved] = useState('');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(100);
  const [undo, setUndo] = useState<string | null>(null);
  const rows = useMemo(() => { const t = q.trim().toLowerCase(); return (s.data ?? []).filter((e) => !t || `${e.title} ${e.target} ${e.rows.map((r) => `${r.before} ${r.after}`).join(' ')}`.toLowerCase().includes(t)); }, [s.data, q]);
  const back = (e: JournalEntry) => (e.undone ? <span className="muted">{tr('Vrátené')}</span> : !e.canUndo ? <span className="muted">{tr('Nedá sa')}</span> : edits ? <button className="link" onClick={() => setUndo(e.id)}>{tr('Vrátiť späť')}</button> : <span className="muted">{tr('Dá sa')}</span>);
  return (
    <>
      <header><h1>{tr('Denník zmien')}</h1><Refresh s={s} /><button className="btn" disabled={!s.data?.length} onClick={() => void window.api.exportJournal().then((r) => { if (!r.ok) setSaved(r.error.message); else if (r.data !== null) setSaved(tr`Uložených záznamov: ${r.data}.`); })}>{tr('Uložiť do CSV')}</button><EditSwitch /></header>
      {saved && <div className="okbox" role="status">{saved}</div>}
      <div className="muted">{tr('Zmeny vykonané týmto programom. Denník je uložený len v tomto počítači a heslá v ňom nie sú. Server si vedie vlastný záznam v súbore audit.log.')}</div>
      <div className="bar"><input type="search" aria-label={tr('Hľadať v denníku')} placeholder={tr('Konto, zmena alebo hodnota')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <ErrorBox error={s.error} />
      <section className="card tcard">
        {rows.length ? <table><thead><tr><th>{tr('Zmena')}</th><th>{tr('Konto')}</th><th>{tr('Bolo a je')}</th><th>{tr('Výsledok')}</th><th>{tr('Vrátiť späť')}</th><th>{tr('Čas')}</th></tr></thead><tbody>
          {rows.slice(0, limit).map((e) => <tr key={e.id}><th scope="row">{e.title}</th><td>{e.target}</td>
            <td>{e.rows.map((r) => <div key={r.label}><span className="muted">{r.label}:</span> {r.before ? `${r.before} → ${r.after}` : r.after}</div>)}</td>
            <td><span className={e.state === 'done' ? 'good' : 'bad'}>{STATE[e.state]}</span>{e.note && <div className="small muted">{e.note}</div>}</td><td>{back(e)}</td><td>{date(e.at)}</td></tr>)}
        </tbody></table> : <div className="pages muted">{s.loading ? tr('Načítavam…') : q ? tr('Nič sa nenašlo.') : tr('Zatiaľ žiadne zmeny.')}</div>}
        {rows.length > limit && <div className="pages small muted"><span>{tr('Zobrazené ')}{count(limit)}{tr(' z ')}{count(rows.length)}</span><button className="btn" onClick={() => setLimit(limit + 100)}>{tr('Zobraziť ďalšie')}</button></div>}
      </section>
      {undo && <ChangeDialog open={{ kind: 'undo', entryId: undo }} onClose={() => setUndo(null)} onChanged={() => setTick((t) => t + 1)} onExpired={onExpired} />}
    </>
  );
}
