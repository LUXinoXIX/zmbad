/** Typy spoločné pre hlavný proces a rozhranie. */
export interface Settings { host: string; port: number; adminName: string }

export interface CertInfo { subject: string; issuer: string; validTo: string; fingerprint: string }

/** trusted = platný certifikát, pinned = zhodný so zapamätaným, new = neznámy, changed = iný než zapamätaný */
export type CertState = 'trusted' | 'pinned' | 'new' | 'changed';
export interface ProbeResult { host: string; port: number; state: CertState; cert: CertInfo; previousFingerprint?: string }

export interface SessionInfo { host: string; adminName: string; version: string }

export type AccountStatus = 'active' | 'lockout' | 'locked' | 'closed' | 'maintenance' | 'pending' | 'unknown';

export interface AccountRow {
  id: string; email: string; displayName: string; status: AccountStatus; cos: string;
  /** null = údaj zo servera neprišiel */
  usedBytes: number | null;
  /** 0 = bez obmedzenia, null = neznáme */
  quotaBytes: number | null;
  lastLogin: number | null; created: number | null; isAdmin: boolean; isSystem: boolean;
}

export interface AccountDetail extends AccountRow {
  aliases: string[]; forwardUser: string[]; forwardHidden: string[]; keepsCopy: boolean;
  imap: boolean | null; pop3: boolean | null; lists: Listing[] | null;
}
export interface Listing { name: string; via: string }

/** Časť obrazovky, ktorá môže zlyhať samostatne. */
export type Part<T> = { ok: true; data: T } | { ok: false; error: string };

export interface ServiceRow { server: string; service: string; running: boolean }
export interface QueueCount { name: string; count: number }
export interface DiskRow { name: string; usedPercent: number }

export interface Overview {
  accounts: Part<{ total: number; domains: number; byStatus: Record<string, number>; usedBytes: number | null; inactive: { count: number; bytes: number } }>;
  fullest: Part<AccountRow[]>;
  almostFull: Part<number>;
  services: Part<ServiceRow[]>;
  queue: Part<QueueCount[]>;
}
export interface ServerInfo {
  version: string; unsupported: boolean; cert: CertInfo;
  services: Part<ServiceRow[]>; queue: Part<QueueCount[]>; disks: Part<DiskRow[]>;
}
export interface QueueItem { id: string; from: string; to: string; receivedAt: number | null; sizeBytes: number | null; reason: string }
export interface QueueList { items: QueueItem[]; total: number }

export interface AppError { code: string; message: string }
export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

export interface Api {
  getSettings(): Promise<Result<Settings>>;
  probe(address: string): Promise<Result<ProbeResult>>;
  trust(fingerprint: string): Promise<Result<true>>;
  login(adminName: string, password: string): Promise<Result<SessionInfo>>;
  logout(): Promise<Result<true>>;
  overview(refresh: boolean): Promise<Result<Overview>>;
  accounts(refresh: boolean): Promise<Result<AccountRow[]>>;
  account(id: string): Promise<Result<AccountDetail>>;
  server(): Promise<Result<ServerInfo>>;
  queue(name: string): Promise<Result<QueueList>>;
  diagnostics(): Promise<Result<string>>;
  copyDiagnostics(): Promise<Result<true>>;
}
