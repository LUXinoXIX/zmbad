import './lang';
import '@fontsource/inter/latin-400.css'; import '@fontsource/inter/latin-ext-400.css';
import '@fontsource/inter/latin-500.css'; import '@fontsource/inter/latin-ext-500.css';
import '@fontsource/inter/latin-600.css'; import '@fontsource/inter/latin-ext-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css'; import '@fontsource/plus-jakarta-sans/latin-ext-700.css';
import './style.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AccountStatus, SessionInfo } from '../shared/types';
import { About } from './About';
import { Accounts } from './Accounts';
import { Diagnostics } from './Diagnostics';
import { Forwards } from './Forwards';
import { JournalPage } from './Journal';
import { EditsContext, Logo } from './lib';
import { Language } from './Language';
import { Lists } from './Lists';
import { Login } from './Login';
import { forgetLog, MailLogPage } from './MailLog';
import { Overview } from './Overview';
import { Resources } from './Resources';
import { Server } from './Server';
import { SettingsPage } from './Settings';
import { UpdateDialog } from './UpdateDialog';
import { tr } from '../shared/i18n';

export interface AccountFilter { status?: AccountStatus; special?: 'full' | 'inactive' }
export type View = { page: 'overview' } | { page: 'accounts'; filter: AccountFilter; open?: string } | { page: 'server' } | { page: 'maillog' } | { page: 'settings'; tab?: 'cert' } | { page: 'lists' } | { page: 'resources' } | { page: 'forwards' } | { page: 'journal' } | { page: 'diagnostics' };
export type Go = (v: View) => void;

const NAV: [View, string][] = [[{ page: 'overview' }, tr('Prehľad')], [{ page: 'accounts', filter: {} }, tr('Kontá')], [{ page: 'lists' }, tr('Distribučné zoznamy')], [{ page: 'resources' }, tr('Zasadačky a zdroje')], [{ page: 'forwards' }, tr('Presmerovania')], [{ page: 'server' }, tr('Server a fronta')], [{ page: 'maillog' }, tr('Záznam pošty')], [{ page: 'settings' }, tr('Nastavenia servera')], [{ page: 'journal' }, tr('Denník zmien')], [{ page: 'diagnostics' }, tr('Diagnostika')]];

function App() {
  const [me, setMe] = useState<SessionInfo | null>(null);
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<{ v: View; n: number }>({ v: { page: 'overview' }, n: 0 });
  const go = useCallback<Go>((v) => setView((p) => ({ v, n: p.n + 1 })), []);
  const [until, setUntil] = useState<number | null>(null);
  const edits = useMemo(() => ({ until, set: (on: boolean) => void window.api.setEdits(on).then((r) => setUntil(r.ok ? r.data : null)) }), [until]);
  useEffect(() => {
    if (until === null) return;
    const t = setTimeout(() => setUntil(null), Math.max(0, until - Date.now()));
    return () => clearTimeout(t);
  }, [until]);
  const [about, setAbout] = useState(false);
  useEffect(() => {
    const f1 = (e: KeyboardEvent) => { if (e.key === 'F1') { e.preventDefault(); void window.api.helpOpen(); } };
    window.addEventListener('keydown', f1);
    return () => window.removeEventListener('keydown', f1);
  }, []);
  const [updating, setUpdating] = useState(false);
  // Tichá inštalácia sa nemá kde ohlásiť, preto sa neúspech ukáže po ďalšom spustení.
  useEffect(() => { void window.api.updateInfo().then((r) => { if (r.ok && r.data.failed) setNotice(tr`Aktualizácia na verziu ${r.data.failed} sa nepodarila. Skúste ju znova, alebo ju stiahnite zo stránky vydania.`); }); }, []);
  const [fresh, setFresh] = useState<string | null>(null);
  // Kontrola novej verzie nezdržiava prácu; keď GitHub nie je dostupný, nič sa neukáže.
  useEffect(() => { if (me) void window.api.updateDaily().then((r) => { if (r.ok) setFresh(r.data.latest); }); }, [me]);
  const leave = useCallback((text: string) => { setUntil(null); forgetLog(); void window.api.logout(); setNotice(text); setMe(null); }, []);
  const onExpired = useCallback(() => leave(tr('Prihlásenie vypršalo. Prihláste sa znova.')), [leave]);
  if (!me) return <Login notice={notice} onDone={(s) => { setMe(s); setNotice(''); go({ page: 'overview' }); }} />;
  const v = view.v;
  return (
    <EditsContext.Provider value={edits}><div className="app">
      <nav aria-label={tr('Hlavné menu')}>
        <div className="brand"><Logo size={46} /><div>Orbita<div className="sub">Administration tool for Zimbra servers</div></div></div>
        {NAV.map(([x, label]) => <button key={x.page} className="nav" aria-current={v.page === x.page ? 'page' : undefined} onClick={() => go(x)}>{label}</button>)}
        {fresh && <div className="fresh" role="status"><div className="strong">{tr('Nová verzia ')}{fresh}</div><button className="link" onClick={() => setUpdating(true)}>{tr('Aktualizovať')}</button></div>}
        <div className="who"><div className="strong">{me.host}</div><div className="small muted">Zimbra {me.version || tr('neznáma verzia')}</div><div className="small muted">{me.adminName}</div><button className="link" onClick={() => leave('')}>{tr('Odhlásiť')}</button></div>
        <div className="foot">
          <button onClick={() => void window.api.helpOpen()}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2.9-1.2 1.8M12 16.8v.1" /></svg>{tr('Pomocník')}</button>
          <button onClick={() => setAbout(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c1-3.8 4-5.6 7.5-5.6s6.5 1.8 7.5 5.6" /></svg>{tr('Autor')}</button>
          <Language ask />
        </div>
      </nav>
      <main key={view.n}>
        {v.page === 'overview' && <Overview go={go} onExpired={onExpired} />}
        {v.page === 'accounts' && <Accounts filter={v.filter} open={v.open} onExpired={onExpired} />}
        {v.page === 'forwards' && <Forwards go={go} onExpired={onExpired} />}
        {v.page === 'lists' && <Lists onExpired={onExpired} />}
        {v.page === 'resources' && <Resources onExpired={onExpired} />}
        {v.page === 'server' && <Server go={go} onExpired={onExpired} />}
        {v.page === 'settings' && <SettingsPage tab={v.tab} onExpired={onExpired} />}
        {v.page === 'maillog' && <MailLogPage onExpired={onExpired} />}
        {v.page === 'journal' && <JournalPage onExpired={onExpired} />}
        {v.page === 'diagnostics' && <Diagnostics onExpired={onExpired} onFresh={setFresh} onUpdate={() => setUpdating(true)} />}
      </main>
      {about && <About onClose={() => setAbout(false)} onFresh={setFresh} onUpdate={() => { setAbout(false); setUpdating(true); }} />}
      {updating && <UpdateDialog onClose={() => setUpdating(false)} />}
    </div></EditsContext.Provider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
