/** Spája nastavenia, certifikát a prihlásenie. Nezávisí od Electronu, preto sa dá testovať samostatne. */
import type { ProbeResult, SessionInfo } from '../shared/types';
import { Diagnostics } from './diagnostics';
import { AppFault } from './errors';
import { SoapClient } from './soap';
import { parseAddress, type Store } from './store';
import { probe, type Target } from './tls';
import { Zimbra } from './zimbra';

export class Service {
  readonly diag = new Diagnostics();
  private checked: ProbeResult | null = null;
  private zimbra: Zimbra | null = null;
  constructor(readonly store: Store) {}

  async probe(address: string): Promise<ProbeResult> {
    const t: Target = parseAddress(address);
    this.checked = null;
    const { valid, cert } = await probe(t);
    const known = this.store.pin(t.host, t.port);
    const state = known ? (known === cert.fingerprint ? 'pinned' : 'changed') : valid ? 'trusted' : 'new';
    this.checked = { ...t, state, cert, ...(state === 'changed' ? { previousFingerprint: known } : {}) };
    return this.checked;
  }

  /** Potvrdiť sa dá len presne ten odtlačok, ktorý sa pred chvíľou ukázal. */
  trust(fingerprint: string): true {
    const c = this.checked;
    if (!c || c.cert.fingerprint !== fingerprint) throw new AppFault('CERT_UNTRUSTED', 'Odtlačok sa nezhoduje s overovaným serverom.');
    this.store.setPin(c.host, c.port, fingerprint);
    this.checked = { ...c, state: 'pinned' };
    return true;
  }

  async login(adminName: string, password: string): Promise<SessionInfo> {
    const c = this.checked;
    if (!c || c.state === 'new' || c.state === 'changed') throw new AppFault('CERT_UNTRUSTED', 'Najprv overte certifikát servera.');
    if (!adminName.trim() || !password) throw new AppFault('BAD_LOGIN', 'Zadajte správcovské konto aj heslo.');
    this.zimbra = null;
    this.diag.clear();
    const z = new Zimbra(new SoapClient({ host: c.host, port: c.port }, this.store.pin(c.host, c.port), this.diag));
    await z.login(adminName.trim(), password);
    this.zimbra = z;
    this.store.remember({ host: c.host, port: c.port, adminName: adminName.trim() });
    return { host: c.host, adminName: adminName.trim(), version: z.version };
  }

  logout(): true { this.zimbra = null; return true; }
  get api(): Zimbra {
    if (!this.zimbra) throw new AppFault('service.AUTH_REQUIRED', 'Najprv sa prihláste.');
    return this.zimbra;
  }
  diagnosticsText(appVersion: string): string { return this.diag.text(appVersion, this.zimbra?.version ?? ''); }
}
