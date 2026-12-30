import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountDetail, AppError, ChangeRequest, Grant, Plan, SharedFolder, Shares } from '../shared/types';
import { ErrorBox } from './lib';
import { tr } from '../shared/i18n';

const VIEW: Record<string, string> = { appointment: tr('Kalendár'), message: tr('Pošta'), contact: tr('Kontakty'), task: tr('Úlohy'), document: tr('Aktovka') };
const who = (g: Grant) => (g.gt === 'all' ? tr('Všetci vo firme') : g.gt === 'pub' ? tr('Verejnosť (ktokoľvek s odkazom)') : g.gt === 'guest' || g.gt === 'key' ? tr`${g.name} (mimo firmy)` : g.name || tr('Zmazané konto'));
const right = (p: string) => (p.includes('a') ? tr('úplná správa') : p.includes('w') ? tr('úpravy') : p.includes('r') ? tr('len čítanie') : p.includes('f') ? tr('len voľno/obsadené') : tr('bez práv'));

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
    if (r.data.state === 'done') setNote(tr('Hotovo, zmena je na serveri overená.')); else setError({ code: 'RESULT', message: r.data.note ?? tr('Zmena sa nevykonala.') });
    await load(); setBusy(false);
  }
  const add = (f: SharedFolder) => void check({ kind: 'share', id: a.id, folderId: f.id, grantee: mode === 'all' ? { everyone: true } : { email }, perm });

  return (
    <dialog ref={ref} className="wide" aria-label={tr('Zdieľanie')} onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={onClose}>
      <div className="dlg">
        <div><h2>{plan ? plan.title : tr('Kalendáre a zdieľanie')}</h2><div className="muted">{a.email}</div></div>
        {note && <div className="okbox" role="status">{note}</div>}
        {plan ? <>
          <table className="diff"><thead><tr><th></th><th>{tr('Teraz')}</th><th>{tr('Po zmene')}</th></tr></thead><tbody>{plan.rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.before}</td><td>{r.after}</td></tr>)}</tbody></table>
          {plan.warnings.map((w) => <div className="warn" key={w}>{w}</div>)}
          <div className="small muted">{plan.canUndo ? tr('Zmena sa zapíše do denníka a dá sa odtiaľ vrátiť späť.') : tr('Zmena sa zapíše do denníka. Vrátiť späť sa nedá.')}</div>
          <ErrorBox error={error} />
          <div className="end"><button className="btn" disabled={busy} onClick={() => { setPlan(null); setError(null); }}>{tr('Späť')}</button><button className="btn pri" disabled={busy || error !== null} onClick={() => void confirm()}>{busy ? tr('Ukladám…') : tr('Potvrdiť zmenu')}</button></div>
        </> : <>
          <ErrorBox error={error} />
          {!data && !error && <div className="muted">{tr('Načítavam priečinky…')}</div>}
          {data?.folders.map((f) => <div className="sep" key={f.id}>
            <div className="line"><span><strong>{f.path}</strong> <span className="muted">{VIEW[f.view] ?? tr('Priečinok')}</span></span>{adding?.id !== f.id && <button className="link" onClick={() => { setAdding(f); setError(null); }}>{tr('Zdieľať s…')}</button>}</div>
            {f.grants.length ? <div className="grants">{f.grants.map((g) => <div className="line" key={g.zid + g.gt}><span className={g.gt === 'pub' || g.gt === 'guest' || g.gt === 'key' ? 'bad' : ''}>{who(g)}: {right(g.perm)}</span><button className="link" disabled={busy} aria-label={tr`Zrušiť zdieľanie ${f.path} pre ${who(g)}`} onClick={() => void check({ kind: 'share', id: a.id, folderId: f.id, grantee: g, perm: '' })}>{tr('Zrušiť')}</button></div>)}</div> : <div className="muted">{tr('S nikým sa nezdieľa.')}</div>}
            {adding?.id === f.id && <form className="inline" onSubmit={(e) => { e.preventDefault(); add(f); }}><div className="bar">
              <select aria-label={tr('S kým')} value={mode} onChange={(e) => setMode(e.target.value)}><option value="one">{tr('Konto alebo zoznam')}</option><option value="all">{tr('Všetci vo firme')}</option></select>
              {mode === 'one' && <input type="text" aria-label={tr('Adresa')} placeholder={tr('meno@firma.sk')} value={email} onChange={(e) => setEmail(e.target.value)} spellCheck={false} required />}
              <select aria-label={tr('Práva')} value={perm} onChange={(e) => setPerm(e.target.value)}><option value="r">{tr('Len čítanie')}</option><option value="rwidx">{tr('Úpravy')}</option></select>
              <button className="btn pri" disabled={busy}>{tr('Skontrolovať')}</button><button type="button" className="btn" onClick={() => setAdding(null)}>{tr('Zrušiť')}</button></div></form>}
          </div>)}
          {data && data.mounted.length > 0 && <div className="sep"><h3>{tr('Zdieľané s týmto kontom')}</h3>{data.mounted.map((m) => <div key={m.path}>{m.path} <span className="muted">{tr('od ')}{m.owner || tr('neznámeho konta')}{m.perm && `, ${right(m.perm)}`}</span></div>)}</div>}
          <div className="small muted">{tr('Kolega si zdieľaný priečinok pridá vo webmaile cez „Nájsť zdieľané“. E-mail s pozvánkou program neposiela.')}</div>
          <div className="end"><button className="btn" onClick={onClose}>{tr('Zavrieť')}</button></div>
        </>}
      </div>
    </dialog>
  );
}
