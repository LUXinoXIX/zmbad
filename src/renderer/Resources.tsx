import { useMemo, useState } from 'react';
import type { Resource } from '../shared/types';
import { ChangeDialog, type Open } from './ChangeDialog';
import { count, EditSwitch, ErrorBox, KV, plain, Refresh, StatusText, useEdits, useLoad } from './lib';
import { DeleteForm, RenameResource, ResourceForm } from './ListForms';
import type { AccountStatus } from '../shared/types';
import { tr } from '../shared/i18n';

const rule = (r: Resource) => (r.own.zimbraCalResAutoAcceptDecline === 'FALSE' ? tr('Rozhodne človek') : r.own.zimbraCalResAutoDeclineIfBusy === 'FALSE' ? tr('Prijme vždy') : tr('Prijme, ak je voľno'));
const state = (r: Resource) => (r.own.zimbraAccountStatus || 'active') as AccountStatus;

export function Resources({ onExpired }: { onExpired: () => void }) {
  const [tick, setTick] = useState(0);
  const s = useLoad(() => window.api.resources(), [tick], onExpired);
  const edits = useEdits();
  const [q, setQ] = useState(''); const [kind, setKind] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Open | null>(null);
  const rows = useMemo(() => (s.data ?? []).filter((r) => (!kind || (r.own.zimbraCalResType || 'Location') === kind) && plain(`${r.own.displayName} ${r.email} ${r.own.zimbraCalResLocationDisplayName} ${r.own.zimbraCalResBuilding}`).includes(plain(q.trim()))), [s.data, q, kind]);
  const r = s.data?.find((x) => x.id === selected);
  const o = r?.own;
  const place = o ? [o.zimbraCalResLocationDisplayName, [o.zimbraCalResBuilding, o.zimbraCalResFloor && tr`poschodie ${o.zimbraCalResFloor}`, o.zimbraCalResRoom && tr`miestnosť ${o.zimbraCalResRoom}`].filter(Boolean).join(', ')].filter(Boolean).join(' · ') : '';
  return (
    <>
      <header><h1>{tr('Zasadačky a zdroje')}</h1><Refresh s={s} />{edits && <button className="btn pri" onClick={() => setDialog({ kind: 'form', title: tr('Nový zdroj'), render: (p) => <ResourceForm {...p} resource={null} /> })}>{tr('Pridať')}</button>}<EditSwitch /></header>
      <div className="bar"><input type="search" aria-label={tr('Hľadať zdroj')} placeholder={tr('Názov, adresa alebo miesto')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label={tr('Druh')} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">{tr('Všetko')}</option><option value="Location">{tr('Miestnosti')}</option><option value="Equipment">{tr('Zariadenia')}</option></select></div>
      <ErrorBox error={s.error} />
      <div className="row top">
        <section className="card tcard w3">
          {rows.length ? <table><thead><tr><th>{tr('Názov')}</th><th>{tr('Druh')}</th><th>{tr('Rezervácie')}</th></tr></thead><tbody>
            {rows.map((x) => <tr key={x.id} className={`click ${x.id === selected ? 'sel' : ''}`} onClick={() => setSelected(x.id)}>
              <th scope="row"><button className="rowbtn" aria-pressed={x.id === selected}>{x.own.displayName || x.email}</button><div className="small muted addr">{x.email}</div></th>
              <td>{x.own.zimbraCalResType === 'Equipment' ? tr('Zariadenie') : tr('Miestnosť')}{x.own.zimbraCalResCapacity && <div className="small muted">{tr('miest: ')}{x.own.zimbraCalResCapacity}</div>}</td>
              <td>{state(x) === 'active' ? rule(x) : <StatusText s={state(x)} />}</td></tr>)}
          </tbody></table> : <div className="pages muted">{!s.data ? (s.loading ? tr('Načítavam…') : tr('Údaje sa nenačítali.')) : s.data.length ? tr('Nič sa nenašlo.') : tr('Na serveri nie je žiadna miestnosť ani zariadenie na rezervovanie.')}</div>}
          {s.data && <div className="pages small muted"><span>{tr('Zobrazené ')}{count(rows.length)}{tr(' z ')}{count(s.data.length)}</span></div>}
        </section>
        {r && o ? <section className="card w2 stick" aria-label={tr('Detail zdroja')}>
          <div><h2>{o.displayName || r.email}</h2><div className="muted">{r.email}</div></div>
          {edits && <div className="bar tight">
            <button className="btn pri" onClick={() => setDialog({ kind: 'form', title: tr('Upraviť zdroj'), render: (p) => <ResourceForm {...p} resource={r} /> })}>{tr('Upraviť')}</button>
            <button className="btn" onClick={() => setDialog({ kind: 'form', title: tr('Zmeniť adresu'), render: (p) => <RenameResource {...p} resource={r} /> })}>{tr('Zmeniť adresu')}</button>
            <button className="btn" onClick={() => setDialog({ kind: 'direct', change: { kind: 'resourceModify', id: r.id, attrs: { zimbraAccountStatus: state(r) === 'active' ? 'closed' : 'active' } } })}>{state(r) === 'active' ? tr('Zatvoriť') : tr('Znova otvoriť')}</button>
            <button className="btn danger" onClick={() => setDialog({ kind: 'form', title: tr('Zmazať zdroj'), render: (p) => <DeleteForm {...p} title={tr('Zmazať zdroj')} email={r.email} text={tr('Zmaže sa aj kalendár so všetkými rezerváciami. Bezpečnejšie je zdroj len zatvoriť.')} make={(typed, reason) => ({ kind: 'resourceDelete', id: r.id, typed, reason })} /> })}>{tr('Zmazať')}</button>
          </div>}
          <KV k={tr('Stav')}><StatusText s={state(r)} /></KV><KV k={tr('Druh')}>{o.zimbraCalResType === 'Equipment' ? tr('zariadenie') : tr('miestnosť')}</KV>
          {place && <KV k={tr('Miesto')}>{place}</KV>}{o.zimbraCalResCapacity && <KV k={tr('Počet miest')}>{o.zimbraCalResCapacity}</KV>}
          <div className="sep"><h3>{tr('Rezervácie')}</h3><KV k={tr('Pozvánky')}>{rule(r)}</KV><KV k={tr('Opakované')}>{o.zimbraCalResAutoDeclineRecurring === 'TRUE' ? tr('odmieta') : tr('povolené')}</KV><KV k={tr('Kópia pozvánok')}>{o.zimbraPrefCalendarForwardInvitesTo.replace(/,/g, ', ') || tr('neposiela sa')}</KV>
            {o.zimbraCalResAutoAcceptDecline === 'FALSE' && !o.zimbraPrefCalendarForwardInvitesTo && <div className="warn">{tr('Pozvánky nikto nevybavuje a nikto o nich nedostane správu.')}</div>}</div>
          {(o.zimbraCalResContactName || o.zimbraCalResContactEmail || o.zimbraCalResContactPhone) && <div className="sep"><h3>{tr('Zodpovedná osoba')}</h3>{[o.zimbraCalResContactName, o.zimbraCalResContactEmail, o.zimbraCalResContactPhone].filter(Boolean).map((x) => <div key={x}>{x}</div>)}</div>}
        </section> : <section className="card w2 muted">{tr('Kliknutím na riadok zobrazíte podrobnosti.')}</section>}
      </div>
      {dialog && <ChangeDialog open={dialog} onClose={() => setDialog(null)} onChanged={() => setTick((t) => t + 1)} onExpired={onExpired} />}
    </>
  );
}
