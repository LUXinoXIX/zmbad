import { useState } from 'react';
import { ErrorBox, Refresh, useLoad } from './lib';

export function Diagnostics({ onExpired }: { onExpired: () => void }) {
  const s = useLoad(() => window.api.diagnostics(), [], onExpired);
  const [copied, setCopied] = useState(false);
  return (
    <>
      <header><h1>Diagnostika</h1><Refresh s={s} /><button className="btn pri" onClick={() => void window.api.copyDiagnostics().then((r) => setCopied(r.ok))}>{copied ? 'Skopírované' : 'Kopírovať'}</button></header>
      <div className="muted">Keď niečo nefunguje, pošlite tento text. Obsahuje len názvy volaní, časy, kódy chýb a názvy polí. Adresy, mená, server ani heslo v ňom nie sú.</div>
      <ErrorBox error={s.error} />
      <section className="card"><pre>{s.data}</pre></section>
    </>
  );
}
