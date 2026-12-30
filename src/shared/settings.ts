/** Opis nastavení domén, tried služieb a celého servera. Používa ho formulár aj kontrola v hlavnom procese; iné vlastnosti program nemení. */
export type SettingKind = 'text' | 'note' | 'bool' | 'int' | 'mb' | 'gb' | 'days' | 'duration' | 'list' | 'enum' | 'cos' | 'rbl';
export interface Setting { attr: string; label: string; kind: SettingKind; help?: string; options?: [string, string][]; min?: number; max?: number; zero?: string; risk?: string }
export interface Group { title: string; items: Setting[] }
export type SettingsOf = 'domain' | 'cos' | 'config';

const bool = (attr: string, label: string, help?: string): Setting => ({ attr, label, kind: 'bool', ...(help ? { help } : {}) });

const DOMAIN: Group[] = [
  { title: 'Základné', items: [
    { attr: 'zimbraDomainStatus', label: 'Stav domény', kind: 'enum', options: [['active', 'Aktívna'], ['maintenance', 'Údržba'], ['locked', 'Zablokovaná'], ['closed', 'Zatvorená'], ['suspended', 'Pozastavená']], risk: 'Stav domény platí pre všetky jej kontá. Pri inom stave ako aktívna sa používatelia neprihlásia; pri zatvorenej sa pošta vracia.' },
    { attr: 'zimbraDomainDefaultCOSId', label: 'Predvolená trieda služieb', kind: 'cos', risk: 'Zmena platí hneď pre všetky kontá v doméne, ktoré nemajú vlastnú triedu.' },
    { attr: 'zimbraDomainMaxAccounts', label: 'Najviac kont', kind: 'int', help: 'prázdne = bez obmedzenia' },
    { attr: 'zimbraNotes', label: 'Poznámka správcu', kind: 'note' },
  ] },
  { title: 'Adresa webmailu', items: [
    { attr: 'zimbraPublicServiceHostname', label: 'Verejná adresa', kind: 'text', help: 'napríklad mail.firma.sk; používa sa v odkazoch na zdieľanie' },
    { attr: 'zimbraPublicServiceProtocol', label: 'Protokol', kind: 'enum', options: [['', 'Podľa servera'], ['https', 'https'], ['http', 'http (nešifrované)']] },
    { attr: 'zimbraVirtualHostname', label: 'Ďalšie adresy pre prihlásenie', kind: 'list', help: 'pri otvorení cez ne stačí prihlasovacie meno bez domény' },
  ] },
  { title: 'Miesto', items: [
    { attr: 'zimbraMailDomainQuota', label: 'Najväčšia schránka v GB', kind: 'gb', zero: 'bez obmedzenia', help: 'platí menšia z hodnôt: táto alebo kvóta konta', risk: 'Schránky väčšie ako tento limit prestanú prijímať poštu.' },
    { attr: 'zimbraDomainAggregateQuota', label: 'Miesto pre celú doménu v GB', kind: 'gb', zero: 'bez obmedzenia' },
    { attr: 'zimbraDomainAggregateQuotaPolicy', label: 'Po zaplnení domény', kind: 'enum', options: [['ALLOWSENDRECEIVE', 'Nič neblokovať'], ['BLOCKSEND', 'Zablokovať odosielanie'], ['BLOCKSENDRECEIVE', 'Zablokovať odosielanie aj príjem']] },
  ] },
  { title: 'Adresár firmy', items: [{ attr: 'zimbraGalMaxResults', label: 'Najviac výsledkov hľadania', kind: 'int', min: 1, max: 10000 }] },
];

const COS: Group[] = [
  { title: 'Miesto', items: [
    { attr: 'zimbraMailQuota', label: 'Kvóta schránky v GB', kind: 'gb', zero: 'bez obmedzenia', risk: 'Schránky väčšie ako nová kvóta prestanú prijímať poštu.' },
    { attr: 'zimbraQuotaWarnPercent', label: 'Upozorniť pri zaplnení na %', kind: 'int', min: 0, max: 100 },
    { attr: 'zimbraContactMaxNumEntries', label: 'Najviac kontaktov', kind: 'int', zero: 'bez obmedzenia' },
  ] },
  { title: 'Mazanie starej pošty', items: [
    { attr: 'zimbraMailTrashLifetime', label: 'Kôš: mazať po dňoch', kind: 'days', zero: 'nemazať', risk: 'Server začne sám mazať staršie správy v koši. Vrátenie nastavenia ich neobnoví.' },
    { attr: 'zimbraMailSpamLifetime', label: 'Nevyžiadaná pošta: mazať po dňoch', kind: 'days', zero: 'nemazať', risk: 'Server začne sám mazať staršiu nevyžiadanú poštu. Vrátenie nastavenia ju neobnoví.' },
    { attr: 'zimbraMailMessageLifetime', label: 'Všetky správy: mazať po dňoch', kind: 'days', min: 31, zero: 'nemazať', risk: 'POZOR: server bude natrvalo mazať VŠETKY správy staršie ako tento počet dní, v každom priečinku a u každého konta s touto triedou. Vrátenie nastavenia zmazané správy neobnoví.' },
    bool('zimbraDumpsterEnabled', 'Uchovávať zmazané správy na obnovu'),
    { attr: 'zimbraMailDumpsterLifetime', label: 'Zmazané správy držať dní', kind: 'days', zero: 'navždy' },
  ] },
  { title: 'Heslá', items: [
    { attr: 'zimbraPasswordMinLength', label: 'Najmenej znakov', kind: 'int', min: 0, max: 64 },
    { attr: 'zimbraPasswordMinUpperCaseChars', label: 'Z toho veľkých písmen', kind: 'int', min: 0, max: 20 },
    { attr: 'zimbraPasswordMinLowerCaseChars', label: 'Z toho malých písmen', kind: 'int', min: 0, max: 20 },
    { attr: 'zimbraPasswordMinNumericChars', label: 'Z toho číslic', kind: 'int', min: 0, max: 20 },
    { attr: 'zimbraPasswordMinPunctuationChars', label: 'Z toho iných znakov', kind: 'int', min: 0, max: 20 },
    { attr: 'zimbraPasswordMaxAge', label: 'Zmeniť po dňoch', kind: 'int', min: 0, max: 3650, zero: 'nikdy', risk: 'Kto má heslo staršie, bude ho musieť zmeniť pri najbližšom prihlásení. Telefóny a poštové programy dovtedy nemusia fungovať.' },
    { attr: 'zimbraPasswordEnforceHistory', label: 'Neopakovať posledných hesiel', kind: 'int', min: 0, max: 50 },
    bool('zimbraPasswordLocked', 'Zakázať používateľom meniť heslo'),
  ] },
  { title: 'Ochrana pred hádaním hesla', items: [
    bool('zimbraPasswordLockoutEnabled', 'Uzamknúť konto po zlých heslách'),
    { attr: 'zimbraPasswordLockoutMaxFailures', label: 'Počet zlých pokusov', kind: 'int', min: 1, max: 1000 },
    { attr: 'zimbraPasswordLockoutFailureLifetime', label: 'Pokusy sa počítajú za', kind: 'duration' },
    { attr: 'zimbraPasswordLockoutDuration', label: 'Uzamknúť na', kind: 'duration', zero: 'kým konto neodomkne správca' },
  ] },
  { title: 'Prihlásenie do webmailu', items: [
    { attr: 'zimbraAuthTokenLifetime', label: 'Prihlásenie platí', kind: 'duration' },
    { attr: 'zimbraMailIdleSessionTimeout', label: 'Odhlásiť pri nečinnosti po', kind: 'duration', zero: 'neodhlasovať' },
  ] },
  { title: 'Poštové programy', items: [bool('zimbraImapEnabled', 'IMAP'), bool('zimbraPop3Enabled', 'POP3')] },
  { title: 'Funkcie', items: [
    bool('zimbraFeatureCalendarEnabled', 'Kalendár'), bool('zimbraFeatureContactsEnabled', 'Kontakty'), bool('zimbraFeatureTasksEnabled', 'Úlohy'), bool('zimbraFeatureBriefcasesEnabled', 'Aktovka'), bool('zimbraFeatureOptionsEnabled', 'Nastavenia'), bool('zimbraFeatureGalEnabled', 'Adresár firmy'),
    bool('zimbraFeatureSharingEnabled', 'Zdieľanie priečinkov'), bool('zimbraFeatureFiltersEnabled', 'Filtre'), bool('zimbraFeatureMailForwardingEnabled', 'Vlastné presmerovanie'), bool('zimbraFeatureOutOfOfficeReplyEnabled', 'Automatická odpoveď'), bool('zimbraFeatureSignaturesEnabled', 'Podpisy'), bool('zimbraFeatureIdentitiesEnabled', 'Viac odosielateľov'),
    bool('zimbraFeatureReadReceiptsEnabled', 'Potvrdenia o prečítaní'), bool('zimbraFeatureChangePasswordEnabled', 'Zmena hesla'), bool('zimbraFeatureImportFolderEnabled', 'Import'), bool('zimbraFeatureExportFolderEnabled', 'Export'),
  ] },
  { title: 'Poznámka', items: [{ attr: 'zimbraNotes', label: 'Poznámka správcu', kind: 'note' }] },
];

const CONFIG: Group[] = [
  { title: 'Veľkosť správ', items: [
    { attr: 'zimbraMtaMaxMessageSize', label: 'Najväčšia správa v MB', kind: 'mb', zero: 'bez obmedzenia', help: 'príloha v správe narastie asi o tretinu' },
    { attr: 'zimbraFileUploadMaxSize', label: 'Najväčší súbor nahratý vo webmaile v MB', kind: 'mb' },
  ] },
  { title: 'Prílohy', items: [
    { attr: 'zimbraMtaBlockedExtension', label: 'Zakázané prípony', kind: 'list', help: 'bez bodky, napríklad exe', risk: 'Správy s týmito prílohami server nedoručí.' },
    bool('zimbraMtaBlockedExtensionWarnRecipient', 'Oznámiť zablokovanie príjemcovi'), bool('zimbraMtaBlockedExtensionWarnAdmin', 'Oznámiť zablokovanie správcovi'),
    bool('zimbraVirusBlockEncryptedArchive', 'Blokovať archívy chránené heslom', 'antivírus do nich nevidí'), bool('zimbraVirusWarnRecipient', 'Oznámiť vírus príjemcovi'),
  ] },
  { title: 'Antispam', items: [
    { attr: 'zimbraSpamTagPercent', label: 'Označiť ako spam od %', kind: 'int', min: 0, max: 100, help: 'menšie číslo je prísnejšie; správa skončí v priečinku Nevyžiadaná pošta' },
    { attr: 'zimbraSpamKillPercent', label: 'Zahodiť od %', kind: 'int', min: 0, max: 100, risk: 'Zahodená správa sa nedoručí a príjemca sa o nej nedozvie. Pri nízkej hodnote sa stratia aj bežné správy.' },
    { attr: 'zimbraSpamSubjectTag', label: 'Text pridaný do predmetu', kind: 'text', max: 32 },
    { attr: 'zimbraMtaRestriction', label: 'Zoznamy zlých odosielateľov (RBL)', kind: 'rbl', help: 'adresa zoznamu na každý riadok, napríklad zen.spamhaus.org', risk: 'Poštu od serverov na týchto zoznamoch server odmietne. Chybný alebo zrušený zoznam môže odmietať všetko.' },
  ] },
  { title: 'Distribučné zoznamy', items: [bool('zimbraMilterServerEnabled', 'Vynucovať, kto smie písať do zoznamu', 'služba milter')] },
];
export const SETTINGS: Record<SettingsOf, Group[]> = { domain: DOMAIN, cos: COS, config: CONFIG };
export const settingsOf = (of: SettingsOf): Setting[] => SETTINGS[of].flatMap((g) => g.items);
export const isMulti = (k: SettingKind) => k === 'list' || k === 'rbl';

const UNIT: Record<string, number> = { d: 86_400, h: 3600, m: 60, s: 1, '': 1 };
/** Zimbra pozná trvanie ako 30d, 12h, 5m, 90s alebo počet sekúnd. */
export function seconds(v: string): number | null { const x = /^(\d+)(ms|[dhms]?)$/.exec(v.trim()); return x ? (x[2] === 'ms' ? Number(x[1]) / 1000 : Number(x[1]) * UNIT[x[2]!]!) : null; }
export function durationText(v: string): string {
  const s = seconds(v);
  if (s === null) return v;
  for (const [n, one, few, many] of [[86_400, 'deň', 'dni', 'dní'], [3600, 'hodinu', 'hodiny', 'hodín'], [60, 'minútu', 'minúty', 'minút']] as const) if (s >= n && s % n === 0) { const k = s / n; return `${k} ${k === 1 ? one : k < 5 ? few : many}`; }
  return `${s} s`;
}
