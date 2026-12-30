/** Typy spoločné pre hlavný proces a rozhranie. */
import type { SettingsOf } from './settings';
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
  imap: boolean | null; pop3: boolean | null; forwardAllowed: boolean | null; lists: Listing[] | null;
  /** Hodnoty nastavené priamo na konte; prázdny text = preberá sa z triedy alebo domény. */
  own: Record<EditAttr, string>;
  /** Platné hodnoty vrátane tých z triedy. */
  eff: Record<EditAttr, string>;
  /** Konto, ktorým je správca práve prihlásený. */
  isOwn: boolean;
}
export type EditAttr = 'displayName' | 'zimbraCOSId' | 'zimbraMailQuota' | 'zimbraAccountStatus' | 'zimbraPasswordMustChange'
  | 'zimbraPrefMailForwardingAddress' | 'zimbraMailForwardingAddress' | 'zimbraPrefMailLocalDeliveryDisabled' | 'zimbraFeatureMailForwardingEnabled'
  | 'zimbraPrefOutOfOfficeReplyEnabled' | 'zimbraPrefOutOfOfficeFromDate' | 'zimbraPrefOutOfOfficeUntilDate' | 'zimbraPrefOutOfOfficeReply'
  | 'zimbraImapEnabled' | 'zimbraPop3Enabled'
  | 'givenName' | 'sn' | 'title' | 'company' | 'ou' | 'telephoneNumber' | 'mobile' | 'physicalDeliveryOfficeName' | 'street' | 'l' | 'postalCode' | 'zimbraNotes'
  | 'zimbraPrefCalendarAutoAddInvites' | 'zimbraPrefCalendarAllowForwardedInvite' | 'zimbraPrefCalendarSendInviteDeniedAutoReply' | 'zimbraPrefCalendarFirstDayOfWeek' | 'zimbraPrefCalendarWorkingHours' | 'zimbraPrefCalendarForwardInvitesTo'
  | 'zimbraFeatureCalendarEnabled' | 'zimbraFeatureContactsEnabled' | 'zimbraFeatureTasksEnabled' | 'zimbraFeatureBriefcasesEnabled' | 'zimbraFeatureSharingEnabled' | 'zimbraFeatureFiltersEnabled' | 'zimbraFeatureOutOfOfficeReplyEnabled' | 'zimbraFeatureSignaturesEnabled' | 'zimbraFeatureIdentitiesEnabled' | 'zimbraFeatureReadReceiptsEnabled' | 'zimbraFeatureGalEnabled' | 'zimbraFeatureChangePasswordEnabled' | 'zimbraFeatureImportFolderEnabled' | 'zimbraFeatureExportFolderEnabled' | 'zimbraFeatureOptionsEnabled' | 'zimbraDumpsterEnabled';

export interface ForwardRow { id: string; email: string; displayName: string; to: string; external: boolean; kind: 'user' | 'hidden' | 'filter'; rule: string; keepsCopy: boolean; allowed: boolean }
export interface DeleteInfo {
  email: string; displayName: string; usedBytes: number | null; lastLogin: number | null;
  aliases: string[]; lists: string[] | null; forwardedFrom: string[] | null;
}
export type MailboxResult = { state: 'opened' } | { state: 'cert'; probe: ProbeResult };

export type ChangeRequest =
  /** reason je povinný, ak sa mení skryté presmerovanie */
  | { kind: 'modify'; id: string; attrs: Partial<Record<EditAttr, string>>; reason?: string }
  /** Zdieľanie priečinka. Prázdne perm = zrušiť zdieľanie. */
  | { kind: 'share'; id: string; folderId: string; grantee: { zid: string; gt: string; name: string } | { email: string } | { everyone: true }; perm: string }
  | { kind: 'delete'; id: string; typed: string; reason: string }
  | { kind: 'password'; id: string; password: string; mustChange: boolean }
  | { kind: 'aliasAdd' | 'aliasRemove'; id: string; alias: string }
  | { kind: 'rename'; id: string; email: string; alias: 'keep' | 'none' | 'drop' }
  | { kind: 'create'; email: string; displayName: string; cosId: string; password: string; mustChange: boolean }
  /** Zneplatní všetky prihlásenia do webmailu a telefónov. */
  | { kind: 'logoutAll'; id: string }
  /** rule = členov určuje pravidlo na serveri */
  | { kind: 'listCreate'; email: string; displayName: string; rule?: { by: 'domain' | 'cos' | 'ou'; value: string } }
  | { kind: 'listOwner'; id: string; who: { email: string } | { zid: string; gt: string; name: string }; on: boolean }
  | { kind: 'resourceRename'; id: string; email: string }
  | { kind: 'listModify'; id: string; attrs: Partial<Record<ListAttr, string>> }
  | { kind: 'listRename'; id: string; email: string }
  | { kind: 'listMembers'; id: string; add: string[]; remove: string[] }
  | { kind: 'listAlias'; id: string; alias: string; on: boolean }
  /** Kto smie do zoznamu písať. members = členovia tohto zoznamu. */
  | { kind: 'listSender'; id: string; who: { zid: string; gt: string; name: string } | { email: string } | { everyone: true } | { members: true }; on: boolean }
  | { kind: 'listDelete'; id: string; typed: string; reason: string }
  | { kind: 'resourceCreate'; email: string; attrs: Partial<Record<ResourceAttr, string>> }
  | { kind: 'resourceModify'; id: string; attrs: Partial<Record<ResourceAttr, string>> }
  | { kind: 'resourceDelete'; id: string; typed: string; reason: string }
  /** Nastavenia z pevného zoznamu v settings.ts. Hodnoty zoznamov sú po riadkoch. */
  | { kind: 'settings'; of: SettingsOf; id: string; attrs: Record<string, string>; reason?: string }
  | { kind: 'domainCreate'; name: string; cosId: string }
  | { kind: 'domainDelete'; id: string; typed: string; reason: string }
  | { kind: 'cosCreate'; name: string; from: string }
  | { kind: 'cosRename'; id: string; name: string }
  | { kind: 'cosDelete'; id: string; typed: string; reason: string }
  | { kind: 'zimlet'; name: string; on: boolean };

export interface Entity { id: string; name: string; values: Record<string, string>; accounts: number | null; protected: boolean; alias: boolean }
export interface ServerSettings { domains: Entity[]; classes: Entity[]; config: Entity }
export interface ZimletRow { name: string; on: boolean; system: boolean }
export interface CertRow { service: string; server: string; subject: string; issuer: string; validTo: string; names: string }
export interface Point { t: number; v: number }
export interface Graphs { mail: Point[]; spam: Point[]; cpu: Point[]; memory: Point[] }

export type ListAttr = 'displayName' | 'zimbraHideInGal' | 'zimbraMailStatus';
export interface ListRow { id: string; email: string; displayName: string; dynamic: boolean; hidden: boolean; receives: boolean }
/** in = na tomto serveri, out = mimo firmy, missing = naša doména, ale adresa neexistuje */
export interface Member { email: string; where: 'in' | 'out' | 'missing' }
export interface Sender { zid: string; gt: string; name: string; deny: boolean }
export interface ListDetail extends ListRow {
  aliases: string[]; members: Member[]; owners: { zid: string; gt: string; name: string }[];
  /** Prázdne = písať smie ktokoľvek. null = nepodarilo sa zistiť. */
  senders: Sender[] | null;
  /** Obmedzenie odosielateľov server vynucuje len so zapnutou službou milter. null = neznáme. */
  enforced: boolean | null;
  /** Členov určuje pravidlo na serveri, preto sa nedajú pridávať ani odoberať. */
  byRule: boolean; own: Record<ListAttr, string>;
}

export type ResourceAttr = 'displayName' | 'zimbraCalResType' | 'zimbraAccountStatus' | 'zimbraCalResLocationDisplayName' | 'zimbraCalResBuilding' | 'zimbraCalResFloor' | 'zimbraCalResRoom' | 'zimbraCalResCapacity'
  | 'zimbraCalResContactName' | 'zimbraCalResContactEmail' | 'zimbraCalResContactPhone' | 'zimbraCalResAutoAcceptDecline' | 'zimbraCalResAutoDeclineIfBusy' | 'zimbraCalResAutoDeclineRecurring' | 'zimbraPrefCalendarForwardInvitesTo';
export interface Resource { id: string; email: string; own: Record<ResourceAttr, string> }

export type BulkAttr = 'zimbraMailQuota' | 'zimbraCOSId' | 'zimbraAccountStatus';
export type BulkRequest = { kind: 'modify'; ids: string[]; attrs: Partial<Record<BulkAttr, string>> } | { kind: 'import'; text: string; mustChange: boolean };
export interface BulkItem { target: string; rows: PlanRow[]; warnings: string[]; state: 'ready' | 'skip' | 'done' | 'failed' | 'unsure' | 'stopped'; note: string }
export interface BulkStatus {
  planId: string; title: string; phase: 'checking' | 'ready' | 'running' | 'finished'; done: number; total: number; items: BulkItem[];
  /** Prečo sa dávka zastavila skôr. */
  stopped: string;
  /** Počet hesiel, ktoré vymyslel program a treba ich odovzdať používateľom. */
  passwords: number;
}

export interface Grant { zid: string; gt: string; name: string; perm: string }
export interface SharedFolder { id: string; path: string; view: string; grants: Grant[] }
export interface Mounted { path: string; view: string; owner: string; perm: string }
export interface Shares { folders: SharedFolder[]; mounted: Mounted[] }

export type QueueOp = 'hold' | 'release' | 'requeue' | 'delete';
/** Koľko správ server spracoval za posledných 24 hodín podľa služby logger. */
export interface MailFlow { delivered: number; spam: number; virus: number; lastAt: number | null }

export interface PlanRow { label: string; before: string; after: string }
/** Čo sa zmení. Vykoná sa až po potvrdení a len ak sa konto medzitým nezmenilo. */
export interface Plan { planId: string; title: string; target: string; rows: PlanRow[]; warnings: string[]; canUndo: boolean }

export type JournalState = 'pending' | 'done' | 'failed' | 'unsure';
export interface JournalEntry {
  id: string; at: number; admin: string; server: string; title: string; target: string; rows: PlanRow[];
  state: JournalState; note?: string; canUndo: boolean; undone: boolean;
}
export interface EditOptions { classes: { id: string; name: string }[]; domains: string[] }
export interface Listing { name: string; via: string }

/** Časť obrazovky, ktorá môže zlyhať samostatne. */
export type Part<T> = { ok: true; data: T } | { ok: false; error: string };

export interface ServiceRow { server: string; service: string; running: boolean }
export interface QueueCount { name: string; count: number }
export interface DiskRow { name: string; usedPercent: number; usedBytes: number | null; totalBytes: number | null }

export interface Overview {
  accounts: Part<{ total: number; domains: number; byStatus: Record<string, number>; usedBytes: number | null; inactive: { count: number; bytes: number } }>;
  fullest: Part<AccountRow[]>;
  almostFull: Part<number>;
  services: Part<ServiceRow[]>;
  queue: Part<QueueCount[]>;
  disks: Part<DiskRow[]>;
  /** Certifikát, cez ktorý je program pripojený. */
  cert: CertInfo;
}
/** latest = číslo novšej verzie alebo null */
export interface AboutInfo { version: string; electron: string; chromium: string; platform: string }
export interface UpdateInfo { current: string; enabled: boolean; checkedAt: number | null; latest: string | null; /** Známa novšia verzia aj pri vypnutej dennej kontrole. */ available: string | null; /** Dá sa nová verzia nainštalovať priamo z programu? */ canInstall: boolean; /** Verzia, ktorej inštalácia sa naposledy nepodarila. */ failed: string | null }
export interface UpdateProgress { phase: 'idle' | 'download' | 'install'; done: number; total: number }
export interface ServerInfo {
  version: string; unsupported: boolean; cert: CertInfo;
  services: Part<ServiceRow[]>; queue: Part<QueueCount[]>; disks: Part<DiskRow[]>; flow: Part<MailFlow>;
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
  /** Čas, do ktorého sú úpravy zapnuté, alebo null. */
  editsUntil(): Promise<Result<number | null>>;
  setEdits(on: boolean): Promise<Result<number | null>>;
  editOptions(): Promise<Result<EditOptions>>;
  plan(change: ChangeRequest): Promise<Result<Plan>>;
  planUndo(entryId: string): Promise<Result<Plan>>;
  apply(planId: string): Promise<Result<JournalEntry>>;
  forwards(): Promise<Result<ForwardRow[]>>;
  deleteInfo(id: string): Promise<Result<DeleteInfo>>;
  /** Vráti veľkosť zálohy v bajtoch, 0 = prázdna schránka, null = správca zrušil ukladanie. */
  backup(id: string): Promise<Result<number | null>>;
  openMailbox(id: string, reason: string): Promise<Result<MailboxResult>>;
  shares(id: string): Promise<Result<Shares>>;
  queueAction(name: string, op: QueueOp, ids: string[]): Promise<Result<JournalEntry>>;
  queueFlush(): Promise<Result<JournalEntry>>;
  /** Vráti počet uložených záznamov, null = správca zrušil ukladanie. */
  exportJournal(): Promise<Result<number | null>>;
  journal(): Promise<Result<JournalEntry[]>>;
  lists(): Promise<Result<ListRow[]>>;
  list(id: string): Promise<Result<ListDetail>>;
  resources(): Promise<Result<Resource[]>>;
  /** Skontroluje celú dávku, nič nemení. Priebeh ukazuje bulkStatus. */
  bulkPlan(r: BulkRequest): Promise<Result<BulkStatus>>;
  bulkApply(planId: string): Promise<Result<BulkStatus>>;
  bulkStatus(): Promise<Result<BulkStatus | null>>;
  /** Dokončí rozrobené konto a ďalšie už nezačne. */
  bulkStop(): Promise<Result<true>>;
  bulkClear(): Promise<Result<true>>;
  repair(id: string, op: 'counts' | 'reindex' | 'cancel'): Promise<Result<JournalEntry>>;
  repairStatus(id: string): Promise<Result<Reindex>>;
  /** Zmazané správy, ktoré server ešte drží. Dôvod sa zapíše do denníka. */
  trashOpen(id: string, reason: string): Promise<Result<TrashPage>>;
  trashSearch(text: string, offset: number): Promise<Result<TrashPage>>;
  trashRecover(ids: string[]): Promise<Result<JournalEntry>>;
  trashClose(): Promise<Result<true>>;
  updateDaily(): Promise<Result<UpdateInfo>>;
  updateCheck(): Promise<Result<UpdateInfo>>;
  updateInfo(): Promise<Result<UpdateInfo>>;
  updateSet(on: boolean): Promise<Result<UpdateInfo>>;
  /** Stiahne, overí a nainštaluje novú verziu. Program sa pri tom zatvorí a spustí znova. */
  updateInstall(): Promise<Result<true>>;
  updateProgress(): Promise<Result<UpdateProgress>>;
  updateCancel(): Promise<Result<true>>;
  /** Otvorí stránku novej verzie v prehliadači. */
  updateOpen(): Promise<Result<true>>;
  /** Uloží jazyk a spustí program znova. */
  setLanguage(l: 'sk' | 'en'): Promise<Result<true>>;
  /** Otvorí príručku vo vlastnom okne. */
  helpOpen(): Promise<Result<true>>;
  about(): Promise<Result<AboutInfo>>;
  aboutLink(to: 'coffee' | 'code'): Promise<Result<true>>;
  settings(): Promise<Result<ServerSettings>>;
  zimlets(): Promise<Result<ZimletRow[]>>;
  certs(refresh?: boolean): Promise<Result<CertRow[]>>;
  graphs(days: number): Promise<Result<Graphs>>;
  logSetup(): Promise<Result<LogSetup>>;
  /** Vytvorí kľúč a vráti príkazy, ktoré treba raz spustiť na serveri. */
  logPrepare(host: string, port: number, user: string): Promise<Result<string>>;
  logConnect(): Promise<Result<LogConnect>>;
  logTrust(fingerprint: string): Promise<Result<true>>;
  logForget(): Promise<Result<true>>;
  copyText(text: string): Promise<Result<true>>;
  /** null = správca nevybral súbor */
  logLoad(from: { days: number } | 'file'): Promise<Result<LogInfo | null>>;
  logPage(f: LogFilter, offset: number): Promise<Result<LogPage>>;
  logDetail(id: number): Promise<Result<LogDetail | null>>;
  logExport(f: LogFilter): Promise<Result<number | null>>;
  savePasswords(): Promise<Result<number | null>>;
  saveTemplate(): Promise<Result<boolean | null>>;
  queue(name: string): Promise<Result<QueueList>>;
  diagnostics(): Promise<Result<string>>;
  copyDiagnostics(): Promise<Result<true>>;
}

export type LogResult = 'delivered' | 'deferred' | 'bounced' | 'blocked' | 'rejected' | 'queued';
export interface LogRow {
  id: number; at: number; from: string;
  /** false = začiatok správy je v staršom zázname, odosielateľ sa nedá zistiť */
  known: boolean;
  to: string; origTo: string; size: number | null; result: LogResult; reason: string; relay: string; dir: 'in' | 'out' | 'inner';
}
export interface LogDetail extends LogRow { client: string; user: string; msgId: string; score: string; tries: number; answer: string; lines: string[] }
export interface LogFilter { text: string; from: string; to: string; result: LogResult | ''; dir: LogRow['dir'] | ''; since: number | null; until: number | null }
export interface LogPage { total: number; counts: Record<LogResult, number>; rows: LogRow[] }
export interface LogInfo { source: string; rows: number; lines: number; from: number | null; to: number | null; truncated: boolean }
export interface LogSetup { host: string; port: number; user: string; publicKey: string; hostKey: string; ready: boolean }
export type LogConnect = { state: 'ok' } | { state: 'key'; fingerprint: string; changed: boolean };
export interface Reindex { running: boolean; done: number; left: number; failed: number }
export interface TrashItem { id: string; at: number | null; from: string; subject: string; sizeBytes: number | null }
export interface TrashPage { items: TrashItem[]; more: boolean; enabled: boolean }
