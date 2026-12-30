import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { AccountRow, AccountStatus, Api, AppError, Part, Result } from '../shared/types';
import { bytes, STATUS } from '../shared/format';
import { locale, tr } from '../shared/i18n';
export { bytes, count, STATUS } from '../shared/format';

declare global { interface Window { api: Api } }

export const QUEUES: Record<string, string> = { deferred: tr('Odložené'), incoming: tr('Prichádzajúce'), active: tr('Aktívne'), hold: tr('Zadržané'), corrupt: tr('Poškodené') };

export function date(t: number | null, withTime = true): string {
  if (t === null) return tr('nikdy');
  return new Date(t).toLocaleString(locale(), withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' });
}
export function age(t: number | null): string {
  if (t === null) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000));
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  return tr`${Math.floor(m / 1440)} dní`;
}
/** 1 konto, 2 kontá, 5 kont */
export const plural = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Text zo súboru. Slovenský Excel ukladá bežné CSV v kódovaní Windows-1250. */
export async function readText(f: File): Promise<string> {
  const b = await f.arrayBuffer();
  if (b.byteLength > 5_000_000) throw new Error(tr('veľký súbor'));
  let t: string;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1250').decode(b); }
  if (t.includes('\u0000')) throw new Error('nie je text');
  return t;
}

export type LoadState<T> = { data: T | null; error: AppError | null; loading: boolean; reload: () => void };

/** Načíta údaje; staršia odpoveď nikdy neprepíše novšiu. */
export function useLoad<T>(load: (refresh: boolean) => Promise<Result<T>>, deps: unknown[], onExpired: () => void): LoadState<T> {
  const [s, set] = useState<{ data: T | null; error: AppError | null; loading: boolean }>({ data: null, error: null, loading: true });
  const turn = useRef(0);
  const run = useCallback(async (refresh: boolean) => {
    const my = ++turn.current;
    set((p) => ({ data: p.data, error: null, loading: true }));
    const r = await load(refresh);
    if (my !== turn.current) return;
    if (r.ok) set({ data: r.data, error: null, loading: false });
    else if (/^service\.AUTH_/.test(r.error.code)) onExpired();
    else set((p) => ({ data: p.data, error: r.error, loading: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { void run(false); return () => { turn.current++; }; }, [run]);
  return { ...s, reload: () => void run(true) };
}

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" fill="none" aria-hidden="true">
      <ellipse cx="15" cy="15" rx="13.5" ry="5.5" stroke="#AEB8EE" strokeWidth="1.8" transform="rotate(-18 15 15)" />
      <circle cx="15" cy="15" r="7.5" stroke="#7EAEEA" strokeWidth="4" /><circle cx="26" cy="9" r="2.6" fill="#F4C29C" />
    </svg>
  );
}
/** Stav úprav. O platnosti rozhoduje hlavný proces, tu sa len zobrazuje. */
export const EditsContext = createContext<{ until: number | null; set: (on: boolean) => void }>({ until: null, set: () => undefined });
export const useEdits = () => useContext(EditsContext).until !== null;
export function EditSwitch() {
  const { until, set } = useContext(EditsContext);
  return until === null
    ? <div className="chip">{tr('Len na čítanie')}<button className="link" onClick={() => set(true)}>{tr('Zapnúť úpravy')}</button></div>
    : <div className="chip on">{tr('Úpravy zapnuté do ')}{new Date(until).toLocaleTimeString(locale(), { timeStyle: 'short' })}<button className="link" onClick={() => set(false)}>{tr('Vypnúť')}</button></div>;
}
export const Refresh = ({ s }: { s: { loading: boolean; reload: () => void } }) => <button className="btn" disabled={s.loading} onClick={s.reload}>{s.loading ? tr('Načítavam…') : tr('Obnoviť')}</button>;
export const ErrorBox = ({ error }: { error: AppError | null }) => (error ? <div className="warn" role="alert">{error.message}</div> : null);
export function PartView<T>({ part, children }: { part: Part<T>; children: (d: T) => React.ReactNode }) {
  return part.ok ? <>{children(part.data)}</> : <div className="muted">{part.error}</div>;
}
export const KV = ({ k, children }: { k: string; children: React.ReactNode }) => <div className="kv"><span>{k}</span><span>{children}</span></div>;

export function Usage({ a }: { a: AccountRow }) {
  if (a.usedBytes === null) return <span className="muted">{tr('neznáme')}</span>;
  if (!a.quotaBytes) return <>{bytes(a.usedBytes)}{tr(', bez limitu')}</>;
  const p = (a.usedBytes / a.quotaBytes) * 100;
  return <div className="usage"><progress className={p >= 95 ? 'hot' : ''} max={100} value={Math.min(100, p)} aria-label={tr`Zaplnené na ${Math.round(p)} %`} /><span>{Math.round(p)}{tr(' % z ')}{bytes(a.quotaBytes)}</span></div>;
}
export const StatusText = ({ s }: { s: AccountStatus }) => <span className={s === 'active' ? 'good' : s === 'lockout' ? 'bad' : 'strong'}>{STATUS[s]}</span>;
