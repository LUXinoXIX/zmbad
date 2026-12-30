import { useEffect, useRef, useState } from 'react';
import type { AppError, UpdateInfo, UpdateProgress } from '../shared/types';
import { bytes, ErrorBox } from './lib';
import { tr } from '../shared/i18n';

/** Ponuka novej verzie: súhlas, sťahovanie s priebehom, inštalácia. Program sa potom sám zatvorí a spustí znova. */
export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [i, setI] = useState<UpdateInfo | null>(null); const [p, setP] = useState<UpdateProgress | null>(null); const [error, setError] = useState<AppError | null>(null);
  useEffect(() => { ref.current?.showModal(); void window.api.updateInfo().then((r) => { if (r.ok) setI(r.data); }); }, []);
  const busy = p !== null;
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void window.api.updateProgress().then((r) => { if (r.ok && r.data.phase !== 'idle') setP((o) => (o ? r.data : o)); }), 300);
    return () => clearInterval(t);
  }, [busy]);
  const start = () => {
    setError(null); setP({ phase: 'download', done: 0, total: 0 });
    void window.api.updateInstall().then((r) => { if (r.ok) setP({ phase: 'install', done: 1, total: 1 }); else { setP(null); if (r.error.code === 'CANCELLED') onClose(); else setError(r.error); } });
  };
  const page = <button className="link" onClick={() => void window.api.updateOpen()}>{tr('Čo je nové')}</button>;
  return (
    <dialog ref={ref} aria-label={tr('Aktualizácia programu')} onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={onClose}><div className="dlg">
      <div><h2>{tr('Aktualizácia programu')}</h2>{i && <div className="muted">{tr`Máte verziu ${i.current}, nová je ${i.available ?? ''}.`}</div>}</div>
      {p?.phase === 'install' ? <div role="status">{tr('Inštalujem novú verziu. Program sa o chvíľu zatvorí a spustí znova.')}</div>
        : p ? <div role="status"><div>{tr('Sťahujem…')} {p.total > 0 && tr`${bytes(p.done)} z ${bytes(p.total)}`}</div><progress aria-label={tr('Priebeh sťahovania')} max={p.total || 1} value={p.done} /></div>
        : i && (i.canInstall ? <div>{tr('Program novú verziu stiahne z GitHubu, overí ju, nainštaluje a spustí sa znova. Potom sa prihlásite ešte raz. Otvorené okná schránok sa zatvoria. Nastavenia a denník zmien ostanú.')}</div>
          : <div>{tr('Túto verziu treba nainštalovať ručne zo stránky vydania.')}</div>)}
      <ErrorBox error={error} />
      {!busy && <div>{page}</div>}
      {p?.phase !== 'install' && <div className="end">
        {p ? <button className="btn" onClick={() => void window.api.updateCancel()}>{tr('Zrušiť')}</button> : <button className="btn" onClick={onClose}>{tr('Neskôr')}</button>}
        {!p && i?.canInstall && <button className="btn pri" onClick={start}>{tr('Stiahnuť a nainštalovať')}</button>}
      </div>}
    </div></dialog>
  );
}
