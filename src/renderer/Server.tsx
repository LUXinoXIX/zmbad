import { useEffect, useState } from 'react';
import { Graphs } from './Graphs';
import type { Go } from './main';
import type { AppError, JournalEntry, QueueOp, Result } from '../shared/types';
import { age, bytes, count, date, ErrorBox, KV, PartView, QUEUES, EditSwitch, Refresh, useEdits, useLoad } from './lib';
import { tr } from '../shared/i18n';

const NOTE: Record<string, string> = { mailbox: tr('schránky'), mta: tr('doručovanie'), ldap: tr('adresár'), proxy: tr('vstupná brána'), antispam: 'filter', antivirus: 'filter', opendkim: tr('podpis pošty'), logger: tr('záznamy'), stats: tr('štatistiky'), memcached: tr('medzipamäť'), spell: 'pravopis', snmp: tr('dohľad') };

export function Server({ go, onExpired }: { go: Go; onExpired: () => void }) {
  const s = useLoad(() => window.api.server(), [], onExpired);
  const [queue, setQueue] = useState<string | null>(null);
  const d = s.data;
  const days = d ? Math.floor((Date.parse(d.cert.validTo) - Date.now()) / 86_400_000) : 0;
  return (
    <>
      <header><h1>{tr('Server a fronta')}</h1><Refresh s={s} /><EditSwitch /></header>
      <ErrorBox error={s.error} />
      {!d && s.loading && <div className="card muted">{tr('Načítavam údaje zo servera…')}</div>}
      {d && <>
        <div className="row">
          <section className="card w3"><h2>{tr('Služby')}</h2><PartView part={d.services}>{(rows) => <div className="svc">
            {rows.map((x) => <div key={`${x.server}/${x.service}`}><span>{x.service} <span className="small muted">{NOTE[x.service]}</span></span><span className={x.running ? 'good' : 'bad'}>{x.running ? tr('Beží') : tr('Nebeží')}</span></div>)}
          </div>}</PartView></section>
          <section className="card w2"><h2>{tr('Úložisko a certifikát')}</h2>
            <PartView part={d.disks}>{(rows) => <>{rows.map((x) => <div key={x.name}><div className="kv"><span>{x.name}</span><span>{count(Math.round(x.usedPercent))} %{x.usedBytes !== null && x.totalBytes !== null && tr` (${bytes(x.usedBytes)} z ${bytes(x.totalBytes)})`}</span></div><progress className={x.usedPercent >= 85 ? 'hot' : ''} max={100} value={x.usedPercent} aria-label={tr`Disk ${x.name}`} /></div>)}</>}</PartView>
            <div className="sep"><KV k={tr('Certifikát platí do')}><span className={days < 30 ? 'bad' : ''}>{date(Date.parse(d.cert.validTo), false)}</span></KV><KV k={tr('Verzia Zimbry')}>{d.version || tr('neznáma')}</KV></div>
            {d.unsupported && <div className="warn">{tr('Táto verzia Zimbry už nedostáva bezpečnostné opravy.')}</div>}
          </section>
        </div>
        <section className="card"><h2>{tr('Pošta za posledných 24 hodín')}</h2><PartView part={d.flow}>{(f) => <div className="flow">
          <div><span className="num big">{count(f.delivered)}</span><div className="muted">{tr('správ prešlo serverom')}</div></div><div><span className="num big">{count(f.spam)}</span><div className="muted">{tr('zastavených ako spam')}</div></div><div><span className="num big">{count(f.virus)}</span><div className="muted">{tr('zastavených s vírusom')}</div></div>
          <div><div className={f.lastAt ? 'good' : 'bad'}>{f.lastAt ? tr('Pošta chodí') : tr('Žiadna pošta neprešla')}</div><div className="muted">{f.lastAt ? tr`naposledy ${date(f.lastAt)}` : tr('skontrolujte službu mta')}</div></div>
        </div>}</PartView></section>
        <section className="card"><div className="line"><h2>{tr('Poštová fronta')}</h2><button className="btn" onClick={() => go({ page: 'maillog' })}>{tr('Záznam pošty')}</button></div><PartView part={d.queue}>{(rows) => <div className="bar">
          {rows.map((q) => <button key={q.name} className="btn" aria-pressed={queue === q.name} onClick={() => setQueue(q.name)}>{QUEUES[q.name] ?? q.name} {count(q.count)}</button>)}
        </div>}</PartView>{!queue && d.queue.ok && <div className="muted">{d.queue.data.every((q) => q.count === 0) ? tr('Fronta je prázdna, na doručenie nečaká žiadna správa. Bežná pošta cez ňu prejde za zlomok sekundy, ostávajú v nej len správy, ktoré sa nedarí doručiť.') : tr('Kliknutím na frontu zobrazíte správy v nej.')}</div>}</section>
        {queue && <Queue key={queue} name={queue} stamp={d} onChanged={s.reload} onExpired={onExpired} />}
        <Graphs onExpired={onExpired} />
      </>}
    </>
  );
}

const OPS: Record<QueueOp, { label: string; ask: string }> = {
  hold: { label: tr('Zadržať'), ask: tr('Správy sa prestanú doručovať, kým ich neuvoľníte.') }, release: { label: tr('Uvoľniť'), ask: tr('Správy sa začnú znova doručovať.') },
  requeue: { label: tr('Zaradiť znova'), ask: tr('Správy prejdú celým spracovaním odznova.') }, delete: { label: tr('Zmazať'), ask: tr('Správy sa nedoručia a nedajú sa vrátiť. Odosielateľ sa o tom nedozvie.') },
};

function Queue({ name, stamp, onChanged, onExpired }: { name: string; stamp: object; onChanged: () => void; onExpired: () => void }) {
  const s = useLoad(() => window.api.queue(name), [name, stamp], onExpired);
  const edits = useEdits();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<QueueOp | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [note, setNote] = useState('');
  const items = s.data?.items ?? [];
  useEffect(() => setPicked((p) => new Set([...p].filter((i) => items.some((x) => x.id === i)))), [s.data]); // eslint-disable-line react-hooks/exhaustive-deps
  async function run(call: () => Promise<Result<JournalEntry>>) {
    setBusy(true); setError(null); setNote('');
    const r = await call();
    setBusy(false); setAsk(null);
    if (r.ok) setNote(r.data.state === 'done' ? tr('Hotovo.') : r.data.note ?? ''); else if (/^service\.AUTH_/.test(r.error.code)) onExpired(); else setError(r.error);
    onChanged();
  }
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });
  const ops: QueueOp[] = name === 'hold' ? ['release', 'delete'] : ['hold', 'requeue', 'delete'];
  if (!s.data) return <section className="card">{s.error ? <ErrorBox error={s.error} /> : <span className="muted">{tr('Server prehľadáva frontu, môže to chvíľu trvať…')}</span>}</section>;
  return (
    <>
      {note && <div className="okbox" role="status">{note}</div>}<ErrorBox error={error ?? s.error} />
      {!items.length ? <section className="card muted">{s.data.total ? tr`Vo fronte je ${count(s.data.total)} správ, server ich ešte číta. Obnovte údaje o chvíľu.` : tr('Vo fronte nie sú žiadne správy.')}</section> : <section className="card tcard"><table><thead><tr>{edits && <th><input type="checkbox" aria-label={tr('Vybrať všetky')} checked={picked.size === items.length} onChange={(e) => setPicked(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())} /></th>}<th>{tr('Odosielateľ')}</th><th>{tr('Príjemca')}</th><th>{tr('Čaká')}</th><th>{tr('Veľkosť')}</th><th>{tr('Dôvod')}</th></tr></thead><tbody>
        {items.map((i) => <tr key={i.id}>{edits && <td><input type="checkbox" aria-label={tr`Vybrať správu od ${i.from}`} checked={picked.has(i.id)} onChange={() => toggle(i.id)} /></td>}<th scope="row">{i.from === 'MAILER-DAEMON' || !i.from ? tr('systémová správa') : i.from}</th><td>{i.to}</td><td className="nowrap">{age(i.receivedAt)}</td><td className="nowrap">{i.sizeBytes === null ? '' : bytes(i.sizeBytes)}</td><td>{i.reason}</td></tr>)}
      </tbody></table><div className="pages small muted"><span>{tr('Zobrazené ')}{count(items.length)}{tr(' z ')}{count(s.data.total)}</span></div>
        {edits && (ask ? <div className="pages"><span className="strong">{OPS[ask].label}: {picked.size}. {OPS[ask].ask}</span><button className="btn" disabled={busy} onClick={() => setAsk(null)}>{tr('Zrušiť')}</button><button className={`btn ${ask === 'delete' ? 'danger full' : 'pri'}`} disabled={busy} onClick={() => void run(() => window.api.queueAction(name, ask, [...picked]))}>{busy ? tr('Pracujem…') : tr('Potvrdiť')}</button></div>
          : <div className="pages"><span className="muted">{tr('Vybrané: ')}{picked.size}</span>{ops.map((o) => <button key={o} className={`btn ${o === 'delete' ? 'danger' : ''}`} disabled={!picked.size || busy} onClick={() => setAsk(o)}>{OPS[o].label}</button>)}{name === 'deferred' && <button className="btn pri" disabled={busy} onClick={() => void run(() => window.api.queueFlush())}>{tr('Doručiť všetko hneď')}</button>}</div>)}
      </section>}
    </>
  );
}
