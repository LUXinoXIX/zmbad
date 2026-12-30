import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppError, LogDetail, LogFilter, LogInfo, LogPage, LogResult, LogRow, LogSetup, Result } from '../shared/types';
import { bytes, count, date, ErrorBox, KV } from './lib';

const RESULT: Record<LogResult, string> = { delivered: 'Doručené', deferred: 'Odložené', bounced: 'Vrátené', blocked: 'Zablokované filtrom', rejected: 'Odmietnuté', queued: 'Vo fronte' };
const DIR = { in: 'Zvonku', out: 'Von', inner: 'V rámci firmy' };
const EMPTY = { text: '', from: '', to: '', result: '', dir: '', since: '', until: '' };
type Form = typeof EMPTY;
const toFilter = (f: Form): LogFilter => ({ ...f, result: f.result as LogFilter['result'], dir: f.dir as LogFilter['dir'], since: f.since ? new Date(f.since).getTime() : null, until: f.until ? new Date(f.until).getTime() + 59_999 : null });
const sender = (r: LogRow) => (!r.known ? 'neznámy' : r.from || 'systémová správa');
/** Zostane po celý beh programu, aby sa záznam po prepnutí obrazovky nemusel čítať znova. */
let kept: { info: LogInfo; form: Form } | null = null;
export const forgetLog = () => { kept = null; };

export function MailLogPage({ onExpired }: { onExpired: () => void }) {
  const [setup, setSetup] = useState<LogSetup | null>(null);
  const [info, setInfo] = useState<LogInfo | null>(kept?.info ?? null);
  const [form, setForm] = useState<Form>(kept?.form ?? EMPTY);
  const [page, setPage] = useState<LogPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [days, setDays] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState<LogDetail | null>(null);
  const [connecting, setConnecting] = useState(false);
  const turn = useRef(0);
  const failed = useCallback((e: AppError) => { if (/^service\.AUTH_/.test(e.code)) onExpired(); else setError(e); }, [onExpired]);
  const refresh = useCallback(() => void window.api.logSetup().then((r) => { if (r.ok) setSetup(r.data); else failed(r.error); }), [failed]);
  useEffect(refresh, [refresh]);
  useEffect(() => { if (info) kept = { info, form }; }, [info, form]);
  useEffect(() => {
    if (!info) return;
    const my = ++turn.current;
    const t = setTimeout(() => void window.api.logPage(toFilter(form), offset).then((r) => { if (my !== turn.current) return; if (r.ok) setPage(r.data); else failed(r.error); }), 200);
    return () => clearTimeout(t);
  }, [info, form, offset, failed]);

  async function load(from: { days: number } | 'file') {
    setBusy(true); setError(null); setNote('');
    const r = await window.api.logLoad(from);
    setBusy(false);
    if (!r.ok) failed(r.error);
    else if (r.data) { setPage(null); setOffset(0); setForm(EMPTY); setInfo(r.data); }
  }
  const set = (k: keyof Form, v: string) => { setOffset(0); setForm((f) => ({ ...f, [k]: v })); };
  const filtered = JSON.stringify(form) !== JSON.stringify(EMPTY);
  const save = () => void window.api.logExport(toFilter(form)).then((r) => { if (!r.ok) failed(r.error); else if (r.data !== null) setNote(`Uložených riadkov: ${count(r.data)}.`); });
  const all = page ? Object.values(page.counts).reduce((a, b) => a + b, 0) : 0;
  return (
    <>
      <header><h1>Záznam pošty</h1>{info && <button className="btn" disabled={!page?.total} onClick={save}>Uložiť do CSV</button>}</header>
      <section className="card">
        <div className="bar mid">
          {setup?.ready && <><select aria-label="Obdobie" value={days} onChange={(e) => setDays(e.target.value)}><option value="1">Dnes</option><option value="3">Posledné 3 dni</option><option value="7">Posledných 7 dní</option><option value="30">Posledných 30 dní</option></select>
            <button className="btn pri" disabled={busy} onClick={() => void load({ days: Number(days) })}>{busy ? 'Čítam záznam…' : 'Načítať zo servera'}</button></>}
          {setup && !setup.ready && <button className="btn pri" disabled={busy} onClick={() => setConnecting(true)}>Nastaviť čítanie zo servera</button>}
          <button className="btn" disabled={busy} onClick={() => void load('file')}>Otvoriť zo súboru</button>
          {setup?.ready && <button className="link" onClick={() => setConnecting(true)}>Pripojenie</button>}
        </div>
        {info ? <div className="muted">Načítané {info.source}: {count(info.rows)} doručení{info.from !== null && `, od ${date(info.from)} do ${date(info.to)}`}.{info.truncated && ' Záznam je veľmi dlhý, najstaršia časť alebo podrobnosti chýbajú.'}</div>
          : <div className="muted">Záznam ukazuje, kto komu písal a ako to dopadlo. Obsah správ v ňom nie je. Každé načítanie a export sa zapíše do denníka zmien.</div>}
      </section>
      {note && <div className="okbox" role="status">{note}</div>}
      <ErrorBox error={error} />
      {info && <>
        <div className="bar">
          <input type="search" aria-label="Hľadať v zázname" placeholder="Hľadať: adresa, dôvod, číslo správy…" value={form.text} onChange={(e) => set('text', e.target.value)} />
          <input type="search" aria-label="Odosielateľ" placeholder="Odosielateľ" value={form.from} onChange={(e) => set('from', e.target.value)} />
          <input type="search" aria-label="Príjemca" placeholder="Príjemca alebo zoznam" value={form.to} onChange={(e) => set('to', e.target.value)} />
        </div>
        <div className="bar mid">
          <label className="when">Od <input type="datetime-local" value={form.since} onChange={(e) => set('since', e.target.value)} /></label><label className="when">Do <input type="datetime-local" value={form.until} onChange={(e) => set('until', e.target.value)} /></label>
          <select aria-label="Smer" value={form.dir} onChange={(e) => set('dir', e.target.value)}><option value="">Každý smer</option>{Object.entries(DIR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          {filtered && <button className="link" onClick={() => { setOffset(0); setForm(EMPTY); }}>Zrušiť filtre</button>}
        </div>
        {page && <div className="bar tight" role="group" aria-label="Výsledok"><button className="btn" aria-pressed={form.result === ''} onClick={() => set('result', '')}>Všetky {count(all)}</button>{(Object.keys(RESULT) as LogResult[]).filter((k) => page.counts[k] || form.result === k).map((k) => <button key={k} className="btn" aria-pressed={form.result === k} onClick={() => set('result', k)}>{RESULT[k]} {count(page.counts[k])}</button>)}</div>}
        <section className="card tcard">
          {!page ? <div className="pages muted">Pripravujem…</div> : page.rows.length ? <table><thead><tr><th>Čas</th><th>Odosielateľ</th><th>Príjemca</th><th>Výsledok</th></tr></thead><tbody>
            {page.rows.map((r) => <tr key={r.id} className="click" onClick={() => void window.api.logDetail(r.id).then((x) => { if (x.ok) setOpen(x.data); else failed(x.error); })}>
              <td className="nowrap">{date(r.at)}</td><td className={r.from ? '' : 'muted'}>{sender(r)}</td><th scope="row"><button className="rowbtn">{r.to || 'neuvedený'}</button>{r.origTo && <div className="small muted addr">cez {r.origTo}</div>}</th>
              <td><span className={r.result === 'delivered' ? 'good' : r.result === 'queued' ? 'strong' : 'bad'}>{RESULT[r.result]}</span>{r.reason && <div className="small muted clip">{r.reason}</div>}</td></tr>)}
          </tbody></table> : <div className="pages muted">Týmto podmienkam nič nezodpovedá.</div>}
          {page && page.total > 100 && <div className="pages small muted"><span>{count(offset + 1)} až {count(Math.min(offset + 100, page.total))} z {count(page.total)}</span><button className="btn" disabled={!offset} onClick={() => setOffset(offset - 100)}>Novšie</button><button className="btn" disabled={offset + 100 >= page.total} onClick={() => setOffset(offset + 100)}>Staršie</button></div>}
        </section>
      </>}
      {open && <DetailDialog d={open} onClose={() => setOpen(null)} />}
      {connecting && setup && <ConnectDialog setup={setup} onClose={() => { setConnecting(false); refresh(); }} />}
    </>
  );
}

function DetailDialog({ d, onClose }: { d: LogDetail; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className="wide" aria-label="Detail správy" onClose={onClose}><div className="dlg">
      <div><h2>{RESULT[d.result]}</h2><div className="muted">{date(d.at)}</div></div>
      <div><KV k="Odosielateľ">{sender(d)}</KV><KV k="Príjemca">{d.to || 'neuvedený'}</KV>{d.origTo && <KV k="Poslané na zoznam alebo ďalšiu adresu">{d.origTo}</KV>}<KV k="Smer">{DIR[d.dir]}</KV>
        {d.size !== null && <KV k="Veľkosť">{bytes(d.size)}</KV>}{d.client && <KV k="Prišla z">{d.client}</KV>}{d.user && <KV k="Prihlásený používateľ">{d.user}</KV>}{d.relay && d.relay !== 'none' && <KV k="Odovzdaná serveru">{d.relay}</KV>}
        {d.score && <KV k="Body antispamu">{d.score}</KV>}{d.tries > 1 && <KV k="Pokusy o doručenie">{d.tries}</KV>}{d.msgId && <KV k="Číslo správy">{d.msgId}</KV>}</div>
      {d.answer && <div className={d.result === 'delivered' ? 'okbox' : 'warn'}>{d.answer}</div>}
      <details><summary>Celá cesta správy ({d.lines.length} riadkov záznamu)</summary><pre className="rawlog">{d.lines.join('\n')}</pre></details>
      <div className="end"><button className="btn pri" onClick={() => ref.current?.close()}>Zavrieť</button></div>
    </div></dialog>
  );
}

function ConnectDialog({ setup, onClose }: { setup: LogSetup; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [host, setHost] = useState(setup.host); const [port, setPort] = useState(String(setup.port)); const [user, setUser] = useState(setup.user);
  const [script, setScript] = useState(''); const [copied, setCopied] = useState(false);
  const [key, setKey] = useState<{ fingerprint: string; changed: boolean } | null>(null); const [same, setSame] = useState(false);
  const [done, setDone] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<AppError | null>(null);
  useEffect(() => ref.current?.showModal(), []);
  async function call<T>(f: () => Promise<Result<T>>, then: (d: T) => void | Promise<void>) { setBusy(true); setError(null); const r = await f(); if (r.ok) await then(r.data); else setError(r.error); setBusy(false); }
  const connect = () => call(() => window.api.logConnect(), (d) => { if (d.state === 'ok') { setDone(true); setKey(null); } else { setSame(false); setKey({ fingerprint: d.fingerprint, changed: d.changed }); } });
  return (
    <dialog ref={ref} className="wide" aria-label="Čítanie záznamu zo servera" onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={onClose}><div className="dlg">
      <div><h2>Čítanie záznamu zo servera</h2><div className="muted">Cez SSH, len na čítanie. Nastavuje sa raz.</div></div>
      {done ? <><div className="okbox" role="status">Pripojenie funguje. Záznam načítate tlačidlom „Načítať zo servera“.</div><div className="end"><button className="btn pri" onClick={() => ref.current?.close()}>Zavrieť</button></div></>
      : key ? <>
        {key.changed && <div className="warn"><strong>Kľúč servera je iný než naposledy.</strong> Ak sa server nepreinštaloval, nepokračujte a overte to.</div>}
        <div>Porovnajte tento odtlačok s riadkami, ktoré vypísali príkazy na serveri. Jeden z nich musí byť rovnaký.</div>
        <div className="fp"><code>{key.fingerprint}</code></div>
        <label className="check"><input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />Odtlačok je rovnaký ako na serveri</label>
        <ErrorBox error={error} />
        <div className="end"><button className="btn" disabled={busy} onClick={() => setKey(null)}>Späť</button><button className="btn pri" disabled={!same || busy} onClick={() => void call(() => window.api.logTrust(key.fingerprint), connect)}>Dôverovať a pripojiť</button></div>
      </> : <>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); void call(() => window.api.logPrepare(host, Number(port), user.trim()), (s) => { setScript(s); setCopied(false); }); }}>
          <div className="three"><label className="field"><span>Adresa servera</span><input type="text" value={host} onChange={(e) => setHost(e.target.value)} spellCheck={false} required /></label><label className="field"><span>Port SSH</span><input type="text" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} required /></label><label className="field"><span>Nový používateľ na serveri</span><input type="text" value={user} onChange={(e) => setUser(e.target.value)} spellCheck={false} required /></label></div>
          <div className="end"><button className="btn" disabled={busy}>{script ? 'Pripraviť znova' : 'Pripraviť príkazy'}</button></div>
        </form>
        {script && <><div>Prihláste sa na server ako <strong>root</strong> a spustite tieto príkazy. Vytvoria používateľa, ktorý smie len prečítať poštový záznam.</div>
          <pre className="rawlog">{script}</pre>
          <div className="line"><span className="small muted">Kľúč programu je v tomto počítači zašifrovaný. Heslo sa nepoužíva.</span><button className="btn" onClick={() => void window.api.copyText(script).then(() => setCopied(true))}>{copied ? 'Skopírované' : 'Kopírovať príkazy'}</button></div></>}
        <ErrorBox error={error} />
        <div className="end">{setup.publicKey && <button className="btn danger" disabled={busy} onClick={() => void call(() => window.api.logForget(), () => ref.current?.close())}>Zrušiť pripojenie</button>}<button className="btn" disabled={busy} onClick={() => ref.current?.close()}>Zavrieť</button><button className="btn pri" disabled={busy || (!script && !setup.publicKey)} onClick={() => void connect()}>{busy ? 'Pripájam…' : 'Vyskúšať spojenie'}</button></div>
      </>}
    </div></dialog>
  );
}
