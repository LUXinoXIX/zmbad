import { useEffect, useRef, useState } from 'react';
import type { AccountDetail, AppError, ProbeResult } from '../shared/types';
import { CertCheck } from './CertCheck';
import { ErrorBox } from './lib';
import { tr } from '../shared/i18n';

export function MailboxDialog({ account: a, onClose, onExpired }: { account: AccountDetail; onClose: () => void; onExpired: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');
  const [cert, setCert] = useState<ProbeResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  useEffect(() => ref.current?.showModal(), []);

  async function open(trustFirst: boolean) {
    setBusy(true); setError(null);
    try {
      if (trustFirst && cert) { const t = await window.api.trust(cert.cert.fingerprint); if (!t.ok) { setError(t.error); return; } }
      const r = await window.api.openMailbox(a.id, reason);
      if (!r.ok) { if (/^service\.AUTH_/.test(r.error.code)) onExpired(); else setError(r.error); } else if (r.data.state === 'cert') setCert(r.data.probe); else onClose();
    } finally { setBusy(false); }
  }
  return (
    <dialog ref={ref} aria-label={tr('Otvoriť schránku')} onClose={onClose}>
      {cert ? <div className="dlg"><div className="muted">{tr('Webmail beží na inom porte než správa, preto treba overiť aj jeho certifikát.')}</div><CertCheck cert={cert} busy={busy} error={error} onTrust={() => void open(true)} onCancel={onClose} /></div>
      : <form onSubmit={(e) => { e.preventDefault(); void open(false); }}>
        <div><h2>{tr('Otvoriť schránku')}</h2><div className="muted">{a.email}</div></div>
        <div className="warn">{tr('Budete mať plný prístup ako používateľ: správy sa dajú čítať, mazať aj odosielať a otvorené správy sa označia ako prečítané. Otvorenie sa zapíše do denníka aj na serveri.')}</div>
        <label className="field"><span>{tr('Dôvod (zapíše sa do denníka)')}</span><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} autoFocus /></label>
        <ErrorBox error={error} />
        <div className="end"><button type="button" className="btn" onClick={onClose}>{tr('Zrušiť')}</button><button className="btn pri" disabled={busy}>{busy ? tr('Otváram…') : tr('Otvoriť schránku')}</button></div>
      </form>}
    </dialog>
  );
}
