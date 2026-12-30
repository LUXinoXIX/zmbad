/**
 * Spojenie so serverom. Certifikát sa kontroluje vždy PRED odoslaním prvého bajtu požiadavky:
 * buď je platný, alebo jeho odtlačok SHA-256 súhlasí s tým, ktorý správca potvrdil.
 */
import https from 'node:https';
import { createWriteStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import net from 'node:net';
import { pipeline } from 'node:stream/promises';
import tls from 'node:tls';
import type { CertInfo } from '../shared/types';
import { AppFault, networkFault } from './errors';
import { tr } from '../shared/i18n';

export interface Target { host: string; port: number }
const CONNECT_TIMEOUT = 15_000;
const REPLY_TIMEOUT = 90_000;
/** Mazanie a záloha veľkej schránky trvajú dlho. */
export const LONG_TIMEOUT = 20 * 60_000;
const MAX_REPLY = 200 * 1024 * 1024;

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? '';

function describe(c: tls.PeerCertificate): CertInfo {
  return {
    subject: first(c.subject?.CN) || first(c.subject?.O) || tr('neuvedené'),
    issuer: first(c.issuer?.CN) || first(c.issuer?.O) || tr('neuvedené'),
    validTo: new Date(c.valid_to).toISOString(),
    fingerprint: c.fingerprint256,
  };
}

/** Otvorí šifrované spojenie a vráti ho aj s výsledkom kontroly. Nič cez neho neposiela. */
function open(t: Target): Promise<{ socket: tls.TLSSocket; valid: boolean; cert: CertInfo }> {
  return new Promise((resolve, reject) => {
    // Výsledok kontroly sa číta zo `socket.authorized`; rozhoduje o ňom volajúci (request nižšie).
    const socket = tls.connect({
      host: t.host, port: t.port, rejectUnauthorized: false, minVersion: 'TLSv1.2',
      ...(net.isIP(t.host) ? {} : { servername: t.host }),
    });
    const timer = setTimeout(() => socket.destroy(new AppFault('ETIMEDOUT', tr('Server neodpovedá. Skontrolujte, či ste vo vnútornej sieti.'))), CONNECT_TIMEOUT);
    socket.once('error', (e) => { clearTimeout(timer); reject(networkFault(e)); });
    socket.once('secureConnect', () => {
      clearTimeout(timer);
      const peer = socket.getPeerCertificate();
      if (!peer?.fingerprint256) { socket.destroy(); reject(new AppFault('NO_CERT', tr('Server neposlal certifikát.'))); return; }
      resolve({ socket, valid: socket.authorized, cert: describe(peer) });
    });
  });
}

export async function probe(t: Target): Promise<{ valid: boolean; cert: CertInfo }> {
  const { socket, valid, cert } = await open(t);
  socket.destroy();
  return { valid, cert };
}

async function verified(t: Target, pin: string | undefined): Promise<{ socket: tls.TLSSocket; cert: CertInfo }> {
  const { socket, valid, cert } = await open(t);
  // Zapamätaný odtlačok má prednosť: ak sa zmenil, spojenie sa zastaví aj pri platnom certifikáte.
  if (pin ? cert.fingerprint !== pin : !valid) {
    socket.destroy();
    throw new AppFault('CERT_UNTRUSTED', tr('Certifikát servera sa zmenil alebo nie je overený. Pripojenie bolo zastavené a nič sa neodoslalo.'));
  }
  return { socket, cert };
}

/** Stiahne súbor na disk. Kým nie je celý, má príponu .part, aby sa nedal pomýliť s hotovou zálohou. */
export async function download(t: Target, pin: string | undefined, path: string, cookie: string, file: string): Promise<number> {
  const { socket } = await verified(t, pin);
  const part = `${file}.part`;
  try {
    const size = await new Promise<number>((resolve, reject) => {
      const fail = (e: unknown) => { socket.destroy(); reject(networkFault(e)); };
      const req = https.request({ host: t.host, port: t.port, path, createConnection: () => socket, headers: { Cookie: cookie, Connection: 'close' } }, (res) => {
        if (res.statusCode === 204) { res.resume(); resolve(0); return; }
        if (res.statusCode !== 200) { res.resume(); fail(new AppFault('BACKUP', tr`Server zálohu nevydal (stav ${res.statusCode}).`)); return; }
        const expected = Number(res.headers['content-length'] ?? NaN);
        const out = createWriteStream(part, { mode: 0o600 });
        pipeline(res, out).then(() => {
          if (!res.complete || (Number.isFinite(expected) && out.bytesWritten !== expected)) fail(new AppFault('BACKUP', tr('Záloha sa nestiahla celá. Skúste to znova.')));
          else resolve(out.bytesWritten);
        }, (e: NodeJS.ErrnoException) => fail(e.code === 'ENOSPC' ? new AppFault('BACKUP', tr('Na disku nie je dosť miesta.')) : e));
      });
      req.setTimeout(LONG_TIMEOUT, () => fail(new AppFault('ETIMEDOUT', tr('Server neodpovedal včas.'))));
      req.on('error', fail);
      req.end();
    });
    if (size > 0) await rename(part, file);
    return size;
  } finally { await rm(part, { force: true }); }
}

export async function request(t: Target, pin: string | undefined, path: string, body: string, timeout = REPLY_TIMEOUT): Promise<{ status: number; body: string; cert: CertInfo }> {
  const { socket, cert } = await verified(t, pin);
  return new Promise((resolve, reject) => {
    const fail = (e: unknown) => { socket.destroy(); reject(networkFault(e)); };
    const req = https.request({
      host: t.host, port: t.port, path, method: 'POST',
      // Bez voľby agent: inak by Node otvoril druhé spojenie a overený socket by nepoužil.
      createConnection: () => socket,
      headers: { 'Content-Type': body.startsWith('<') ? 'application/soap+xml; charset=utf-8' : 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), Connection: 'close' },
    }, (res) => {
      const parts: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_REPLY) fail(new AppFault('TOO_LARGE', tr('Odpoveď servera je príliš veľká.')));
        else parts.push(c);
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(parts).toString('utf8'), cert }));
      res.on('error', fail);
    });
    req.setTimeout(timeout, () => fail(new AppFault('ETIMEDOUT', tr('Server neodpovedal včas.'))));
    req.on('error', fail);
    req.end(body);
  });
}
