export const ADMIN: string;
export const PASSWORD: string;
export interface Mock { port: number; state: { accounts: { id: string; name: string; display: string; status: string; cos: string; limit: number; ownQuota?: boolean; aliases?: string[]; password?: string; must?: string }[]; calls: string[]; raw: string[]; rawBytes: number; ignoreWrites: boolean; dropAfter: string; expired: boolean; broken: Set<string> }; close(): Promise<void> }
export function startMock(o?: { port?: number; extra?: number; broken?: string[]; version?: string }): Promise<Mock>;
