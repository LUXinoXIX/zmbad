import { useEffect, useRef, useState } from 'react';
import type { AccountDetail, AppError, ChangeRequest, EditAttr, EditOptions, JournalEntry, Plan, Result } from '../shared/types';
import { ErrorBox, STATUS } from './lib';
import type { FormProps } from './ListForms';
import { MailForm } from './MailForm';
import { tr } from '../shared/i18n';

export type Open =
  | { kind: 'create' }
  | { kind: 'modify' | 'password' | 'rename' | 'alias' | 'mail'; account: AccountDetail }
  | { kind: 'direct'; change: ChangeRequest }
  | { kind: 'undo'; entryId: string }
  | { kind: 'form'; title: string; render: (p: FormProps) => React.ReactNode };

type FormOpen = { kind: 'create' } | { kind: 'modify' | 'password' | 'rename' | 'alias'; account: AccountDetail };

const GB = 1024 ** 3;
const TITLE = { create: tr('Nové konto'), modify: tr('Upraviť konto'), password: tr('Nové heslo'), rename: tr('Premenovať konto'), alias: tr('Pridať ďalšiu adresu'), mail: tr('Pošta konta'), form: '', direct: tr('Kontrola zmeny'), undo: tr('Kontrola zmeny') };

/** Náhodné heslo bez zameniteľných znakov (0/O, 1/l/I). */
function randomPassword(): string {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  while (out.length < 16) for (const n of crypto.getRandomValues(new Uint8Array(32))) if (n < abc.length * 4 && out.length < 16) out += abc[n % abc.length];
  return out.replace(/(.{4})(?=.)/g, '$1-');
}

export function ChangeDialog({ open, onClose, onChanged, onExpired }: { open: Open; onClose: () => void; onChanged: () => void; onExpired: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [result, setResult] = useState<JournalEntry | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const direct = open.kind === 'direct' || open.kind === 'undo';

  async function run<T>(call: () => Promise<Result<T>>, then: (d: T) => void) {
    setBusy(true); setError(null);
    const r = await call();
    setBusy(false);
    if (r.ok) then(r.data);
    else if (/^service\.AUTH_/.test(r.error.code)) onExpired();
    else setError(r.error);
  }
  const check = (c: ChangeRequest) => void run(() => window.api.plan(c), setPlan);
  useEffect(() => {
    ref.current?.showModal();
    if (open.kind === 'direct') check(open.change);
    if (open.kind === 'undo') void run(() => window.api.planUndo(open.entryId), setPlan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <dialog ref={ref} aria-label={plan?.title ?? (open.kind === 'form' ? open.title : TITLE[open.kind])} onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={onClose}>
      {!direct && <div hidden={plan !== null}>{open.kind === 'form' ? open.render({ busy, error: plan ? null : error, onCheck: check, onClose }) : open.kind === 'mail' ? <MailForm account={open.account} busy={busy} error={plan ? null : error} onCheck={check} onClose={onClose} /> : <Form open={open as FormOpen} busy={busy} error={plan ? null : error} onCheck={check} onClose={onClose} />}</div>}
      {!plan && direct && <div className="dlg"><h2>{TITLE[open.kind]}</h2>{error ? <ErrorBox error={error} /> : <div className="muted">{tr('Pripravujem kontrolu…')}</div>}<div className="end"><button className="btn" onClick={onClose}>{tr('Zavrieť')}</button></div></div>}
      {plan && !result && <div className="dlg">
        <div><h2>{plan.title}</h2><div className="muted">{plan.target}</div></div>
        <table className="diff"><thead><tr><th></th><th>{tr('Teraz')}</th><th>{tr('Po zmene')}</th></tr></thead><tbody>{plan.rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.before}</td><td>{r.after}</td></tr>)}</tbody></table>
        {plan.warnings.map((w) => <div className="warn" key={w}>{w}</div>)}
        <div className="small muted">{plan.canUndo ? tr('Zmena sa zapíše do denníka a dá sa odtiaľ vrátiť späť.') : tr('Zmena sa zapíše do denníka. Vrátiť späť sa nedá.')}</div>
        <ErrorBox error={error} />
        <div className="end">{!direct && <button className="btn" disabled={busy} onClick={() => { setPlan(null); setError(null); }}>{tr('Späť')}</button>}<button className="btn" disabled={busy} onClick={onClose}>{tr('Zrušiť')}</button>
          <button className="btn pri" disabled={busy || error !== null} onClick={() => void run(() => window.api.apply(plan.planId), (e) => { setResult(e); onChanged(); })}>{busy ? tr('Ukladám…') : tr('Potvrdiť zmenu')}</button></div>
      </div>}
      {result && <div className="dlg">
        <div><h2>{result.title}</h2><div className="muted">{result.target}</div></div>
        <div className={result.state === 'done' ? 'okbox' : 'warn'} role="status">{result.state === 'done' ? tr('Hotovo, zmena je na serveri overená.') : result.state === 'failed' ? tr('Zmena sa nevykonala.') : tr('Výsledok nie je istý.')}{result.note && ` ${result.note}`}</div>
        <div className="end"><button className="btn pri" onClick={onClose}>{tr('Zavrieť')}</button></div>
      </div>}
    </dialog>
  );
}

function Form({ open, busy, error, onCheck, onClose }: { open: FormOpen; busy: boolean; error: AppError | null; onCheck: (c: ChangeRequest) => void; onClose: () => void }) {
  const a = open.kind === 'create' ? null : open.account;
  const own = a?.own;
  const [local, setLocal] = useState(open.kind === 'rename' ? a!.email.split('@')[0]! : '');
  const [domain, setDomain] = useState(a?.email.split('@')[1] ?? '');
  const [name, setName] = useState(own?.displayName ?? '');
  const [cos, setCos] = useState(own?.zimbraCOSId ?? '');
  const [quotaMode, setQuotaMode] = useState(own?.zimbraMailQuota === undefined || own.zimbraMailQuota === '' ? 'cos' : own.zimbraMailQuota === '0' ? 'none' : 'own');
  const [quota, setQuota] = useState(Number(own?.zimbraMailQuota) ? String(Math.round((Number(own!.zimbraMailQuota) / GB) * 100) / 100).replace('.', ',') : '');
  const [quotaTouched, setQuotaTouched] = useState(false);
  const [status, setStatus] = useState(own?.zimbraAccountStatus ?? '');
  const [must, setMust] = useState(open.kind === 'modify' ? own?.zimbraPasswordMustChange === 'TRUE' : true);
  const [password, setPassword] = useState('');
  const [keep, setKeep] = useState(true);
  const [options, setOptions] = useState<EditOptions | null>(null);
  const [problem, setProblem] = useState<AppError | null>(null);
  const needsPassword = open.kind === 'password' || open.kind === 'create';
  const needsAddress = open.kind === 'create' || open.kind === 'rename' || open.kind === 'alias';

  useEffect(() => {
    void window.api.editOptions().then((r) => {
      if (!r.ok) { setProblem(r.error); return; }
      setOptions(r.data);
      setDomain((d) => d || r.data.domains[0] || '');
    });
  }, []);

  function submit() {
    setProblem(null);
    const email = `${local.trim()}@${domain}`;
    if (open.kind === 'create') onCheck({ kind: 'create', email, displayName: name, cosId: cos, password, mustChange: must });
    if (open.kind === 'password') onCheck({ kind: 'password', id: a!.id, password, mustChange: must });
    if (open.kind === 'alias') onCheck({ kind: 'aliasAdd', id: a!.id, alias: email });
    if (open.kind === 'rename') onCheck({ kind: 'rename', id: a!.id, email, alias: keep ? 'keep' : 'none' });
    if (open.kind === 'modify') {
      const attrs: Partial<Record<EditAttr, string>> = { displayName: name, zimbraCOSId: cos, zimbraPasswordMustChange: must ? 'TRUE' : 'FALSE' };
      if (!a!.isOwn) attrs.zimbraAccountStatus = status;
      // Nedotknutá kvóta sa neposiela, aby ju nezmenilo zaokrúhlenie na GB.
      if (quotaTouched) {
        const gb = Number(quota.replace(/\s/g, '').replace(',', '.'));
        if (quotaMode === 'own' && !(gb > 0 && gb < 1_000_000)) { setProblem({ code: 'QUOTA', message: tr('Zadajte kvótu v GB, napríklad 10 alebo 2,5.') }); return; }
        attrs.zimbraMailQuota = quotaMode === 'cos' ? '' : quotaMode === 'none' ? '0' : String(Math.round(gb * GB));
      }
      if (status === own!.zimbraAccountStatus) delete attrs.zimbraAccountStatus;
      onCheck({ kind: 'modify', id: a!.id, attrs });
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div><h2>{TITLE[open.kind]}</h2>{a && <div className="muted">{a.email}</div>}</div>
      {needsAddress && <div className="two">
        <label className="field"><span>{open.kind === 'rename' ? tr('Nová adresa pred @') : tr('Adresa pred @')}</span><input type="text" value={local} onChange={(e) => setLocal(e.target.value)} spellCheck={false} required autoFocus /></label>
        <label className="field"><span>{tr('Doména')}</span><select value={domain} onChange={(e) => setDomain(e.target.value)}>{(options?.domains ?? (domain ? [domain] : [])).map((d) => <option key={d}>{d}</option>)}</select></label>
      </div>}
      {(open.kind === 'create' || open.kind === 'modify') && <>
        <label className="field"><span>{tr('Zobrazované meno')}</span><input type="text" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field"><span>{tr('Trieda služieb')}</span><select value={cos} onChange={(e) => setCos(e.target.value)}><option value="">{tr('Predvolená pre doménu')}</option>{options?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      </>}
      {open.kind === 'modify' && <>
        <div className="two"><label className="field"><span>{tr('Kvóta')}</span><select value={quotaMode} onChange={(e) => { setQuotaMode(e.target.value); setQuotaTouched(true); }}><option value="cos">{tr('Podľa triedy')}</option><option value="own">{tr('Vlastná')}</option><option value="none">{tr('Bez obmedzenia')}</option></select></label>
          {quotaMode === 'own' && <label className="field"><span>{tr('Veľkosť v GB')}</span><input type="text" inputMode="decimal" value={quota} onChange={(e) => { setQuota(e.target.value); setQuotaTouched(true); }} required /></label>}</div>
        {!a!.isOwn && <label className="field"><span>{tr('Stav')}</span><select value={status} onChange={(e) => setStatus(e.target.value)}>{own!.zimbraAccountStatus === 'lockout' && <option value="lockout">{STATUS.lockout}{tr(' po zlých heslách')}</option>}{(['active', 'locked', 'closed', 'maintenance', 'pending'] as const).map((k) => <option key={k} value={k}>{STATUS[k]}</option>)}</select></label>}
      </>}
      {needsPassword && <div className="field"><label htmlFor="new-password"><span>{tr('Heslo (nikam sa nezapisuje, odovzdajte ho používateľovi)')}</span></label><div className="pw"><input id="new-password" type="text" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" spellCheck={false} required /><button type="button" className="btn" onClick={() => setPassword(randomPassword())}>{tr('Vymyslieť')}</button></div></div>}
      {(needsPassword || open.kind === 'modify') && <label className="check"><input type="checkbox" checked={must} onChange={(e) => setMust(e.target.checked)} />{tr('Používateľ si pri ďalšom prihlásení zmení heslo')}</label>}
      {open.kind === 'rename' && <label className="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />{tr('Ponechať doterajšiu adresu ako ďalšiu adresu')}</label>}
      <ErrorBox error={problem ?? error} />
      <div className="end"><button type="button" className="btn" onClick={onClose}>{tr('Zrušiť')}</button><button className="btn pri" disabled={busy || !options}>{busy ? tr('Kontrolujem…') : tr('Skontrolovať zmenu')}</button></div>
    </form>
  );
}
