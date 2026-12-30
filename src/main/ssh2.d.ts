declare module 'ssh2' {
  import type { Duplex, Readable } from 'node:stream';
  export interface Channel extends Duplex { stderr: Readable }
  export class Client {
    on(e: 'error', f: (e: Error & { level?: string; code?: string }) => void): this;
    on(e: 'ready' | 'close', f: () => void): this;
    exec(command: string, cb: (e: Error | undefined, ch: Channel) => void): void;
    connect(o: { host: string; port: number; username: string; privateKey: string; readyTimeout: number; keepaliveInterval: number; hostVerifier: (key: Buffer) => boolean }): void;
    end(): void;
    destroy(): void;
  }
  const all: unknown;
  export default all;
  export const utils: { generateKeyPairSync(type: 'ed25519', o: { comment: string }): { private: string; public: string } };
}
