export const ADMIN: string;
export const PASSWORD: string;
export interface Mock { port: number; state: { calls: string[]; rawBytes: number; expired: boolean; broken: Set<string> }; close(): Promise<void> }
export function startMock(o?: { port?: number; extra?: number; broken?: string[]; version?: string }): Promise<Mock>;
