/**
 * Záznam poštového servera (/var/log/zimbra.log): spojí riadky programov postfix a amavis do jednotlivých doručení.
 * Správa prejde serverom viackrát (pred kontrolou antispamom a po nej); tieto prechody sa ukážu ako jedno doručenie.
 */
import type { LogDetail, LogFilter, LogPage, LogResult, LogRow } from '../shared/types';
import { cell } from './csv';
import { lang, locale, tr } from '../shared/i18n';

const MAX_ROWS = 200_000;
const MAX_TEXT = 200 * 1024 * 1024;
const MAX_LINES = 60;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LINE = /^(?:([A-Z][a-z]{2}) +(\d{1,2}) (\d\d):(\d\d):(\d\d)|(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?)) (?:<[^>]+> )?\S+ ([^[\s:]+)\[(\d+)\]: (?:\[ID \d+ \w+\.\w+\] )?(.*)$/;
const QID = /^([A-F0-9]{6,}|[0-9BCDFGHJKLMNPQRSTVWXYZbcdfghjklmnpqrstvwxy]{10,}z[0-9BCDFGHJKLMNPQRSTVWXYZbcdfghjklmnpqrstvwxy]+|NOQUEUE): (.*)$/;
const TO = /^to=<([^>]*)>(?:, orig_to=<([^>]*)>)?, relay=(.+?), (?:conn_use=\d+, )?delay=[^,]+, delays=[^,]+, dsn=[^,]+, status=(\w+) ?(.*)$/;
const REJECT = /^(?:milter-)?reject: \S+ from ([^[]*)\[([^\]]*)\](?::\d+)?: (.*?); (?:from=<([^>]*)> )?(?:to=<([^>]*)>)?/;
const LOCAL = /^(?:127\.0\.0\.1|localhost|::1)\[|\[(?:127\.0\.0\.1|::1)\]/;

interface Hop { to: string; orig: string; relay: string; status: string; text: string; at: number; next: string; tries: number }
interface Msg { qid: string; at: number; last: number; from: string | null; size: number | null; client: string; user: string; msgId: string; hops: Map<string, Hop>; verdict: string; score: string; reject: string; removed: boolean; child: boolean; lines: string[] }
interface Full extends LogRow { chain: Msg[]; hay: string }

const inner = (s: string) => (s.startsWith('(') && s.endsWith(')') ? s.slice(1, -1) : s);

/** Mená programov a druhy výsledkov, ktoré sa smú objaviť v diagnostike. Všetko ostatné sa ukáže ako „iné“. */
const APPS = new Set(['smtpd', 'cleanup', 'qmgr', 'smtp', 'lmtp', 'local', 'virtual', 'pipe', 'error', 'discard', 'bounce', 'pickup', 'postscreen', 'dnsblog', 'anvil', 'scache', 'trivial-rewrite', 'tlsmgr', 'tlsproxy', 'verify', 'master', 'proxymap']);
const VERDICTS = new Set(['CLEAN', 'SPAM', 'SPAMMY', 'INFECTED', 'BANNED', 'BAD-HEADER', 'BAD-HEADER-0', 'BAD-HEADER-1', 'BAD-HEADER-2', 'BAD-HEADER-3', 'BAD-HEADER-4', 'BAD-HEADER-5', 'BAD-HEADER-6', 'BAD-HEADER-7', 'BAD-HEADER-8', 'UNCHECKED', 'UNCHECKED-ENCRYPTED', 'OVERSIZED', 'TEMPFAIL', 'MTA-BLOCKED', 'OTHER']);

export class MailLog {
  /** Počty pre diagnostiku. Kľúče sú len z pevných zoznamov, nikdy text zo záznamu. */
  private readonly stat = new Map<string, number>();
  private n(k: string) { this.stat.set(k, (this.stat.get(k) ?? 0) + 1); }
  private msgs: Msg[] = [];
  private byId = new Map<string, Msg[]>();
  private open = new Map<string, Msg>();
  private saved = new Map<string, string>();
  private rows: Full[] = [];
  private text = 0;
  read = 0;
  matched = 0;
  truncated = false;
  constructor(private readonly domains: ReadonlySet<string> = new Set(), private readonly now = Date.now()) {}

  private time(m: RegExpExecArray): number {
    if (m[6]) return Date.parse(m[6]);
    const month = MONTHS.indexOf(m[1]!); const y = new Date(this.now).getFullYear();
    const at = (year: number) => new Date(year, month, +m[2]!, +m[3]!, +m[4]!, +m[5]!).getTime();
    // Rok v zázname nie je; čas v budúcnosti patrí minulému roku.
    return at(y) > this.now + 2 * 86_400_000 ? at(y - 1) : at(y);
  }
  private get(qid: string, at: number): Msg {
    let m = this.open.get(qid);
    if (!m) {
      m = { qid, at, last: at, from: null, size: null, client: '', user: '', msgId: '', hops: new Map(), verdict: '', score: '', reject: '', removed: false, child: false, lines: [] };
      this.msgs.push(m);
      if (qid !== 'NOQUEUE') { this.open.set(qid, m); const a = this.byId.get(qid); if (a) a.push(m); else this.byId.set(qid, [m]); }
    }
    m.last = at;
    return m;
  }
  private keep(m: Msg, line: string) {
    if (m.lines.length >= MAX_LINES) return;
    if (this.text > MAX_TEXT) { this.truncated = true; return; }
    m.lines.push(line); this.text += line.length;
  }

  line(raw: string) {
    this.read++;
    const m = LINE.exec(raw);
    if (!m) { this.n('riadok/iný tvar'); return; }
    this.n(m[6] ? 'čas/ISO' : 'čas/bežný');
    const app = m[7]!; let msg = m[9]!;
    if (app.startsWith('postfix')) this.postfix(raw, m, msg);
    else if (app.startsWith('amavis')) {
      const id = /^\(([^)]+)\) /.exec(msg)?.[1];
      if (!id) { this.n('amavis/bez čísla'); return; }
      msg = msg.slice(id.length + 3);
      if (msg.startsWith('...')) { msg = (this.saved.get(id) ?? '') + msg.slice(3); this.saved.delete(id); }
      if (msg.endsWith('...')) { if (this.saved.size > 5000) this.saved.clear(); this.saved.set(id, msg.slice(0, -3)); this.n('amavis/rozdelený riadok'); return; }
      const v = /^(Passed|Blocked) ([^,{]+?)(?: \{[^}]*\})?,/.exec(msg); const qid = /Queue-ID: ([^,\s]+)/.exec(msg)?.[1];
      if (v) this.n(`amavis/${v[1]} ${VERDICTS.has(v[2]!.trim()) ? v[2]!.trim() : 'iné'}`); else this.n('amavis/iný text');
      if (v && !qid) this.n('amavis/chýba Queue-ID');
      if (!v || !qid) return;
      this.matched++;
      const x = this.open.get(qid) ?? this.byId.get(qid)?.at(-1);
      if (!x) { this.n('amavis/správa sa nenašla'); return; }
      x.verdict = `${v[1]} ${v[2]}`; x.score = /Hits: ([-\d.]+)/.exec(msg)?.[1] ?? '';
      this.keep(x, raw);
    }
  }

  private postfix(raw: string, t: RegExpExecArray, msg: string) {
    const q = QID.exec(msg);
    const parts = t[7]!.split('/'); const name = parts.at(-1)!; const app = APPS.has(name) ? name : 'iný';
    if (!q) { this.n(`postfix/${app}: bez čísla správy`); return; }
    this.matched++;
    const at = this.time(t); const qid = q[1]!; const s = q[2]!;
    const x = this.get(qid, at);
    this.keep(x, raw);
    let m: RegExpExecArray | null;
    if ((m = REJECT.exec(s))) {
      x.client ||= `${m[1]}[${m[2]}]`; x.reject = m[3]!;
      if (m[4] !== undefined) x.from ??= m[4];
      if (qid === 'NOQUEUE' || m[5]) x.hops.set(m[5] ?? '', { to: m[5] ?? '', orig: '', relay: '', status: 'reject', text: m[3]!, at, next: '', tries: 1 });
      return;
    }
    if ((m = TO.exec(s))) {
      const old = x.hops.get(m[1]!); const text = inner(m[5]!);
      x.hops.set(m[1]!, { to: m[1]!, orig: m[2] ?? '', relay: m[3]!, status: m[4]!, text, at, next: /queued as ([A-Za-z0-9]{6,})/.exec(text)?.[1] ?? '', tries: (old?.tries ?? 0) + 1 });
      return;
    }
    if ((m = /^client=([^,\s]+)(?:.*sasl_username=([^,\s]+))?/.exec(s))) { x.client = m[1]!; x.user = m[2] ?? ''; return; }
    if ((m = /^(?:resent-)?message-id=<?([^>\s]*)>?/.exec(s))) { x.msgId = m[1]!; return; }
    if ((m = /^from=<([^>]*)>, status=expired/.exec(s))) { x.from ??= m[1]!; for (const h of x.hops.values()) if (h.status === 'deferred') h.status = 'expired'; return; }
    if ((m = /^from=<([^>]*)>, size=(\d+)/.exec(s))) { x.from = m[1]!; x.size = Number(m[2]); return; }
    if ((m = /^uid=\d+ from=<([^>]*)>/.exec(s))) { x.from ??= m[1]!; x.client ||= tr('tento server'); return; }
    if (/^removed/.test(s)) { x.removed = true; this.open.delete(qid); return; }
    this.n(/^to=</.test(s) ? `postfix/${app}: doručenie v inom tvare` : /reject/.test(s) ? `postfix/${app}: odmietnutie v inom tvare` : `postfix/${app}: iný text`);
  }

  /** Nadväzujúci prechod: to isté číslo fronty krátko po odovzdaní. Čísla sa časom opakujú. */
  private next(h: Hop): Msg | null {
    if (!h.next) return null;
    return this.byId.get(h.next)?.find((x) => x.at >= h.at - 300_000 && x.at <= h.at + 60_000) ?? null;
  }
  private side(email: string) { return this.domains.has(email.split('@').pop()!.toLowerCase()); }

  finish(): this {
    const linked = new Map<Msg, Msg[]>();
    for (const m of this.msgs) for (const h of m.hops.values()) { const n = this.next(h); if (n && n !== m) { n.child = true; this.n('prechod/spojený'); const a = linked.get(m); if (a) a.push(n); else linked.set(m, [n]); } }
    let id = 0;
    const visit = (m: Msg, chain: Msg[]) => {
      const root = chain[0]!; const all = [...chain];
      const add = (h: Hop | null, result: LogResult) => {
        const from = root.from ?? chain.find((x) => x.from !== null)?.from ?? null;
        const text = h?.text ?? m.reject; const verdict = chain.find((x) => x.verdict)?.verdict ?? '';
        const to = h?.to ?? '';
        // Rozpis zoznamu na členov je zapísaný len v prvom prechode.
        const orig = chain.map((x) => x.hops.get(to)?.orig ?? '').find((x) => x && x !== to) ?? '';
        const inside = from ? this.side(from) : root.user !== ''; const target = to ? this.side(to) : false;
        const row: Omit<Full, 'hay'> = {
          id: id++, at: h?.at ?? root.at, from: from ?? '', known: from !== null, to, origTo: orig, size: root.size ?? m.size, result,
          reason: result === 'delivered' ? '' : result === 'blocked' && verdict ? verdict.replace(/^\w+ /, '') : text, relay: h?.relay.replace(/, .*$/, '') ?? '',
          dir: from === '' ? (target ? 'in' : 'out') : inside ? (target ? 'inner' : 'out') : 'in', chain: all,
        };
        this.rows.push({ ...row, hay: `${row.from}\n${row.to}\n${row.origTo}\n${text}\n${chain.map((x) => `${x.qid} ${x.msgId} ${x.client} ${x.user}`).join('\n')}`.toLowerCase() });
      };
      if (!m.hops.size) { if (m.reject) add(null, 'rejected'); else if (!m.removed && m.from !== null) add(null, 'queued'); return; }
      const seen = new Set<Msg>();
      for (const h of m.hops.values()) {
        const n = this.next(h);
        if (n && n !== m && chain.length < 8 && !chain.includes(n)) { if (!seen.has(n)) { seen.add(n); visit(n, [...chain, n]); } continue; }
        const local = LOCAL.test(h.relay);
        // Doručenie miestnemu filtru, na ktoré nič nenadväzuje, znamená, že sa prechody nepodarilo spojiť.
        if (local && h.status === 'sent') this.n(h.next ? 'prechod/nadväzujúca správa chýba' : /discarded|\b(?:spam|infected|banned)\b/i.test(h.text) ? 'prechod/zastavený filtrom' : 'prechod/odpoveď filtra v inom tvare');
        const stopped = local && (/discarded|\b(?:spam|infected|banned)\b/i.test(h.text) || (h.status === 'bounced' && /reject/i.test(h.text)));
        add(h, h.status === 'reject' ? 'rejected' : stopped ? 'blocked' : h.status === 'sent' ? 'delivered' : h.status === 'deferred' ? 'deferred' : 'bounced');
      }
    };
    for (const m of this.msgs) if (!m.child) visit(m, [m]);
    this.rows.sort((a, b) => b.at - a.at || b.id - a.id);
    if (this.rows.length > MAX_ROWS) { this.rows.length = MAX_ROWS; this.truncated = true; }
    this.rows.forEach((r, i) => { r.id = i; });
    this.msgs = []; this.byId.clear(); this.open.clear(); this.saved.clear();
    return this;
  }
  /** Text pre diagnostiku: len počty, žiadna adresa, meno servera ani obsah riadku. */
  summary(): string {
    const c: Partial<Record<LogResult, number>> = {}; let unknown = 0; let lists = 0;
    for (const r of this.rows) { c[r.result] = (c[r.result] ?? 0) + 1; if (!r.known) unknown++; if (r.origTo) lists++; }
    const span = this.range; const hours = span ? Math.round((span.to - span.from) / 3_600_000) : 0;
    return [
      tr`riadkov ${this.read}, o prenose pošty ${this.matched}, doručení ${this.rows.length}, obdobie ${hours} h${this.truncated ? tr(', skrátené') : ''}`,
      tr`výsledky: ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ') || tr('žiadne')}`,
      tr`bez odosielateľa ${unknown}, cez zoznam alebo ďalšiu adresu ${lists}`,
      ...[...this.stat].sort((a, b) => a[0].localeCompare(b[0], lang())).map(([k, v]) => `${k}: ${v}`),
    ].map((x) => `      ${x}`).join('\n');
  }
  get range(): { from: number; to: number } | null { return this.rows.length ? { from: this.rows.at(-1)!.at, to: this.rows[0]!.at } : null; }
  get size() { return this.rows.length; }

  private filter(f: LogFilter): { rows: Full[]; counts: LogPage['counts'] } {
    const words = f.text.toLowerCase().split(/\s+/).filter(Boolean); const from = f.from.trim().toLowerCase(); const to = f.to.trim().toLowerCase();
    const counts: LogPage['counts'] = { delivered: 0, deferred: 0, bounced: 0, blocked: 0, rejected: 0, queued: 0 };
    const rows: Full[] = [];
    for (const r of this.rows) {
      if ((f.since !== null && r.at < f.since) || (f.until !== null && r.at > f.until) || (f.dir && r.dir !== f.dir)) continue;
      if (from && !r.from.toLowerCase().includes(from)) continue;
      if (to && !r.to.toLowerCase().includes(to) && !r.origTo.toLowerCase().includes(to)) continue;
      if (words.some((w) => !r.hay.includes(w))) continue;
      counts[r.result]++;
      if (!f.result || r.result === f.result) rows.push(r);
    }
    return { rows, counts };
  }
  page(f: LogFilter, offset: number, limit = 100): LogPage {
    const { rows, counts } = this.filter(f);
    return { total: rows.length, counts, rows: rows.slice(offset, offset + limit).map(({ chain: _c, hay: _h, ...r }) => r) };
  }
  detail(id: number): LogDetail | null {
    const r = this.rows[id];
    if (!r) return null;
    const { chain, hay: _h, ...row } = r; const root = chain[0]!; const last = chain.at(-1)!;
    const hop = [...last.hops.values()].find((h) => h.to === r.to);
    return { ...row, client: root.client, user: chain.find((x) => x.user)?.user ?? '', msgId: chain.find((x) => x.msgId)?.msgId ?? '', score: chain.find((x) => x.score)?.score ?? '', tries: hop?.tries ?? 0, answer: hop?.text ?? root.reject, lines: chain.flatMap((x) => x.lines) };
  }
  csv(f: LogFilter): { text: string; count: number } {
    const { rows } = this.filter(f);
    const lines = rows.map((r) => [new Date(r.at).toLocaleString(locale()), r.known ? r.from || tr('systémová správa') : '', r.to, r.origTo, DIR[r.dir], RESULT[r.result], r.reason, r.size === null ? '' : String(r.size), r.relay, r.chain.find((x) => x.msgId)?.msgId ?? ''].map(cell).join(';'));
    return { count: rows.length, text: `\uFEFF${[[tr('Čas'), tr('Odosielateľ'), tr('Príjemca'), tr('Pôvodne pre'), tr('Smer'), tr('Výsledok'), tr('Dôvod'), tr('Veľkosť v bajtoch'), tr('Cieľový server'), tr('Číslo správy')].map(cell).join(';'), ...lines].join('\r\n')}\r\n` };
  }
}
export const RESULT: Record<LogResult, string> = { delivered: tr('Doručené'), deferred: tr('Odložené'), bounced: tr('Vrátené'), blocked: tr('Zablokované filtrom'), rejected: tr('Odmietnuté'), queued: tr('Vo fronte') };
export const DIR: Record<LogRow['dir'], string> = { in: tr('Zvonku'), out: tr('Von'), inner: tr('V rámci firmy') };
