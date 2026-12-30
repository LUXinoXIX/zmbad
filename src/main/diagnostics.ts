import { tr } from '../shared/i18n';
/** Záznam volaní pre hľadanie chýb. Ukladá len názvy, časy, kódy a názvy polí – nikdy hodnoty. */
export interface CallRecord { call: string; ok: boolean; ms: number; code?: string; shape?: string }

const SAFE_KEY = /^_?[A-Za-z][A-Za-z0-9_]{0,60}$/;

export function shapeOf(v: unknown, depth = 0): string {
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) return v.length ? `[${shapeOf(v[0], depth)}]` : '[]';
  if (typeof v !== 'object') return typeof v;
  if (depth >= 6) return '{…}';
  return `{${Object.entries(v).slice(0, 60).map(([k, x]) => `${SAFE_KEY.test(k) ? k : '?'}:${shapeOf(x, depth + 1)}`).join(',')}}`;
}

export class Diagnostics {
  private records: CallRecord[] = [];
  add(r: CallRecord) { this.records.push(r); if (this.records.length > 200) this.records.shift(); }
  /** Posledné čítanie poštového záznamu: len počty. */
  private log = '';
  setLog(source: 'ssh' | 'súbor', ok: boolean, detail: string) { this.log = tr`${ok ? 'OK   ' : tr('CHYBA')} Záznam pošty (${source === 'ssh' ? source : tr('súbor')})${ok ? `\n${detail}` : ` ${detail}`}`; }
  clear() { this.records = []; this.log = ''; }
  text(appVersion: string, serverVersion: string): string {
    const last = new Map<string, CallRecord>();
    for (const r of this.records) last.set(r.call, r);
    const lines = [...last.values()].map((r) => `${r.ok ? 'OK   ' : tr('CHYBA')} ${r.call} ${r.ms} ms${r.code ? ` ${r.code}` : ''}${r.shape ? `\n      ${r.shape}` : ''}`);
    return [`Orbita – Administration tool for Zimbra servers ${appVersion}`, `Zimbra ${serverVersion || tr('neprihlásené')}`, '', ...(lines.length ? lines : [tr('Zatiaľ žiadne volania.')]), ...(this.log ? [this.log] : [])].join('\n');
  }
}
