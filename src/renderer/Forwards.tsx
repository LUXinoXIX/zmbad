import { useMemo, useState } from 'react';
import { count, ErrorBox, plural, Refresh, useLoad } from './lib';
import type { Go } from './main';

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
      <header><h1>Presmerovania</h1><Refresh s={s} /></header>
      <ErrorBox error={s.error} />
      {outside > 0 && <div className="warn"><strong>{count(outside)} {plural(outside, 'konto posiela', 'kontá posielajú', 'kont posiela')} poštu mimo firmy.</strong> Overte, či o tom používateľ vie. Neznáma cudzia adresa môže znamenať napadnuté konto.</div>}
      <div className="bar"><input type="search" aria-label="Hľadať presmerovanie" placeholder="Konto alebo cieľová adresa" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Smer" value={way} onChange={(e) => setWay(e.target.value)}><option value="">Všetky smery</option><option value="out">Mimo firmy</option><option value="in">V rámci firmy</option></select>
        <select aria-label="Druh" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Každý druh</option><option value="user">Používateľské</option><option value="hidden">Skryté</option><option value="filter">Cez filter</option></select></div>
      <section className="card tcard">
        {rows.length ? <table><thead><tr><th>Konto</th><th>Posiela sa na</th><th>Smer</th><th>Druh</th><th>Kópia v schránke</th></tr></thead><tbody>
          {rows.map((f) => <tr key={`${f.id}/${f.kind}/${f.rule}/${f.to}`}><th scope="row"><button className="rowbtn" onClick={() => go({ page: 'accounts', filter: {}, open: f.id })}>{f.displayName || f.email.split('@')[0]}</button><div className="small muted addr">{f.email}</div></th><td>{f.to}</td>
            <td>{f.external ? <span className="bad">Mimo firmy</span> : 'V rámci firmy'}</td><td>{f.kind === 'hidden' ? 'Skryté pred používateľom' : f.kind === 'filter' ? <>Cez filter<div className="small muted">{f.rule || 'bez názvu'}, len vybrané správy</div></> : 'Používateľské'}{f.kind === 'user' && !f.allowed && <div className="small muted">používateľ ho nemôže meniť</div>}</td><td>{f.keepsCopy ? 'Ostáva' : <span className="bad">Neostáva</span>}</td></tr>)}
        </tbody></table> : <div className="pages muted">{!s.data ? (s.loading ? 'Hľadám presmerovania…' : 'Údaje sa nenačítali.') : all.length ? 'Týmto podmienkam nič nezodpovedá.' : 'Žiadne konto nemá presmerovanie.'}</div>}
      </section>
    </>
  );
}
