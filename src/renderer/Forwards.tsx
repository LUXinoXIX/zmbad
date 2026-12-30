import { useMemo, useState } from 'react';
import { count, ErrorBox, plural, Refresh, useLoad } from './lib';
import type { Go } from './main';
import { tr } from '../shared/i18n';

export function Forwards({ go, onExpired }: { go: Go; onExpired: () => void }) {
  const s = useLoad(() => window.api.forwards(), [], onExpired);
  const [q, setQ] = useState('');
  const [way, setWay] = useState('');
  const [kind, setKind] = useState('');
  const all = s.data ?? [];
  const outside = new Set(all.filter((f) => f.external).map((f) => f.id)).size;
  const rows = useMemo(() => all.filter((f) => (!way || f.external === (way === 'out')) && (!kind || f.kind === kind) && `${f.displayName} ${f.email} ${f.to} ${f.rule}`.toLowerCase().includes(q.trim().toLowerCase())), [all, q, way, kind]);
  return (
    <>
      <header><h1>{tr('Presmerovania')}</h1><Refresh s={s} /></header>
      <ErrorBox error={s.error} />
      {outside > 0 && <div className="warn"><strong>{count(outside)} {plural(outside, tr('konto posiela'), tr('kontá posielajú'), tr('kont posiela'))}{tr(' poštu mimo firmy.')}</strong>{tr(' Overte, či o tom používateľ vie. Neznáma cudzia adresa môže znamenať napadnuté konto.')}</div>}
      <div className="bar"><input type="search" aria-label={tr('Hľadať presmerovanie')} placeholder={tr('Konto alebo cieľová adresa')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label={tr('Smer')} value={way} onChange={(e) => setWay(e.target.value)}><option value="">{tr('Všetky smery')}</option><option value="out">{tr('Mimo firmy')}</option><option value="in">{tr('V rámci firmy')}</option></select>
        <select aria-label={tr('Druh')} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">{tr('Každý druh')}</option><option value="user">{tr('Používateľské')}</option><option value="hidden">{tr('Skryté')}</option><option value="filter">{tr('Cez filter')}</option></select></div>
      <section className="card tcard">
        {rows.length ? <table><thead><tr><th>{tr('Konto')}</th><th>{tr('Posiela sa na')}</th><th>{tr('Smer')}</th><th>{tr('Druh')}</th><th>{tr('Kópia v schránke')}</th></tr></thead><tbody>
          {rows.map((f) => <tr key={`${f.id}/${f.kind}/${f.rule}/${f.to}`}><th scope="row"><button className="rowbtn" onClick={() => go({ page: 'accounts', filter: {}, open: f.id })}>{f.displayName || f.email.split('@')[0]}</button><div className="small muted addr">{f.email}</div></th><td>{f.to}</td>
            <td>{f.external ? <span className="bad">{tr('Mimo firmy')}</span> : tr('V rámci firmy')}</td><td>{f.kind === 'hidden' ? tr('Skryté pred používateľom') : f.kind === 'filter' ? <>{tr('Cez filter')}<div className="small muted">{f.rule || tr('bez názvu')}{tr(', len vybrané správy')}</div></> : tr('Používateľské')}{f.kind === 'user' && !f.allowed && <div className="small muted">{tr('používateľ ho nemôže meniť')}</div>}</td><td>{f.keepsCopy ? tr('Ostáva') : <span className="bad">{tr('Neostáva')}</span>}</td></tr>)}
        </tbody></table> : <div className="pages muted">{!s.data ? (s.loading ? tr('Hľadám presmerovania…') : tr('Údaje sa nenačítali.')) : all.length ? tr('Týmto podmienkam nič nezodpovedá.') : tr('Žiadne konto nemá presmerovanie.')}</div>}
      </section>
    </>
  );
}
