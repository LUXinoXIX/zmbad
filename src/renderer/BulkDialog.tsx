import { useEffect, useRef, useState } from 'react';
import type { AppError, BulkItem, BulkRequest, BulkStatus, EditOptions, Result } from '../shared/types';
import { count, ErrorBox, plural, readText } from './lib';
import { tr } from '../shared/i18n';

const GB = 1024 ** 3;
const STATE: Record<BulkItem['state'], string> = { ready: tr('Pripravené'), skip: tr('Vynechá sa'), done: tr('Hotovo'), failed: tr('Nevykonané'), unsure: tr('Neisté'), stopped: tr('Nezačaté') };
const konta = (n: number) => `${count(n)} ${plural(n, tr('konto'), tr('kontá'), tr('kont'))}`;

/** ids = hromadná zmena vybraných kont, null = import z CSV */
export function BulkDialog({ ids, onClose, onChanged, onExpired }: { ids: string[] | null; onClose: () => void; onChanged: () => void; onExpired: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [st, setSt] = useState<BulkStatus | null>(null);
  const [busy, setBusy] = useState<'' | 'plan' | 'apply'>('');
  const [error, setError] = useState<AppError | null>(null);
  const [options, setOptions] = useState<EditOptions | null>(null);
  const [what, setWhat] = useState<'quota' | 'cos' | 'status'>('quota');
  const [mode, setMode] = useState('own'); const [quota, setQuota] = useState(''); const [cos, setCos] = useState(''); const [status, setStatus] = useState('locked');
  const [text, setText] = useState(''); const [must, setMust] = useState(true); const [note, setNote] = useState(''); const [saved, setSaved] = useState(false);
  const failed = (e: AppError) => { if (/^service\.AUTH_/.test(e.code)) onExpired(); else setError(e); };
  useEffect(() => { ref.current?.showModal(); void window.api.editOptions().then((r) => { if (r.ok) setOptions(r.data); else failed(r.error); }); return () => { void window.api.bulkClear(); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void window.api.bulkStatus().then((r) => { if (r.ok && r.data) setSt((o) => (o?.phase === 'finished' || (o?.phase === 'ready' && r.data!.phase === 'checking') ? o : r.data)); }), 400);
    return () => clearInterval(t);
  }, [busy]);

  async function run(kind: 'plan' | 'apply', call: () => Promise<Result<BulkStatus>>) {
    setBusy(kind); setError(null); setNote('');
    const r = await call();
    setBusy('');
    if (r.ok) setSt(r.data); else { if (kind === 'plan') setSt(null); failed(r.error); }
    if (kind === 'apply') onChanged();
  }
  function check() {
    let req: BulkRequest;
    if (ids === null) req = { kind: 'import', text, mustChange: must };
    else if (what === 'quota') {
      const gb = Number(quota.replace(/\s/g, '').replace(',', '.'));
      if (mode === 'own' && !(gb > 0 && gb < 1_000_000)) { setError({ code: 'QUOTA', message: tr('Zadajte kvótu v GB, napríklad 10 alebo 2,5.') }); return; }
      req = { kind: 'modify', ids, attrs: { zimbraMailQuota: mode === 'cos' ? '' : mode === 'none' ? '0' : String(Math.round(gb * GB)) } };
    } else req = { kind: 'modify', ids, attrs: what === 'cos' ? { zimbraCOSId: cos } : { zimbraAccountStatus: status } };
    void run('plan', () => window.api.bulkPlan(req));
  }
  const n = (s: BulkItem['state']) => st?.items.filter((i) => i.state === s).length ?? 0;
  const warned = new Map<string, number>();
  if (st?.phase === 'ready') for (const i of st.items) for (const w of i.warnings) warned.set(w, (warned.get(w) ?? 0) + 1);
  const running = busy === 'apply'; const finished = st?.phase === 'finished'; const ready = st?.phase === 'ready' && !busy;
  const close = () => { if (st?.passwords && !saved && finished && note !== 'heslá') { setNote('heslá'); return; } onClose(); };
  const savePasswords = async () => { const r = await window.api.savePasswords(); if (!r.ok) failed(r.error); else if (r.data !== null) { setSaved(true); setNote(''); } };

  return (
    <dialog ref={ref} className="wide" aria-label={ids === null ? tr('Import kont z CSV') : tr('Hromadná zmena')} onCancel={(e) => { e.preventDefault(); if (!busy) close(); }} onClose={onClose}>
      <div className="dlg">
        <div><h2>{ids === null ? tr('Import kont z CSV') : tr('Hromadná zmena')}</h2>{ids && <div className="muted">{tr('Vybrané: ')}{konta(ids.length)}</div>}</div>
        {!st && !busy && ids === null && <>
          <div>{tr('Prvý riadok súboru sú názvy stĺpcov: ')}<strong>{tr('adresa')}</strong>{tr(' (povinná), ')}<strong>{tr('meno')}</strong>, <strong>{tr('trieda')}</strong>{tr(' a ')}<strong>{tr('heslo')}</strong>{tr('. Kde heslo chýba, program vymyslí náhodné. ')}<button className="link" onClick={() => void window.api.saveTemplate().then((r) => { if (!r.ok) failed(r.error); })}>{tr('Uložiť vzorový súbor')}</button></div>
          <label className="field"><span>{tr('Súbor CSV')}</span><input type="file" accept=".csv,.txt" onChange={(e) => { const f = e.target.files?.[0]; setText(''); setError(null); if (f) void readText(f).then(setText, () => setError({ code: 'FILE', message: tr('Súbor sa nepodarilo prečítať. Musí to byť CSV, nie .xlsx.') })); }} /></label>
          <label className="check"><input type="checkbox" checked={must} onChange={(e) => setMust(e.target.checked)} />{tr('Používateľ si pri prvom prihlásení zmení heslo')}</label>
        </>}
        {!st && !busy && ids && <>
          <label className="field"><span>{tr('Čo zmeniť')}</span><select value={what} onChange={(e) => setWhat(e.target.value as typeof what)}><option value="quota">{tr('Kvóta')}</option><option value="cos">{tr('Trieda služieb')}</option><option value="status">{tr('Stav')}</option></select></label>
          {what === 'quota' && <div className="two"><label className="field"><span>{tr('Kvóta')}</span><select value={mode} onChange={(e) => setMode(e.target.value)}><option value="own">{tr('Vlastná')}</option><option value="cos">{tr('Podľa triedy')}</option><option value="none">{tr('Bez obmedzenia')}</option></select></label>{mode === 'own' && <label className="field"><span>{tr('Veľkosť v GB')}</span><input type="text" inputMode="decimal" value={quota} onChange={(e) => setQuota(e.target.value)} /></label>}</div>}
          {what === 'cos' && <label className="field"><span>{tr('Trieda služieb')}</span><select value={cos} onChange={(e) => setCos(e.target.value)}><option value="">{tr('Predvolená pre doménu')}</option>{options?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
          {what === 'status' && <label className="field"><span>{tr('Nový stav')}</span><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">{tr('Aktívne')}</option><option value="locked">{tr('Zablokované')}</option><option value="closed">{tr('Zatvorené')}</option></select></label>}
        </>}
        {busy && <div role="status"><div>{running ? tr('Mením') : tr('Kontrolujem')} {count(st?.done ?? 0)}{tr(' z ')}{count(st?.total ?? 0)}…</div><progress max={Math.max(1, st?.total ?? 1)} value={st?.done ?? 0} aria-label={tr('Priebeh')} /></div>}
        {ready && <>
          <div><strong>{ids === null ? tr('Založí sa') : tr('Zmení sa')} {konta(n('ready'))}.</strong>{n('skip') > 0 && tr` Vynechá sa ${n('skip')}, dôvod je pri každom.`}{tr(' Zatiaľ sa nič nezmenilo.')}</div>
          {[...warned].map(([w, c]) => <div className="warn" key={w}>{w}{c > 1 && ` (${konta(c)})`}</div>)}
        </>}
        {finished && <div className={!st.stopped && !n('failed') && !n('unsure') ? 'okbox' : 'warn'} role="status">{tr('Hotovo: ')}{n('done')}. {n('failed') > 0 && tr`Nevykonané: ${n('failed')}. `}{n('unsure') > 0 && tr`Neisté: ${n('unsure')}. `}{n('stopped') > 0 && tr`Nezačaté: ${n('stopped')}. `}{st.stopped}</div>}
        {(ready || finished) && <div className="scroll"><table><thead><tr><th>{tr('Konto')}</th><th>{finished ? tr('Výsledok') : tr('Zmena')}</th></tr></thead><tbody>
          {[...st.items].sort((a, b) => Number(b.state !== 'ready' && b.state !== 'done') - Number(a.state !== 'ready' && a.state !== 'done')).map((i) => <tr key={i.target}><th scope="row">{i.target}</th><td>
            {i.state !== 'ready' && <span className={i.state === 'done' ? 'good' : i.state === 'skip' || i.state === 'stopped' ? 'muted' : 'bad'}>{STATE[i.state]}{i.note && ': '}</span>}{i.note}
            {i.state === 'ready' && i.rows.filter((r) => r.label !== tr('Adresa')).map((r) => <div key={r.label}><span className="muted">{r.label}:</span> {r.before ? `${r.before} → ${r.after}` : r.after}</div>)}</td></tr>)}
        </tbody></table></div>}
        {finished && st.passwords > 0 && <div className="warn">{note === 'heslá' && <strong>{tr('Heslá ste ešte neuložili. Po zavretí sa už nedajú zobraziť. ')}</strong>}{saved ? tr('Heslá sú uložené v súbore. Po odovzdaní ho zmažte, nie je šifrovaný.') : tr`Program vymyslel heslá pre ${konta(st.passwords)}. Uložte si ich, nikde inde nie sú.`} <button className="link" onClick={() => void savePasswords()}>{tr('Uložiť heslá')}</button></div>}
        {ready && <div className="small muted">{tr('Každé konto sa zapíše do denníka zvlášť.')}{ids !== null && tr(' Vrátiť späť sa dá jedno po druhom.')}</div>}
        <ErrorBox error={error} />
        <div className="end">
          {busy ? <button className="btn" onClick={() => void window.api.bulkStop()}>{tr('Zastaviť')}</button> : <button className="btn" onClick={close}>{finished ? (note === 'heslá' ? tr('Zavrieť bez uloženia') : tr('Zavrieť')) : tr('Zrušiť')}</button>}
          {ready && <button className="btn" onClick={() => { setSt(null); setError(null); setText(''); }}>{tr('Späť')}</button>}
          {!st && !busy && <button className="btn pri" disabled={ids === null && !text} onClick={check}>{tr('Skontrolovať')}</button>}
          {ready && <button className="btn pri" disabled={!n('ready')} onClick={() => void run('apply', () => window.api.bulkApply(st.planId))}>{ids === null ? tr('Založiť') : tr('Zmeniť')} {konta(n('ready'))}</button>}
        </div>
      </div>
    </dialog>
  );
}
