import { useEffect, useRef, useState } from 'react';
import type { AppError, DeleteInfo, JournalEntry, Result } from '../shared/types';
import { bytes, date, ErrorBox, KV } from './lib';

export function DeleteDialog({ id, onClose, onDeleted, onExpired }: { id: string; onClose: () => void; onDeleted: () => void; onExpired: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<DeleteInfo | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState<'' | 'backup' | 'delete'>('');
  const [saved, setSaved] = useState('');
  const [backupOk, setBackupOk] = useState(false);
  const [sure, setSure] = useState(false);
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState<JournalEntry | null>(null);
  const failed = (e: AppError) => { if (/^service\.AUTH_/.test(e.code)) onExpired(); else setError(e); };

  useEffect(() => {
    ref.current?.showModal();
    void window.api.deleteInfo(id).then((r: Result<DeleteInfo>) => { if (r.ok) setInfo(r.data); else failed(r.error); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function backup() {
    setBusy('backup'); setError(null);
    const r = await window.api.backup(id);
    setBusy('');
    if (!r.ok) failed(r.error);
    else if (r.data === 0) { setSaved('Schránka je prázdna, nie je čo zálohovať.'); setBackupOk(true); }
    else if (r.data !== null) { setSaved(`Záloha je uložená (${bytes(r.data)}).`); setBackupOk(true); }
  }
  async function remove() {
    setBusy('delete'); setError(null);
    const p = await window.api.plan({ kind: 'delete', id, typed, reason });
    const r = p.ok ? await window.api.apply(p.data.planId) : p;
    setBusy('');
    if (!r.ok) { failed(r.error); return; }
    setResult(r.data as JournalEntry);
    if ((r.data as JournalEntry).state === 'done') onDeleted();
  }
  const list = (v: string[] | null, none: string) => (v === null ? 'nepodarilo sa zistiť' : v.length ? v.join(', ') : none);
  const ready = info !== null && backupOk && sure && reason.trim().length >= 3 && typed.trim().toLowerCase() === info.email.toLowerCase();

  return (
    <dialog ref={ref} aria-label="Zmazať konto" onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={onClose}>
      {result ? <div className="dlg"><div><h2>Zmazanie konta</h2><div className="muted">{result.target}</div></div>
        <div className={result.state === 'done' ? 'okbox' : 'warn'} role="status">{result.state === 'done' ? 'Konto je zo servera zmazané.' : result.state === 'failed' ? 'Konto sa nezmazalo.' : 'Výsledok nie je istý.'}{result.note && ` ${result.note}`}</div>
        <div className="end"><button className="btn pri" onClick={onClose}>Zavrieť</button></div></div>
      : <div className="dlg">
        <div><h2>Zmazať konto</h2><div className="muted">{info?.email}</div></div>
        <div className="warn">Zmazanie sa nedá vrátiť späť. Pošta, kalendáre, kontakty aj súbory sa odstránia natrvalo. Bezpečnejšie je nechať konto zatvorené.</div>
        {info ? <>
          <div><KV k="Obsah schránky">{info.usedBytes === null ? 'neznámy' : bytes(info.usedBytes)}</KV><KV k="Posledné prihlásenie">{date(info.lastLogin)}</KV>
            <KV k="Ďalšie adresy, ktoré zaniknú">{list(info.aliases, 'žiadne')}</KV><KV k="Je v zoznamoch">{list(info.lists, 'v žiadnom')}</KV>
            <KV k="Presmerúvajú naň">{info.forwardedFrom?.length ? <span className="bad">{list(info.forwardedFrom, '')}</span> : list(info.forwardedFrom, 'nikto')}</KV></div>
          <div className="line"><span>{saved || 'Záloha celej schránky do súboru .tgz'}</span><button className="btn" disabled={busy !== ''} onClick={() => void backup()}>{busy === 'backup' ? 'Sťahujem…' : 'Stiahnuť zálohu'}</button></div>
          <label className="check"><input type="checkbox" checked={backupOk} onChange={(e) => setBackupOk(e.target.checked)} />Zálohu mám uloženú alebo ju nepotrebujem</label>
          <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />Viem, že sa zmazanie nedá vrátiť späť</label>
          <label className="field"><span>Dôvod (zapíše sa do denníka)</span><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <label className="field"><span>Na potvrdenie napíšte {info.email}</span><input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} /></label>
        </> : !error && <div className="muted">Zisťujem, čo od konta závisí…</div>}
        <ErrorBox error={error} />
        <div className="end"><button className="btn" disabled={busy !== ''} onClick={onClose}>Zrušiť</button><button className="btn danger full" disabled={!ready || busy !== ''} onClick={() => void remove()}>{busy === 'delete' ? 'Mažem…' : 'Natrvalo zmazať konto'}</button></div>
      </div>}
    </dialog>
  );
}
