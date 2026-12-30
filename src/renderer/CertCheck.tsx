import { useState } from 'react';
import type { AppError, ProbeResult } from '../shared/types';
import { date, ErrorBox, KV } from './lib';
import { tr } from '../shared/i18n';

/** Potvrdenie neznámeho alebo zmeneného certifikátu podľa odtlačku. */
export function CertCheck({ cert, busy, error, onTrust, onCancel }: { cert: ProbeResult; busy: boolean; error: AppError | null; onTrust: () => void; onCancel: () => void }) {
  const [agreed, setAgreed] = useState(false);
  const command = `echo | openssl s_client -connect localhost:${cert.port} 2>/dev/null | openssl x509 -noout -fingerprint -sha256`;
  return (
    <>
      <h2>{cert.state === 'changed' ? tr('Certifikát servera sa zmenil') : tr`Prvé pripojenie k ${cert.host}`}</h2>
      {cert.state === 'changed'
        ? <div className="warn">{tr('Server sa hlási iným certifikátom než naposledy. Ak ste ho nemenili, niekto sa môže vydávať za váš server. V tom prípade pripojenie zrušte.')}</div>
        : <div>{tr('Server používa vlastný certifikát, ktorý sa nedá overiť automaticky. Overte, že je to naozaj váš server, a až potom pokračujte.')}</div>}
      <KV k={tr('Vydaný pre')}>{cert.cert.subject}</KV><KV k={tr('Vydal')}>{cert.cert.issuer}</KV><KV k={tr('Platí do')}>{date(Date.parse(cert.cert.validTo), false)}</KV>
      {cert.previousFingerprint && <div className="fp"><div className="small muted">{tr('Doterajší odtlačok')}</div><code>{cert.previousFingerprint}</code></div>}
      <div className="fp"><div className="small muted">{cert.state === 'changed' ? tr('Nový odtlačok SHA-256') : tr('Odtlačok SHA-256')}</div><code>{cert.cert.fingerprint}</code></div>
      <div className="fp"><div className="small muted">{tr('Odtlačok na porovnanie zistíte priamo na serveri týmto príkazom:')}</div><pre>{command}</pre></div>
      <div className="small muted">{tr('Zatiaľ sa na túto adresu nič neodoslalo.')}</div>
      <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />{tr('Odtlačok sa zhoduje s odtlačkom na serveri')}</label>
      <ErrorBox error={error} />
      <div className="bar"><button className="btn pri" disabled={!agreed || busy} onClick={onTrust}>{tr('Dôverovať a pokračovať')}</button><button className="btn" onClick={onCancel}>{tr('Zrušiť')}</button></div>
    </>
  );
}
