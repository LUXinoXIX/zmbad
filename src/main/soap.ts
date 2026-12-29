/** Administrátorské SOAP rozhranie Zimbry vo formáte JSON. Prvá etapa: iba volania, ktoré nič nemenia. */
import { AppFault, soapFault } from './errors';
import { shapeOf, type Diagnostics } from './diagnostics';
import { request, type Target } from './tls';
import type { CertInfo } from '../shared/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type J = any;

/** Jediné volania, ktoré program smie odoslať. Všetko ostatné sa zastaví ešte pred spojením. */
export const READ_ONLY_CALLS: ReadonlySet<string> = new Set([
  'Auth', 'GetVersionInfo', 'SearchDirectory', 'GetAccount', 'GetAccountMembership', 'GetAllCos', 'GetAllServers',
  'GetQuotaUsage', 'GetServiceStatus', 'GetMailQueueInfo', 'GetMailQueue', 'GetLoggerStats',
]);

export class SoapClient {
  private token = '';
  cert: CertInfo | null = null;
  constructor(readonly target: Target, private readonly pin: string | undefined, private readonly diag: Diagnostics) {}

  async login(name: string, password: string): Promise<void> {
    const r = await this.call('Auth', { name, password });
    const token = r.authToken?.[0]?._content ?? r.authToken?._content ?? r.authToken;
    if (typeof token !== 'string' || !token) throw new AppFault('NO_TOKEN', 'Server nevrátil prihlásenie.');
    this.token = token;
  }

  async call(name: string, body: Record<string, unknown> = {}): Promise<J> {
    if (!READ_ONLY_CALLS.has(name)) throw new AppFault('READ_ONLY', 'Program je len na čítanie, táto operácia nie je povolená.');
    const started = Date.now();
    try {
      const data = await this.send(name, body);
      this.diag.add({ call: name, ok: true, ms: Date.now() - started, shape: name === 'Auth' ? undefined : shapeSafe(data) });
      return data;
    } catch (e) {
      this.diag.add({ call: name, ok: false, ms: Date.now() - started, code: e instanceof AppFault ? e.code : 'UNKNOWN' });
      throw e;
    }
  }

  private async send(name: string, body: Record<string, unknown>): Promise<J> {
    const envelope = {
      Header: { context: { _jsns: 'urn:zimbra', ...(this.token ? { authToken: { _content: this.token } } : {}), format: { type: 'js' }, userAgent: { name: 'OrbitaSprava' } } },
      Body: { [`${name}Request`]: { _jsns: 'urn:zimbraAdmin', ...body } },
    };
    const r = await request(this.target, this.pin, `/service/admin/soap/${name}Request`, JSON.stringify(envelope));
    this.cert = r.cert;
    let json: J;
    try { json = JSON.parse(r.body); } catch {
      throw r.status === 404
        ? new AppFault('NOT_ZIMBRA', 'Na tejto adrese nie je správa Zimbry. Skontrolujte adresu a port.')
        : new AppFault('BAD_REPLY', `Server vrátil odpoveď, ktorej program nerozumie (stav ${r.status}).`);
    }
    const fault = json?.Body?.Fault;
    if (fault) throw soapFault(String(fault.Detail?.Error?.Code ?? ''));
    const reply = json?.Body?.[`${name}Response`];
    if (!reply) throw new AppFault('BAD_REPLY', 'Server vrátil neúplnú odpoveď.');
    return reply;
  }
}

const shapeSafe = (d: J) => shapeOf(d).slice(0, 1500);
