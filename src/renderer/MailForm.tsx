import { useState } from 'react';
import type { AccountDetail, AppError, ChangeRequest, EditAttr } from '../shared/types';
import { ErrorBox } from './lib';
import { tr } from '../shared/i18n';

const pad = (n: number) => String(n).padStart(2, '0');
/** 20261228230000Z → 2026-12-29 v miestnom čase */
function toDay(s: string): string {
  const x = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(s);
  if (!x) return '';
  const d = new Date(Date.UTC(+x[1]!, +x[2]! - 1, +x[3]!, +x[4]!, +x[5]!, +x[6]!));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Deň platí celý: začiatok od 0:00, koniec do 23:59:59 miestneho času. */
function fromDay(day: string, end: boolean): string {
  if (!day) return '';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!, end ? 23 : 0, end ? 59 : 0, end ? 59 : 0).toISOString().replace(/[-:T]/g, '').replace(/\.\d+Z$/, 'Z');
}
const lines = (s: string) => s.split(/[\s,;]+/).filter(Boolean).join(',');

export function MailForm({ account: a, busy, error, onCheck, onClose }: { account: AccountDetail; busy: boolean; error: AppError | null; onCheck: (c: ChangeRequest) => void; onClose: () => void }) {
  const o = a.own;
  const [forward, setForward] = useState(o.zimbraPrefMailForwardingAddress.split(',').map((x) => x.trim()).filter(Boolean).join('\n'));
  const [hidden, setHidden] = useState(o.zimbraMailForwardingAddress.split(',').filter(Boolean).join('\n'));
  const [keep, setKeep] = useState(o.zimbraPrefMailLocalDeliveryDisabled !== 'TRUE');
  const [reason, setReason] = useState('');
  const [allowed, setAllowed] = useState(o.zimbraFeatureMailForwardingEnabled);
  const [imap, setImap] = useState(o.zimbraImapEnabled);
  const [pop3, setPop3] = useState(o.zimbraPop3Enabled);
  const [ooo, setOoo] = useState(o.zimbraPrefOutOfOfficeReplyEnabled === 'TRUE');
  const [text, setText] = useState(o.zimbraPrefOutOfOfficeReply);
  const [from, setFrom] = useState(toDay(o.zimbraPrefOutOfOfficeFromDate));
  const [until, setUntil] = useState(toDay(o.zimbraPrefOutOfOfficeUntilDate));
  const any = lines(forward) !== '' || lines(hidden) !== '';
  const hiddenChanged = lines(hidden).toLowerCase().split(',').sort().join() !== o.zimbraMailForwardingAddress.toLowerCase().split(',').sort().join();

  function submit() {
    const attrs: Partial<Record<EditAttr, string>> = {
      zimbraPrefMailForwardingAddress: lines(forward), zimbraMailForwardingAddress: lines(hidden), zimbraPrefMailLocalDeliveryDisabled: any && !keep ? 'TRUE' : 'FALSE',
      zimbraFeatureMailForwardingEnabled: allowed, zimbraImapEnabled: imap, zimbraPop3Enabled: pop3, zimbraPrefOutOfOfficeReplyEnabled: ooo ? 'TRUE' : 'FALSE',
    };
    // Pri vypnutej odpovedi sa jej text ani dátumy nemenia, aby sa dali použiť nabudúce.
    if (ooo) {
      attrs.zimbraPrefOutOfOfficeReply = text;
      if (from !== toDay(o.zimbraPrefOutOfOfficeFromDate)) attrs.zimbraPrefOutOfOfficeFromDate = fromDay(from, false);
      if (until !== toDay(o.zimbraPrefOutOfOfficeUntilDate)) attrs.zimbraPrefOutOfOfficeUntilDate = fromDay(until, true);
    }
    onCheck({ kind: 'modify', id: a.id, attrs, ...(hiddenChanged ? { reason } : {}) });
  }
  const flag = (label: string, value: string, set: (v: string) => void) => (
    <label className="field"><span>{label}</span><select value={value} onChange={(e) => set(e.target.value)}><option value="">{tr('Podľa triedy')}</option><option value="TRUE">{tr('Povolené')}</option><option value="FALSE">{tr('Vypnuté')}</option></select></label>
  );
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div><h2>{tr('Pošta konta')}</h2><div className="muted">{a.email}</div></div>
      <label className="field"><span>{tr('Presmerovať na (každá adresa na nový riadok)')}</span><textarea value={forward} onChange={(e) => setForward(e.target.value)} spellCheck={false} rows={2} /></label>
      <label className="field"><span>{tr('Skryté presmerovanie (používateľ ho nevidí)')}</span><textarea value={hidden} onChange={(e) => setHidden(e.target.value)} spellCheck={false} rows={2} /></label>
      {hiddenChanged && <label className="field"><span>{tr('Dôvod skrytého presmerovania (zapíše sa do denníka)')}</span><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} required /></label>}
      {any && <label className="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />{tr('Nechať kópiu v schránke')}</label>}
      <fieldset><legend>{tr('Automatická odpoveď')}</legend>
        <label className="check"><input type="checkbox" checked={ooo} onChange={(e) => setOoo(e.target.checked)} />{tr('Zapnutá')}</label>
        {ooo && <><div className="two"><label className="field"><span>{tr('Od (nepovinné)')}</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="field"><span>{tr('Do (nepovinné, vrátane)')}</span><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></label></div>
          <label className="field"><span>{tr('Text odpovede')}</span><textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} required /></label></>}
      </fieldset>
      <fieldset><legend>{tr('Čo má používateľ povolené')}</legend>
        <div className="two">{flag(tr('Poštové programy (IMAP)'), imap, setImap)}{flag(tr('Poštové programy (POP3)'), pop3, setPop3)}</div>
        {flag(tr('Nastaviť si presmerovanie sám'), allowed, setAllowed)}
      </fieldset>
      <ErrorBox error={error} />
      <div className="end"><button type="button" className="btn" onClick={onClose}>{tr('Zrušiť')}</button><button className="btn pri" disabled={busy}>{busy ? tr('Kontrolujem…') : tr('Skontrolovať zmenu')}</button></div>
    </form>
  );
}
