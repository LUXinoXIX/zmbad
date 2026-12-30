import { useEffect, useRef, useState } from 'react';
import { lang } from '../shared/i18n';

/** Prepnutie jazyka spustí program znova. Po prihlásení sa najprv spýta. Text je v cieľovom jazyku, aby mu rozumel ten, kto prepína. */
export function Language({ ask }: { ask: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) ref.current?.showModal(); }, [open]);
  const to = lang() === 'sk' ? 'en' : 'sk';
  const x = to === 'en' ? { button: 'EN', label: 'Switch to English', title: 'Switch to English?', text: 'The program will restart and you will sign in again. Records already in the change log stay in the language they were made in.', no: 'Cancel', yes: 'Switch and restart' }
    : { button: 'SK', label: 'Prepnúť do slovenčiny', title: 'Prepnúť do slovenčiny?', text: 'Program sa spustí znova a prihlásite sa ešte raz. Záznamy, ktoré už sú v denníku zmien, ostanú v jazyku, v ktorom vznikli.', no: 'Zrušiť', yes: 'Prepnúť a spustiť znova' };
  const go = () => void window.api.setLanguage(to);
  return <>
    <button className="lang" lang={to} aria-label={x.label} title={x.label} onClick={() => (ask ? setOpen(true) : go())}>{ask ? x.button : to === 'en' ? 'English' : 'Slovenčina'}</button>
    {open && <dialog ref={ref} lang={to} aria-label={x.title} onClose={() => setOpen(false)}><div className="dlg"><h2>{x.title}</h2><div>{x.text}</div><div className="end"><button className="btn" onClick={() => setOpen(false)}>{x.no}</button><button className="btn pri" onClick={go}>{x.yes}</button></div></div></dialog>}
  </>;
}
