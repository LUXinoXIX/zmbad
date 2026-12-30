import { useEffect, useState } from 'react';
import type { AppError, ProbeResult, SessionInfo } from '../shared/types';
import { CertCheck } from './CertCheck';
import { ErrorBox, Logo } from './lib';
import { Language } from './Language';
import { tr } from '../shared/i18n';

export function Login({ notice, onDone }: { notice: string; onDone: (s: SessionInfo) => void }) {
  const [address, setAddress] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [cert, setCert] = useState<ProbeResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  useEffect(() => {
    void window.api.getSettings().then((r) => {
      if (!r.ok || !r.data.host) return;
      setAddress(r.data.port === 7071 ? r.data.host : `${r.data.host}:${r.data.port}`);
      setName(r.data.adminName);
    });
  }, []);

  async function signIn() {
    const r = await window.api.login(name, password);
    setPassword('');
    if (r.ok) onDone(r.data); else setError(r.error);
  }
  async function guard(f: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await f(); } finally { setBusy(false); }
  }
  const submit = () => guard(async () => {
    const p = await window.api.probe(address);
    if (!p.ok) { setError(p.error); return; }
    if (p.data.state === 'new' || p.data.state === 'changed') { setCert(p.data); return; }
    await signIn();
  });
  const trust = () => guard(async () => {
    if (!cert) return;
    const r = await window.api.trust(cert.cert.fingerprint);
    if (!r.ok) { setError(r.error); return; }
    setCert(null);
    await signIn();
  });

  return (
    <div className="login">
      <div className="top"><Logo size={64} /><h1>Orbita</h1><div className="muted">Administration tool for Zimbra servers</div></div>
      {cert ? (
        <div className="card wide"><CertCheck cert={cert} busy={busy} error={error} onTrust={() => void trust()} onCancel={() => { setCert(null); setPassword(''); }} /></div>
      ) : (
        <form className="card" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {notice && !error && <div className="warn">{notice}</div>}
          <label className="field"><span>{tr('Adresa servera (port správy 7071)')}</span><input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder={tr('mail.firma.sk')} spellCheck={false} required /></label>
          <label className="field"><span>{tr('Správcovské konto')}</span><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('spravca@firma.sk')} spellCheck={false} autoComplete="off" required /></label>
          <label className="field"><span>{tr('Heslo (neukladá sa)')}</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" required /></label>
          <ErrorBox error={error} />
          <button className="btn pri" disabled={busy}>{busy ? tr('Pripájam…') : tr('Prihlásiť sa')}</button>
          <div className="small muted">{tr('Po prihlásení je program len na čítanie. Úpravy sa zapínajú zvlášť a po 30 minútach sa samy vypnú.')}</div>
          <div className="end"><Language ask={false} /></div>
        </form>
      )}
    </div>
  );
}
