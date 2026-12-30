import { useEffect, useState } from 'react';
import type { AppError, Result, UpdateInfo } from '../shared/types';
import { date, ErrorBox, Refresh, useLoad } from './lib';

export function Diagnostics({ onExpired, onFresh }: { onExpired: () => void; onFresh: (v: string | null) => void }) {
  const s = useLoad(() => window.api.diagnostics(), [], onExpired);
  const [copied, setCopied] = useState(false);
  return (
    <>
      <header><h1>Diagnostika</h1><Refresh s={s} /><button className="btn pri" onClick={() => void window.api.copyDiagnostics().then((r) => setCopied(r.ok))}>{copied ? 'Skopírované' : 'Kopírovať'}</button></header>
      <Version onFresh={onFresh} />
      <div className="muted">Keď niečo nefunguje, pošlite tento text. Obsahuje len názvy volaní, časy, kódy chýb, názvy polí a pri zázname pošty počty riadkov. Adresy, mená, server ani heslo v ňom nie sú.</div>
      <ErrorBox error={s.error} />
      <section className="card"><pre>{s.data}</pre></section>
    </>
  );
}

function Version({ onFresh }: { onFresh: (v: string | null) => void }) {
  const [i, setI] = useState<UpdateInfo | null>(null); const [busy, setBusy] = useState(false); const [asked, setAsked] = useState(false); const [error, setError] = useState<AppError | null>(null);
  const take = (r: Result<UpdateInfo>) => { if (r.ok) { setI(r.data); onFresh(r.data.latest); } else setError(r.error); return r.ok; };
  useEffect(() => { void window.api.updateInfo().then((r) => { if (r.ok) setI(r.data); }); }, []);
  if (!i) return null;
  return <section className="card"><div className="line"><div><h2>Verzia programu {i.current}</h2><div className="muted" role="status">{i.latest ? `Vyšla verzia ${i.latest}.` : asked ? 'Novšia verzia nie je.' : i.checkedAt ? `Naposledy overené ${date(i.checkedAt)}.` : 'Zatiaľ neoverené.'}</div></div>
      <div className="bar tight">{i.latest && <button className="btn pri" onClick={() => void window.api.updateOpen().then((r) => { if (!r.ok) setError(r.error); })}>Otvoriť stránku verzie</button>}<button className="btn" disabled={busy} onClick={() => { setBusy(true); setError(null); setAsked(false); void window.api.updateCheck().then((r) => { setBusy(false); setAsked(take(r)); }); }}>{busy ? 'Overujem…' : 'Overiť teraz'}</button></div></div>
    <label className="check"><input type="checkbox" checked={i.enabled} onChange={(e) => { setAsked(false); setI({ ...i, enabled: e.target.checked }); void window.api.updateSet(e.target.checked).then(take); }} />Raz za deň overiť, či vyšla nová verzia</label>
    <div className="small muted">Program sa pri tom spojí s GitHubom. Neposiela nič o Zimbre ani o kontách a sám nič nesťahuje.</div>
    <ErrorBox error={error} /></section>;
}
