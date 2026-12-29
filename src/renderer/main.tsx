import '@fontsource/inter/latin-400.css'; import '@fontsource/inter/latin-ext-400.css';
import '@fontsource/inter/latin-500.css'; import '@fontsource/inter/latin-ext-500.css';
import '@fontsource/inter/latin-600.css'; import '@fontsource/inter/latin-ext-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css'; import '@fontsource/plus-jakarta-sans/latin-ext-700.css';
import './style.css';
import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AccountStatus, SessionInfo } from '../shared/types';
import { Accounts } from './Accounts';
import { Diagnostics } from './Diagnostics';
import { Logo } from './lib';
import { Login } from './Login';
import { Overview } from './Overview';
import { Server } from './Server';

export interface AccountFilter { status?: AccountStatus; special?: 'full' | 'inactive' }
export type View = { page: 'overview' } | { page: 'accounts'; filter: AccountFilter; open?: string } | { page: 'server' } | { page: 'diagnostics' };
export type Go = (v: View) => void;

const NAV: [View, string][] = [[{ page: 'overview' }, 'Prehľad'], [{ page: 'accounts', filter: {} }, 'Kontá'], [{ page: 'server' }, 'Server a fronta'], [{ page: 'diagnostics' }, 'Diagnostika']];

function App() {
  const [me, setMe] = useState<SessionInfo | null>(null);
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<{ v: View; n: number }>({ v: { page: 'overview' }, n: 0 });
  const go = useCallback<Go>((v) => setView((p) => ({ v, n: p.n + 1 })), []);
  const leave = useCallback((text: string) => { void window.api.logout(); setNotice(text); setMe(null); }, []);
  const onExpired = useCallback(() => leave('Prihlásenie vypršalo. Prihláste sa znova.'), [leave]);
  if (!me) return <Login notice={notice} onDone={(s) => { setMe(s); setNotice(''); go({ page: 'overview' }); }} />;
  const v = view.v;
  return (
    <div className="app">
      <nav aria-label="Hlavné menu">
        <div className="brand"><Logo />Orbita Správa</div>
        {NAV.map(([x, label]) => <button key={x.page} className="nav" aria-current={v.page === x.page ? 'page' : undefined} onClick={() => go(x)}>{label}</button>)}
        <div className="who"><div className="strong">{me.host}</div><div className="small muted">Zimbra {me.version || 'neznáma verzia'}</div><div className="small muted">{me.adminName}</div><button className="link" onClick={() => leave('')}>Odhlásiť</button></div>
      </nav>
      <main key={view.n}>
        {v.page === 'overview' && <Overview go={go} onExpired={onExpired} />}
        {v.page === 'accounts' && <Accounts filter={v.filter} open={v.open} onExpired={onExpired} />}
        {v.page === 'server' && <Server onExpired={onExpired} />}
        {v.page === 'diagnostics' && <Diagnostics onExpired={onExpired} />}
      </main>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
