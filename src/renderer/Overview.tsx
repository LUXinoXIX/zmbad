import { useEffect, useState } from 'react';
import { alerts, type AlertTarget } from '../shared/alerts';
import type { AccountStatus, CertRow } from '../shared/types';
import { bytes, count, date, ErrorBox, PartView, plural, EditSwitch, Refresh, STATUS, Usage, useLoad } from './lib';
import type { AccountFilter, Go } from './main';
import { tr } from '../shared/i18n';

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
      <header><h1>{tr('Prehľad')}</h1><Refresh s={s} /><EditSwitch /></header>
      <ErrorBox error={s.error} />
      {!d && s.loading && <div className="card muted">{tr('Načítavam údaje zo servera…')}</div>}
      {d && <>
        <div className="row">
          <section className="card w3"><h2>{tr('Vyžaduje pozornosť')}</h2>
            {found!.items.length ? <div>{found!.items.map((x) => <div className="alert" key={x.title + x.note}><div className={`num ${x.level === 'info' ? '' : 'bad'}`}>{x.n}</div><div><div className="strong">{x.title}{x.level === 'bad' && <span className="tag">{tr('Riešte hneď')}</span>}</div><div className="small muted">{x.note}</div></div><button className="link" aria-label={tr`Zobraziť: ${x.title}`} onClick={open[x.to]}>{tr('Zobraziť')}</button></div>)}</div> : <div className="okbox">{tr('Všetko je v poriadku.')}</div>}
            <div className="small muted">{certs === undefined ? tr('Overujem certifikáty ostatných služieb…') : tr('Kontrolujú sa služby, disky, certifikáty, schránky, fronta a kontá.')}{found!.unknown.length > 0 && tr` Nepodarilo sa zistiť: ${found!.unknown.join(', ')}.`}</div>
          </section>
          <section className="card w2"><h2>{tr('Kontá')}</h2>
            <PartView part={d.accounts}>{(a) => <>
              <div><span className="num big">{count(a.total)}</span> <span className="muted">{tr('v ')}{a.domains} {plural(a.domains, tr('doméne'), tr('doménach'), tr('doménach'))}</span></div>
              <div>{(Object.keys(STATUS) as AccountStatus[]).filter((k) => a.byStatus[k]).map((k) => <div className="kv" key={k}><span>{STATUS[k]}</span><span>{count(a.byStatus[k]!)}</span></div>)}</div>
              <div className="sep"><div className="kv"><span>{tr('Obsadené schránkami')}</span><span>{a.usedBytes === null ? tr('neznáme') : bytes(a.usedBytes)}</span></div></div>
            </>}</PartView>
            <div className="kv"><span>{tr('Služby')}</span><span>{!d.services.ok ? tr('neznáme') : (() => { const off = d.services.data.filter((x) => !x.running).length; return off ? <span className="bad">{off} {plural(off, tr('nebeží'), tr('nebežia'), tr('nebeží'))}</span> : <span className="good">{tr('Všetky bežia (')}{d.services.data.length})</span>; })()}</span></div>
          </section>
        </div>
        <section className="card tcard"><h2>{tr('Najplnšie schránky')}</h2>
          <PartView part={d.fullest}>{(rows) => rows.length ? <table><thead><tr><th>{tr('Konto')}</th><th>{tr('Trieda')}</th><th>{tr('Zaplnenie')}</th><th>{tr('Posledné prihlásenie')}</th></tr></thead><tbody>
            {rows.map((a) => <tr key={a.id}><th scope="row"><button className="rowbtn" onClick={() => go({ page: 'accounts', filter: {}, open: a.id })}>{a.email}</button></th><td>{a.cos}</td><td><Usage a={a} /></td><td>{date(a.lastLogin)}</td></tr>)}
          </tbody></table> : <div className="muted">{tr('Žiadna schránka nemá nastavenú kvótu.')}</div>}</PartView>
        </section>
      </>}
    </>
  );
}
