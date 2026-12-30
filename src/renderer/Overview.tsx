import { useEffect, useState } from 'react';
import { alerts, type AlertTarget } from '../shared/alerts';
import type { AccountStatus, CertRow } from '../shared/types';
import { bytes, count, date, ErrorBox, PartView, plural, EditSwitch, Refresh, STATUS, Usage, useLoad } from './lib';
import type { AccountFilter, Go } from './main';

export function Overview({ go, onExpired }: { go: Go; onExpired: () => void }) {
  const s = useLoad((r) => window.api.overview(r), [], onExpired);
  const d = s.data;
  const show = (filter: AccountFilter) => () => go({ page: 'accounts', filter });
  const [certs, setCerts] = useState<CertRow[] | null | undefined>(undefined);
  useEffect(() => { let live = true; void window.api.certs().then((r) => { if (live) setCerts(r.ok ? r.data : null); }); return () => { live = false; }; }, []);
  const found = d ? alerts(d, certs) : null;
  const open: Record<AlertTarget, () => void> = { server: () => go({ page: 'server' }), certs: () => go({ page: 'settings', tab: 'cert' }), full: show({ special: 'full' }), lockout: show({ status: 'lockout' }), inactive: show({ special: 'inactive' }) };
  return (
    <>
      <header><h1>Prehľad</h1><Refresh s={s} /><EditSwitch /></header>
      <ErrorBox error={s.error} />
      {!d && s.loading && <div className="card muted">Načítavam údaje zo servera…</div>}
      {d && <>
        <div className="row">
          <section className="card w3"><h2>Vyžaduje pozornosť</h2>
            {found!.items.length ? <div>{found!.items.map((x) => <div className="alert" key={x.title + x.note}><div className={`num ${x.level === 'info' ? '' : 'bad'}`}>{x.n}</div><div><div className="strong">{x.title}{x.level === 'bad' && <span className="tag">Riešte hneď</span>}</div><div className="small muted">{x.note}</div></div><button className="link" aria-label={`Zobraziť: ${x.title}`} onClick={open[x.to]}>Zobraziť</button></div>)}</div> : <div className="okbox">Všetko je v poriadku.</div>}
            <div className="small muted">{certs === undefined ? 'Overujem certifikáty ostatných služieb…' : 'Kontrolujú sa služby, disky, certifikáty, schránky, fronta a kontá.'}{found!.unknown.length > 0 && ` Nepodarilo sa zistiť: ${found!.unknown.join(', ')}.`}</div>
          </section>
          <section className="card w2"><h2>Kontá</h2>
            <PartView part={d.accounts}>{(a) => <>
              <div><span className="num big">{count(a.total)}</span> <span className="muted">v {a.domains} {plural(a.domains, 'doméne', 'doménach', 'doménach')}</span></div>
              <div>{(Object.keys(STATUS) as AccountStatus[]).filter((k) => a.byStatus[k]).map((k) => <div className="kv" key={k}><span>{STATUS[k]}</span><span>{count(a.byStatus[k]!)}</span></div>)}</div>
              <div className="sep"><div className="kv"><span>Obsadené schránkami</span><span>{a.usedBytes === null ? 'neznáme' : bytes(a.usedBytes)}</span></div></div>
            </>}</PartView>
            <div className="kv"><span>Služby</span><span>{!d.services.ok ? 'neznáme' : (() => { const off = d.services.data.filter((x) => !x.running).length; return off ? <span className="bad">{off} {plural(off, 'nebeží', 'nebežia', 'nebeží')}</span> : <span className="good">Všetky bežia ({d.services.data.length})</span>; })()}</span></div>
          </section>
        </div>
        <section className="card tcard"><h2>Najplnšie schránky</h2>
          <PartView part={d.fullest}>{(rows) => rows.length ? <table><thead><tr><th>Konto</th><th>Trieda</th><th>Zaplnenie</th><th>Posledné prihlásenie</th></tr></thead><tbody>
            {rows.map((a) => <tr key={a.id}><th scope="row"><button className="rowbtn" onClick={() => go({ page: 'accounts', filter: {}, open: a.id })}>{a.email}</button></th><td>{a.cos}</td><td><Usage a={a} /></td><td>{date(a.lastLogin)}</td></tr>)}
          </tbody></table> : <div className="muted">Žiadna schránka nemá nastavenú kvótu.</div>}</PartView>
        </section>
      </>}
    </>
  );
}
