import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountDetail, AppError, ChangeRequest, Grant, Plan, SharedFolder, Shares } from '../shared/types';
import { ErrorBox } from './lib';

const VIEW: Record<string, string> = { appointment: 'Kalendár', message: 'Pošta', contact: 'Kontakty', task: 'Úlohy', document: 'Aktovka' };
const who = (g: Grant) => (g.gt === 'all' ? 'Všetci vo firme' : g.gt === 'pub' ? 'Verejnosť (ktokoľvek s odkazom)' : g.gt === 'guest' || g.gt === 'key' ? `${g.name} (mimo firmy)` : g.name || 'Zmazané konto');
const right = (p: string) => (p.includes('a') ? 'úplná správa' : p.includes('w') ? 'úpravy' : p.includes('r') ? 'len čítanie' : p.includes('f') ? 'len voľno/obsadené' : 'bez práv');

export function SharesDialog({ account: a, onClose, onExpired }: { account: AccountDetail; onClose: () => void; onExpired: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Shares | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<SharedFolder | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [note, setNote] = useState('');
  const [mode, setMode] = useState('one');
  const [email, setEmail] = useState('');
  const [perm, setPerm] = useState('r');
  const failed = (e: AppError) => { if (/^service\.AUTH_/.test(e.code)) onExpired(); else setError(e); };
  const load = useCallback(async () => { const r = await window.api.shares(a.id); if (r.ok) setData(r.data); else failed(r.error); }, [a.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { ref.current?.showModal(); void load(); }, [load]);

  async function check(c: ChangeRequest) {
    setBusy(true); setError(null); setNote('');
    const r = await window.api.plan(c);
    setBusy(false);
    if (r.ok) setPlan(r.data); else failed(r.error);
  }
  async function confirm() {
    if (!plan) return;
    setBusy(true); setError(null);
    const r = await window.api.apply(plan.planId);
    if (!r.ok) { setBusy(false); failed(r.error); return; }
    setPlan(null); setAdding(null); setEmail('');
    if (r.data.state === 'done') setNote('Hotovo, zmena je na serveri overená.'); else setError({ code: 'RESULT', message: r.data.note ?? 'Zmena sa nevykonala.' });
    await load(); setBusy(false);
  }
  const add = (f: SharedFolder) => void check({ kind: 'share', id: a.id, folderId: f.id, grantee: mode === 'all' ? { everyone: true } : { email }, perm });

  return (
    <dialog ref={ref} className="wide" aria-label="Zdieľanie" onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={onClose}>
      <div className="dlg">
        <div><h2>{plan ? plan.title : 'Kalendáre a zdieľanie'}</h2><div className="muted">{a.email}</div></div>
        {note && <div className="okbox" role="status">{note}</div>}
        {plan ? <>
          <table className="diff"><thead><tr><th></th><th>Teraz</th><th>Po zmene</th></tr></thead><tbody>{plan.rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.before}</td><td>{r.after}</td></tr>)}</tbody></table>
          {plan.warnings.map((w) => <div className="warn" key={w}>{w}</div>)}
          <div className="small muted">{plan.canUndo ? 'Zmena sa zapíše do denníka a dá sa odtiaľ vrátiť späť.' : 'Zmena sa zapíše do denníka. Vrátiť späť sa nedá.'}</div>
          <ErrorBox error={error} />
          <div className="end"><button className="btn" disabled={busy} onClick={() => { setPlan(null); setError(null); }}>Späť</button><button className="btn pri" disabled={busy || error !== null} onClick={() => void confirm()}>{busy ? 'Ukladám…' : 'Potvrdiť zmenu'}</button></div>
        </> : <>
          <ErrorBox error={error} />
          {!data && !error && <div className="muted">Načítavam priečinky…</div>}
          {data?.folders.map((f) => <div className="sep" key={f.id}>
            <div className="line"><span><strong>{f.path}</strong> <span className="muted">{VIEW[f.view] ?? 'Priečinok'}</span></span>{adding?.id !== f.id && <button className="link" onClick={() => { setAdding(f); setError(null); }}>Zdieľať s…</button>}</div>
            {f.grants.length ? <div className="grants">{f.grants.map((g) => <div className="line" key={g.zid + g.gt}><span className={g.gt === 'pub' || g.gt === 'guest' || g.gt === 'key' ? 'bad' : ''}>{who(g)}: {right(g.perm)}</span><button className="link" disabled={busy} aria-label={`Zrušiť zdieľanie ${f.path} pre ${who(g)}`} onClick={() => void check({ kind: 'share', id: a.id, folderId: f.id, grantee: g, perm: '' })}>Zrušiť</button></div>)}</div> : <div className="muted">S nikým sa nezdieľa.</div>}
            {adding?.id === f.id && <form className="inline" onSubmit={(e) => { e.preventDefault(); add(f); }}><div className="bar">
              <select aria-label="S kým" value={mode} onChange={(e) => setMode(e.target.value)}><option value="one">Konto alebo zoznam</option><option value="all">Všetci vo firme</option></select>
              {mode === 'one' && <input type="text" aria-label="Adresa" placeholder="meno@firma.sk" value={email} onChange={(e) => setEmail(e.target.value)} spellCheck={false} required />}
              <select aria-label="Práva" value={perm} onChange={(e) => setPerm(e.target.value)}><option value="r">Len čítanie</option><option value="rwidx">Úpravy</option></select>
              <button className="btn pri" disabled={busy}>Skontrolovať</button><button type="button" className="btn" onClick={() => setAdding(null)}>Zrušiť</button></div></form>}
          </div>)}
          {data && data.mounted.length > 0 && <div className="sep"><h3>Zdieľané s týmto kontom</h3>{data.mounted.map((m) => <div key={m.path}>{m.path} <span className="muted">od {m.owner || 'neznámeho konta'}{m.perm && `, ${right(m.perm)}`}</span></div>)}</div>}
          <div className="small muted">Kolega si zdieľaný priečinok pridá vo webmaile cez „Nájsť zdieľané“. E-mail s pozvánkou program neposiela.</div>
          <div className="end"><button className="btn" onClick={onClose}>Zavrieť</button></div>
        </>}
      </div>
    </dialog>
  );
}
