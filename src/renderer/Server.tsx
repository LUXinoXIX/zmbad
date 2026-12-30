import { useState } from 'react';
import { age, bytes, count, date, ErrorBox, KV, PartView, QUEUES, EditSwitch, Refresh, useLoad } from './lib';

const NOTE: Record<string, string> = { mailbox: 'schránky', mta: 'doručovanie', ldap: 'adresár', proxy: 'vstupná brána', antispam: 'filter', antivirus: 'filter', opendkim: 'podpis pošty', logger: 'záznamy', stats: 'štatistiky', memcached: 'medzipamäť', spell: 'pravopis', snmp: 'dohľad' };

export function Server({ onExpired }: { onExpired: () => void }) {
  const s = useLoad(() => window.api.server(), [], onExpired);
  const [queue, setQueue] = useState<string | null>(null);
  const d = s.data;
  const days = d ? Math.floor((Date.parse(d.cert.validTo) - Date.now()) / 86_400_000) : 0;
  return (
    <>
      <header><h1>Server a fronta</h1><Refresh s={s} /><EditSwitch /></header>
      <ErrorBox error={s.error} />
      {!d && s.loading && <div className="card muted">Načítavam údaje zo servera…</div>}
      {d && <>
        <div className="row">
          <section className="card w3"><h2>Služby</h2><PartView part={d.services}>{(rows) => <div className="svc">
            {rows.map((x) => <div key={`${x.server}/${x.service}`}><span>{x.service} <span className="small muted">{NOTE[x.service]}</span></span><span className={x.running ? 'good' : 'bad'}>{x.running ? 'Beží' : 'Nebeží'}</span></div>)}
          </div>}</PartView></section>
          <section className="card w2"><h2>Úložisko a certifikát</h2>
            <PartView part={d.disks}>{(rows) => <>{rows.map((x) => <div key={x.name}><div className="kv"><span>{x.name}</span><span>{count(Math.round(x.usedPercent))} %{x.usedBytes !== null && x.totalBytes !== null && ` (${bytes(x.usedBytes)} z ${bytes(x.totalBytes)})`}</span></div><progress className={x.usedPercent >= 85 ? 'hot' : ''} max={100} value={x.usedPercent} aria-label={`Disk ${x.name}`} /></div>)}</>}</PartView>
            <div className="sep"><KV k="Certifikát platí do"><span className={days < 30 ? 'bad' : ''}>{date(Date.parse(d.cert.validTo), false)}</span></KV><KV k="Verzia Zimbry">{d.version || 'neznáma'}</KV></div>
            {d.unsupported && <div className="warn">Táto verzia Zimbry už nedostáva bezpečnostné opravy.</div>}
          </section>
        </div>
        <section className="card"><h2>Poštová fronta</h2><PartView part={d.queue}>{(rows) => <div className="bar">
          {rows.map((q) => <button key={q.name} className="btn" aria-pressed={queue === q.name} onClick={() => setQueue(q.name)}>{QUEUES[q.name] ?? q.name} {count(q.count)}</button>)}
        </div>}</PartView>{!queue && d.queue.ok && <div className="muted">{d.queue.data.every((q) => q.count === 0) ? 'Fronta je prázdna, na doručenie nečaká žiadna správa.' : 'Kliknutím na frontu zobrazíte správy v nej.'}</div>}</section>
        {queue && <Queue key={queue} name={queue} onExpired={onExpired} />}
      </>}
    </>
  );
}

function Queue({ name, onExpired }: { name: string; onExpired: () => void }) {
  const s = useLoad(() => window.api.queue(name), [name], onExpired);
  if (!s.data) return <section className="card">{s.error ? <ErrorBox error={s.error} /> : <span className="muted">Server prehľadáva frontu, môže to chvíľu trvať…</span>}</section>;
  if (!s.data.items.length) return <section className="card muted">Vo fronte nie sú žiadne správy.</section>;
  return (
    <section className="card tcard"><table><thead><tr><th>Odosielateľ</th><th>Príjemca</th><th>Čaká</th><th>Veľkosť</th><th>Dôvod</th></tr></thead><tbody>
      {s.data.items.map((i) => <tr key={i.id}><th scope="row">{i.from || 'systémová správa'}</th><td>{i.to}</td><td>{age(i.receivedAt)}</td><td>{i.sizeBytes === null ? '' : bytes(i.sizeBytes)}</td><td>{i.reason}</td></tr>)}
    </tbody></table><div className="pages small muted"><span>Zobrazené {count(s.data.items.length)} z {count(s.data.total)}</span></div></section>
  );
}
