import type { AccountStatus } from '../shared/types';
import { bytes, count, date, ErrorBox, PartView, plural, EditSwitch, Refresh, STATUS, Usage, useLoad } from './lib';
import type { AccountFilter, Go } from './main';

export function Overview({ go, onExpired }: { go: Go; onExpired: () => void }) {
  const s = useLoad((r) => window.api.overview(r), [], onExpired);
  const d = s.data;
  const line = (n: number, title: string, note: string, f: () => void) => (
    <div className="alert"><div className={`num ${n ? 'bad' : ''}`}>{count(n)}</div><div><div className="strong">{title}</div><div className="small muted">{note}</div></div>{n > 0 && <button className="link" onClick={f}>Zobraziť</button>}</div>
  );
  const show = (filter: AccountFilter) => () => go({ page: 'accounts', filter });
  return (
    <>
      <header><h1>Prehľad</h1><Refresh s={s} /><EditSwitch /></header>
      <ErrorBox error={s.error} />
      {!d && s.loading && <div className="card muted">Načítavam údaje zo servera…</div>}
      {d && <>
        <div className="row">
          <section className="card w3"><h2>Vyžaduje pozornosť</h2><div>
            {d.almostFull.ok ? line(d.almostFull.data, 'Schránky zaplnené nad 95 %', 'Čoskoro prestanú prijímať poštu', show({ special: 'full' })) : <div className="alert muted">{d.almostFull.error}</div>}
            {d.queue.ok ? line(d.queue.data.find((q) => q.name === 'deferred')?.count ?? 0, 'Odložené správy vo fronte', 'Nepodarilo sa ich doručiť na prvý pokus', () => go({ page: 'server' })) : <div className="alert muted">{d.queue.error}</div>}
            {d.accounts.ok && <>
              {line(d.accounts.data.byStatus.lockout ?? 0, 'Kontá uzamknuté po zlých heslách', 'Server ich odomkne sám po nastavenom čase', show({ status: 'lockout' }))}
              {line(d.accounts.data.inactive.count, 'Aktívne kontá bez prihlásenia 180 dní', d.accounts.data.inactive.bytes ? `Spolu zaberajú ${bytes(d.accounts.data.inactive.bytes)}` : 'Zvážte ich zatvorenie', show({ special: 'inactive' }))}
            </>}
          </div></section>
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
