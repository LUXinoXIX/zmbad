export const ADMIN: string;
export const PASSWORD: string;
export interface Mock { port: number; state: { accounts: { id: string; name: string; display: string; status: string; cos: string; limit: number; ownQuota?: boolean; aliases?: string[]; password?: string; must?: string; used: number; mail?: Record<string, string | string[]> }[]; calls: string[]; raw: string[]; rawBytes: number; ignoreWrites: boolean; webmail: string; webmailCookie: string; delegated: string; cutBackup: boolean; dropAfter: string; expired: boolean; broken: Set<string> }; close(): Promise<void> }
export function startMock(o?: { port?: number; extra?: number; broken?: string[]; version?: string }): Promise<Mock>;
