import { useEffect, useState } from 'react';
import type { AppError, ProbeResult, SessionInfo } from '../shared/types';
import { date, ErrorBox, KV, Logo } from './lib';

const COMMAND = 'echo | openssl s_client -connect localhost:7071 2>/dev/null | openssl x509 -noout -fingerprint -sha256';

export function Login({ notice, onDone }: { notice: string; onDone: (s: SessionInfo) => void }) {
  const [address, setAddress] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [cert, setCert] = useState<ProbeResult | null>(null);
  const [agreed, setAgreed] = useState(false);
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
    if (p.data.state === 'new' || p.data.state === 'changed') { setAgreed(false); setCert(p.data); return; }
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
      <div className="top"><Logo size={64} /><h1>Orbita Správa</h1><div className="muted">Správa poštového servera Zimbra</div></div>
      {cert ? (
        <div className="card wide">
          <h2>{cert.state === 'changed' ? 'Certifikát servera sa zmenil' : `Prvé pripojenie k ${cert.host}`}</h2>
          {cert.state === 'changed'
            ? <div className="warn">Server sa hlási iným certifikátom než naposledy. Ak ste ho nemenili, niekto sa môže vydávať za váš server. V tom prípade pripojenie zrušte.</div>
            : <div>Server používa vlastný certifikát, ktorý sa nedá overiť automaticky. Overte, že je to naozaj váš server, a až potom pokračujte.</div>}
          <KV k="Vydaný pre">{cert.cert.subject}</KV><KV k="Vydal">{cert.cert.issuer}</KV><KV k="Platí do">{date(Date.parse(cert.cert.validTo), false)}</KV>
          {cert.previousFingerprint && <div className="fp"><div className="small muted">Doterajší odtlačok</div><code>{cert.previousFingerprint}</code></div>}
          <div className="fp"><div className="small muted">{cert.state === 'changed' ? 'Nový odtlačok SHA-256' : 'Odtlačok SHA-256'}</div><code>{cert.cert.fingerprint}</code></div>
          <div className="fp"><div className="small muted">Odtlačok na porovnanie zistíte priamo na serveri týmto príkazom:</div><pre>{COMMAND}</pre></div>
          <div className="small muted">Heslo sa zatiaľ neodoslalo.</div>
          <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />Odtlačok sa zhoduje s odtlačkom na serveri</label>
          <ErrorBox error={error} />
          <div className="bar"><button className="btn pri" disabled={!agreed || busy} onClick={() => void trust()}>Dôverovať a pokračovať</button><button className="btn" onClick={() => { setCert(null); setPassword(''); }}>Zrušiť</button></div>
        </div>
      ) : (
        <form className="card" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {notice && !error && <div className="warn">{notice}</div>}
          <label className="field"><span>Adresa servera (port správy 7071)</span><input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="mail.firma.sk" spellCheck={false} required /></label>
          <label className="field"><span>Správcovské konto</span><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="spravca@firma.sk" spellCheck={false} autoComplete="off" required /></label>
          <label className="field"><span>Heslo (neukladá sa)</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" required /></label>
          <ErrorBox error={error} />
          <button className="btn pri" disabled={busy}>{busy ? 'Pripájam…' : 'Prihlásiť sa'}</button>
          <div className="small muted">Po prihlásení je program len na čítanie. Úpravy sa zapínajú zvlášť a po 30 minútach sa samy vypnú.</div>
        </form>
      )}
    </div>
  );
}
