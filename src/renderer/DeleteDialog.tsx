import { useEffect, useRef, useState } from 'react';
import type { AppError, DeleteInfo, JournalEntry, Result } from '../shared/types';
import { bytes, date, ErrorBox, KV } from './lib';
import { tr } from '../shared/i18n';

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
    else if (r.data === 0) { setSaved(tr('Schránka je prázdna, nie je čo zálohovať.')); setBackupOk(true); }
    else if (r.data !== null) { setSaved(tr`Záloha je uložená (${bytes(r.data)}).`); setBackupOk(true); }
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
  const list = (v: string[] | null, none: string) => (v === null ? tr('nepodarilo sa zistiť') : v.length ? v.join(', ') : none);
  const ready = info !== null && backupOk && sure && reason.trim().length >= 3 && typed.trim().toLowerCase() === info.email.toLowerCase();

  return (
    <dialog ref={ref} aria-label={tr('Zmazať konto')} onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={onClose}>
      {result ? <div className="dlg"><div><h2>{tr('Zmazanie konta')}</h2><div className="muted">{result.target}</div></div>
        <div className={result.state === 'done' ? 'okbox' : 'warn'} role="status">{result.state === 'done' ? tr('Konto je zo servera zmazané.') : result.state === 'failed' ? tr('Konto sa nezmazalo.') : tr('Výsledok nie je istý.')}{result.note && ` ${result.note}`}</div>
        <div className="end"><button className="btn pri" onClick={onClose}>{tr('Zavrieť')}</button></div></div>
      : <div className="dlg">
        <div><h2>{tr('Zmazať konto')}</h2><div className="muted">{info?.email}</div></div>
        <div className="warn">{tr('Zmazanie sa nedá vrátiť späť. Pošta, kalendáre, kontakty aj súbory sa odstránia natrvalo. Bezpečnejšie je nechať konto zatvorené.')}</div>
        {info ? <>
          <div><KV k={tr('Obsah schránky')}>{info.usedBytes === null ? tr('neznámy') : bytes(info.usedBytes)}</KV><KV k={tr('Posledné prihlásenie')}>{date(info.lastLogin)}</KV>
            <KV k={tr('Ďalšie adresy, ktoré zaniknú')}>{list(info.aliases, tr('žiadne'))}</KV><KV k={tr('Je v zoznamoch')}>{list(info.lists, tr('v žiadnom'))}</KV>
            <KV k={tr('Presmerúvajú naň')}>{info.forwardedFrom?.length ? <span className="bad">{list(info.forwardedFrom, '')}</span> : list(info.forwardedFrom, tr('nikto'))}</KV></div>
          <div className="line"><span>{saved || tr('Záloha celej schránky do súboru .tgz')}</span><button className="btn" disabled={busy !== ''} onClick={() => void backup()}>{busy === 'backup' ? tr('Sťahujem…') : tr('Stiahnuť zálohu')}</button></div>
          <label className="check"><input type="checkbox" checked={backupOk} onChange={(e) => setBackupOk(e.target.checked)} />{tr('Zálohu mám uloženú alebo ju nepotrebujem')}</label>
          <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />{tr('Viem, že sa zmazanie nedá vrátiť späť')}</label>
          <label className="field"><span>{tr('Dôvod (zapíše sa do denníka)')}</span><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <label className="field"><span>{tr('Na potvrdenie napíšte ')}{info.email}</span><input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} /></label>
        </> : !error && <div className="muted">{tr('Zisťujem, čo od konta závisí…')}</div>}
        <ErrorBox error={error} />
        <div className="end"><button className="btn" disabled={busy !== ''} onClick={onClose}>{tr('Zrušiť')}</button><button className="btn danger full" disabled={!ready || busy !== ''} onClick={() => void remove()}>{busy === 'delete' ? tr('Mažem…') : tr('Natrvalo zmazať konto')}</button></div>
      </div>}
    </dialog>
  );
}
