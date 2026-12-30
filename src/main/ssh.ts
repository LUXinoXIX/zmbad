/**
 * Čítanie poštového záznamu cez SSH. Na serveri je pevne určené, čo sa smie spustiť; program posiela len počet súborov.
 * Kľúč servera sa overuje pred prihlásením rovnako ako certifikát správy.
 */
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { Client, utils } from 'ssh2';
import { AppFault } from './errors';
import { tr } from '../shared/i18n';

export interface SshTarget { host: string; port: number; user: string }
export const fingerprintOf = (key: Buffer) => `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;

export function newKey(): { secret: string; publicKey: string } {
  const k = utils.generateKeyPairSync('ed25519', { comment: 'orbita-sprava' });
  return { secret: k.private, publicKey: k.public.trim() };
}

/** Príkazy, ktoré správca raz spustí na serveri ako root. */
export function setupScript(user: string, publicKey: string): string {
  if (!/^[a-z_][a-z0-9_-]{0,30}$/.test(user)) throw new AppFault('BAD_INPUT', tr('Meno používateľa na serveri môže mať len malé písmená bez diakritiky, číslice, pomlčku a podčiarkovník.'));
  if (!/^ssh-ed25519 [A-Za-z0-9+/=]+ orbita-sprava$/.test(publicKey)) throw new AppFault('BAD_INPUT', tr('Kľúč nie je platný.'));
  return `cat > /usr/local/bin/orbita-maillog <<'KONIEC'
#!/bin/sh
# Len číta poštový záznam Zimbry. Nič iné tento prístup nedovolí.
cd /var/log || exit 1
n="$SSH_ORIGINAL_COMMAND"
case "$n" in
  test) if [ -r zimbra.log ]; then echo OK; else echo NECITATELNY; fi; exit 0 ;;
  [1-9]|[1-9][0-9]) ;;
  *) exit 2 ;;
esac
ls -1t zimbra.log* | head -n "$n" | tac | while read -r f; do
  [ -r "$f" ] && gzip -cdf "$f" 2>/dev/null
done | gzip -c
KONIEC
chown root:root /usr/local/bin/orbita-maillog
chmod 755 /usr/local/bin/orbita-maillog
id ${user} >/dev/null 2>&1 || useradd -m -s /bin/sh ${user}
usermod -p '*' ${user}
H=$(getent passwd ${user} | cut -d: -f6)
mkdir -p "$H/.ssh"
echo 'command="/usr/local/bin/orbita-maillog",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ${publicKey}' > "$H/.ssh/authorized_keys"
chown -R root:root "$H/.ssh"
chmod 755 "$H/.ssh"
chmod 644 "$H/.ssh/authorized_keys"
for f in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -lf "$f"; done
`;
}

/** Spustí povolený príkaz. seen dostane odtlačok servera; false = nepripájať sa. */
export async function run<T>(t: SshTarget, secret: string, command: string, seen: (fingerprint: string) => boolean, read: (out: Readable) => Promise<T>): Promise<T> {
  if (!/^(test|[1-9]\d?)$/.test(command)) throw new AppFault('NOT_ALLOWED', tr('Tento príkaz program neposiela.'));
  const c = new Client();
  let refused = false;
  try {
    return await new Promise<T>((ok, fail) => {
      const stop = (e: AppFault) => { fail(e); c.destroy(); };
      c.on('error', (e: Error & { level?: string; code?: string }) => fail(refused ? new AppFault('SSH_HOST', tr('Kľúč servera nie je overený.')) : e.level === 'client-authentication' ? new AppFault('SSH_AUTH', tr('Server kľúč programu neprijal. Spustili ste na ňom prípravné príkazy?')) : new AppFault(e.code ?? 'SSH', e.code === 'ECONNREFUSED' ? tr('Server na tomto porte SSH neprijíma.') : e.code === 'ENOTFOUND' ? tr('Server s touto adresou sa nenašiel.') : tr('Spojenie cez SSH sa nepodarilo. Skontrolujte adresu, port a či ste vo vnútornej sieti.'))));
      c.on('close', () => fail(new AppFault('SSH', tr('Server spojenie SSH ukončil.'))));
      c.on('ready', () => c.exec(command, (e, ch) => {
        if (e) { stop(new AppFault('SSH', tr('Server čítanie záznamu odmietol.'))); return; }
        let idle: NodeJS.Timeout;
        const alive = () => { clearTimeout(idle); idle = setTimeout(() => stop(new AppFault('SSH', tr('Server prestal posielať údaje.'))), 120_000); };
        alive(); ch.on('data', alive); ch.pause(); ch.stderr.resume();
        read(ch).then((v) => { clearTimeout(idle); ok(v); }, (x: unknown) => { clearTimeout(idle); fail(x); });
      }));
      c.connect({ host: t.host, port: t.port, username: t.user, privateKey: secret, readyTimeout: 20_000, keepaliveInterval: 15_000, hostVerifier: (key: Buffer) => { const yes = seen(fingerprintOf(key)); refused = !yes; return yes; } });
    });
  } finally { c.end(); }
}
