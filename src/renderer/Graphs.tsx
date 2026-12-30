/** Vyťaženie servera: štyri malé grafy, každý s jedným radom a vlastnou osou. */
import { useState } from 'react';
import type { Point } from '../shared/types';
import { count, ErrorBox, useLoad } from './lib';
import { locale, tr } from '../shared/i18n';

const W = 460; const H = 150; const L = 40; const B = 22; const T = 8;
const when = (t: number, days: number) => new Date(t).toLocaleString(locale(), days === 30 ? { day: 'numeric', month: 'numeric' } : days === 7 ? { weekday: 'short', day: 'numeric', month: 'numeric', hour: 'numeric' } : { hour: 'numeric', minute: '2-digit' });
/** Pekný vrchol osi: 1, 2, 5 × 10^n */
function top(max: number): number { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); return [1, 2, 5, 10].map((x) => x * p).find((x) => x >= max)!; }

function Bars({ title, points, days, unit, max }: { title: string; points: Point[]; days: number; unit: 'ks' | '%'; max?: number }) {
  const [at, setAt] = useState<number | null>(null);
  const fmt = (v: number) => (unit === '%' ? `${count(Math.round(v))} %` : count(Math.round(v)));
  const hi = max ?? top(Math.max(0, ...points.map((p) => p.v))); const slot = (W - L) / Math.max(1, points.length); const w = Math.min(24, Math.max(2, slot - 2));
  const y = (v: number) => T + (H - T - B) * (1 - v / hi);
  const total = points.reduce((s, p) => s + p.v, 0); const p = at === null ? null : points[at];
  const ticks = points.length ? [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((x, i, a) => a.indexOf(x) === i) : [];
  return <figure className="graph"><figcaption><strong>{title}</strong><span className="muted">{p ? `${when(p.t, days)}: ${fmt(p.v)}` : !points.length ? '' : unit === '%' ? tr`priemer ${fmt(total / points.length)}` : tr`spolu ${fmt(total)}`}</span></figcaption>
    {points.length ? <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}, ${unit === '%' ? tr`priemer ${fmt(total / points.length)}` : tr`spolu ${fmt(total)}`}`} onMouseLeave={() => setAt(null)}>
      {[0, hi / 2, hi].map((v) => <g key={v}><line x1={L} x2={W} y1={y(v)} y2={y(v)} className="gline" /><text x={L - 6} y={y(v) + 4} textAnchor="end">{unit === '%' ? Math.round(v) : count(v)}</text></g>)}
      {points.map((q, i) => { const x = L + i * slot + (slot - w) / 2; const h = Math.max(0, H - B - y(Math.min(q.v, hi))); const r = Math.min(4, h, w / 2); return <g key={q.t}>{h > 0 && <path className={at === i ? 'gbar on' : 'gbar'} d={`M${x},${H - B}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z`} />}<rect x={L + i * slot} y={0} width={slot} height={H - B} fill="transparent" onMouseEnter={() => setAt(i)} /></g>; })}
      {ticks.map((i, k) => <text key={i} x={k === 0 ? L : k === ticks.length - 1 ? W : L + i * slot + slot / 2} y={H - 6} textAnchor={k === 0 ? 'start' : k === ticks.length - 1 ? 'end' : 'middle'}>{when(points[i]!.t, days)}</text>)}
    </svg> : <div className="muted">{tr('Server pre toto obdobie údaje nevrátil.')}</div>}
  </figure>;
}
export function Graphs({ onExpired }: { onExpired: () => void }) {
  const [days, setDays] = useState(1);
  const s = useLoad(() => window.api.graphs(days), [days], onExpired);
  const [shown, setShown] = useState<{ days: number; d: NonNullable<typeof s.data> } | null>(null);
  if (s.data && !s.loading && shown?.d !== s.data) setShown({ days, d: s.data });
  const g = shown;
  return <section className="card"><div className="line"><h2>{tr('Vyťaženie')}</h2><select aria-label={tr('Obdobie grafov')} value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={1}>{tr('Posledných 24 hodín')}</option><option value={7}>{tr('Posledných 7 dní')}</option><option value={30}>{tr('Posledných 30 dní')}</option></select></div>
    <ErrorBox error={s.error} />
    {!g ? <div className="muted">{s.loading ? tr('Načítavam grafy…') : ''}</div> : <>
      <div className="graphs" aria-busy={s.loading}><Bars title={tr('Správy cez server')} points={g.d.mail} days={g.days} unit={'ks'} /><Bars title={tr('Zastavený spam')} points={g.d.spam} days={g.days} unit={'ks'} /><Bars title={tr('Procesor (%)')} points={g.d.cpu} days={g.days} unit="%" max={100} /><Bars title={tr('Pamäť (%)')} points={g.d.memory} days={g.days} unit="%" max={100} /></div>
      <details><summary>{tr('Zobraziť ako tabuľku')}</summary><div className="scroll"><table><thead><tr><th>{tr('Čas')}</th><th>{tr('Správy')}</th><th>{tr('Spam')}</th><th>{tr('Procesor')}</th><th>{tr('Pamäť')}</th></tr></thead><tbody>{[...new Set([...g.d.mail, ...g.d.spam, ...g.d.cpu, ...g.d.memory].map((p) => p.t))].sort((a, b) => b - a).map((t) => { const v = (a: Point[], u: string) => { const p = a.find((x) => x.t === t); return p ? `${count(Math.round(p.v))}${u}` : ''; }; return <tr key={t}><th scope="row">{new Date(t).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</th><td>{v(g.d.mail, '')}</td><td>{v(g.d.spam, '')}</td><td>{v(g.d.cpu, ' %')}</td><td>{v(g.d.memory, ' %')}</td></tr>; })}</tbody></table></div></details></>}
  </section>;
}
