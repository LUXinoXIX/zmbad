import { tr } from './i18n';
/** Opis nastavení domén, tried služieb a celého servera. Používa ho formulár aj kontrola v hlavnom procese; iné vlastnosti program nemení. */
export type SettingKind = 'text' | 'note' | 'bool' | 'int' | 'mb' | 'gb' | 'days' | 'duration' | 'list' | 'enum' | 'cos' | 'rbl';
export interface Setting { attr: string; label: string; kind: SettingKind; help?: string; options?: [string, string][]; min?: number; max?: number; zero?: string; risk?: string }
export interface Group { title: string; items: Setting[] }
export type SettingsOf = 'domain' | 'cos' | 'config';

const bool = (attr: string, label: string, help?: string): Setting => ({ attr, label, kind: 'bool', ...(help ? { help } : {}) });

const DOMAIN: Group[] = [
  { title: tr('Základné'), items: [
    { attr: 'zimbraDomainStatus', label: tr('Stav domény'), kind: 'enum', options: [['active', tr('Aktívna')], ['maintenance', tr('Údržba')], ['locked', tr('Zablokovaná')], ['closed', tr('Zatvorená')], ['suspended', tr('Pozastavená')]], risk: tr('Stav domény platí pre všetky jej kontá. Pri inom stave ako aktívna sa používatelia neprihlásia; pri zatvorenej sa pošta vracia.') },
    { attr: 'zimbraDomainDefaultCOSId', label: tr('Predvolená trieda služieb'), kind: 'cos', risk: tr('Zmena platí hneď pre všetky kontá v doméne, ktoré nemajú vlastnú triedu.') },
    { attr: 'zimbraDomainMaxAccounts', label: tr('Najviac kont'), kind: 'int', help: tr('prázdne = bez obmedzenia') },
    { attr: 'zimbraNotes', label: tr('Poznámka správcu'), kind: 'note' },
  ] },
  { title: tr('Adresa webmailu'), items: [
    { attr: 'zimbraPublicServiceHostname', label: tr('Verejná adresa'), kind: 'text', help: tr('napríklad mail.firma.sk; používa sa v odkazoch na zdieľanie') },
    { attr: 'zimbraPublicServiceProtocol', label: tr('Protokol'), kind: 'enum', options: [['', tr('Podľa servera')], ['https', 'https'], ['http', tr('http (nešifrované)')]] },
    { attr: 'zimbraVirtualHostname', label: tr('Ďalšie adresy pre prihlásenie'), kind: 'list', help: tr('pri otvorení cez ne stačí prihlasovacie meno bez domény') },
  ] },
  { title: tr('Miesto'), items: [
    { attr: 'zimbraMailDomainQuota', label: tr('Najväčšia schránka v GB'), kind: 'gb', zero: tr('bez obmedzenia'), help: tr('platí menšia z hodnôt: táto alebo kvóta konta'), risk: tr('Schránky väčšie ako tento limit prestanú prijímať poštu.') },
    { attr: 'zimbraDomainAggregateQuota', label: tr('Miesto pre celú doménu v GB'), kind: 'gb', zero: tr('bez obmedzenia') },
    { attr: 'zimbraDomainAggregateQuotaPolicy', label: tr('Po zaplnení domény'), kind: 'enum', options: [['ALLOWSENDRECEIVE', tr('Nič neblokovať')], ['BLOCKSEND', tr('Zablokovať odosielanie')], ['BLOCKSENDRECEIVE', tr('Zablokovať odosielanie aj príjem')]] },
  ] },
  { title: tr('Adresár firmy'), items: [{ attr: 'zimbraGalMaxResults', label: tr('Najviac výsledkov hľadania'), kind: 'int', min: 1, max: 10000 }] },
];

const COS: Group[] = [
  { title: tr('Miesto'), items: [
    { attr: 'zimbraMailQuota', label: tr('Kvóta schránky v GB'), kind: 'gb', zero: tr('bez obmedzenia'), risk: tr('Schránky väčšie ako nová kvóta prestanú prijímať poštu.') },
    { attr: 'zimbraQuotaWarnPercent', label: tr('Upozorniť pri zaplnení na %'), kind: 'int', min: 0, max: 100 },
    { attr: 'zimbraContactMaxNumEntries', label: tr('Najviac kontaktov'), kind: 'int', zero: tr('bez obmedzenia') },
  ] },
  { title: tr('Mazanie starej pošty'), items: [
    { attr: 'zimbraMailTrashLifetime', label: tr('Kôš: mazať po dňoch'), kind: 'days', zero: tr('nemazať'), risk: tr('Server začne sám mazať staršie správy v koši. Vrátenie nastavenia ich neobnoví.') },
    { attr: 'zimbraMailSpamLifetime', label: tr('Nevyžiadaná pošta: mazať po dňoch'), kind: 'days', zero: tr('nemazať'), risk: tr('Server začne sám mazať staršiu nevyžiadanú poštu. Vrátenie nastavenia ju neobnoví.') },
    { attr: 'zimbraMailMessageLifetime', label: tr('Všetky správy: mazať po dňoch'), kind: 'days', min: 31, zero: tr('nemazať'), risk: tr('POZOR: server bude natrvalo mazať VŠETKY správy staršie ako tento počet dní, v každom priečinku a u každého konta s touto triedou. Vrátenie nastavenia zmazané správy neobnoví.') },
    bool('zimbraDumpsterEnabled', tr('Uchovávať zmazané správy na obnovu')),
    { attr: 'zimbraMailDumpsterLifetime', label: tr('Zmazané správy držať dní'), kind: 'days', zero: tr('navždy') },
  ] },
  { title: tr('Heslá'), items: [
    { attr: 'zimbraPasswordMinLength', label: tr('Najmenej znakov'), kind: 'int', min: 0, max: 64 },
    { attr: 'zimbraPasswordMinUpperCaseChars', label: tr('Z toho veľkých písmen'), kind: 'int', min: 0, max: 20 },
    { attr: 'zimbraPasswordMinLowerCaseChars', label: tr('Z toho malých písmen'), kind: 'int', min: 0, max: 20 },
    { attr: 'zimbraPasswordMinNumericChars', label: tr('Z toho číslic'), kind: 'int', min: 0, max: 20 },
    { attr: 'zimbraPasswordMinPunctuationChars', label: tr('Z toho iných znakov'), kind: 'int', min: 0, max: 20 },
    { attr: 'zimbraPasswordMaxAge', label: tr('Zmeniť po dňoch'), kind: 'int', min: 0, max: 3650, zero: tr('nikdy'), risk: tr('Kto má heslo staršie, bude ho musieť zmeniť pri najbližšom prihlásení. Telefóny a poštové programy dovtedy nemusia fungovať.') },
    { attr: 'zimbraPasswordEnforceHistory', label: tr('Neopakovať posledných hesiel'), kind: 'int', min: 0, max: 50 },
    bool('zimbraPasswordLocked', tr('Zakázať používateľom meniť heslo')),
  ] },
  { title: tr('Ochrana pred hádaním hesla'), items: [
    bool('zimbraPasswordLockoutEnabled', tr('Uzamknúť konto po zlých heslách')),
    { attr: 'zimbraPasswordLockoutMaxFailures', label: tr('Počet zlých pokusov'), kind: 'int', min: 1, max: 1000 },
    { attr: 'zimbraPasswordLockoutFailureLifetime', label: tr('Pokusy sa počítajú za'), kind: 'duration' },
    { attr: 'zimbraPasswordLockoutDuration', label: tr('Uzamknúť na'), kind: 'duration', zero: tr('kým konto neodomkne správca') },
  ] },
  { title: tr('Prihlásenie do webmailu'), items: [
    { attr: 'zimbraAuthTokenLifetime', label: tr('Prihlásenie platí'), kind: 'duration' },
    { attr: 'zimbraMailIdleSessionTimeout', label: tr('Odhlásiť pri nečinnosti po'), kind: 'duration', zero: tr('neodhlasovať') },
  ] },
  { title: tr('Poštové programy'), items: [bool('zimbraImapEnabled', 'IMAP'), bool('zimbraPop3Enabled', 'POP3')] },
  { title: tr('Funkcie'), items: [
    bool('zimbraFeatureCalendarEnabled', tr('Kalendár')), bool('zimbraFeatureContactsEnabled', tr('Kontakty')), bool('zimbraFeatureTasksEnabled', tr('Úlohy')), bool('zimbraFeatureBriefcasesEnabled', tr('Aktovka')), bool('zimbraFeatureOptionsEnabled', tr('Nastavenia')), bool('zimbraFeatureGalEnabled', tr('Adresár firmy')),
    bool('zimbraFeatureSharingEnabled', tr('Zdieľanie priečinkov')), bool('zimbraFeatureFiltersEnabled', tr('Filtre')), bool('zimbraFeatureMailForwardingEnabled', tr('Vlastné presmerovanie')), bool('zimbraFeatureOutOfOfficeReplyEnabled', tr('Automatická odpoveď')), bool('zimbraFeatureSignaturesEnabled', tr('Podpisy')), bool('zimbraFeatureIdentitiesEnabled', tr('Viac odosielateľov')),
    bool('zimbraFeatureReadReceiptsEnabled', tr('Potvrdenia o prečítaní')), bool('zimbraFeatureChangePasswordEnabled', tr('Zmena hesla')), bool('zimbraFeatureImportFolderEnabled', tr('Import')), bool('zimbraFeatureExportFolderEnabled', tr('Export')),
  ] },
  { title: tr('Poznámka'), items: [{ attr: 'zimbraNotes', label: tr('Poznámka správcu'), kind: 'note' }] },
];

const CONFIG: Group[] = [
  { title: tr('Veľkosť správ'), items: [
    { attr: 'zimbraMtaMaxMessageSize', label: tr('Najväčšia správa v MB'), kind: 'mb', zero: tr('bez obmedzenia'), help: tr('príloha v správe narastie asi o tretinu') },
    { attr: 'zimbraFileUploadMaxSize', label: tr('Najväčší súbor nahratý vo webmaile v MB'), kind: 'mb' },
  ] },
  { title: tr('Prílohy'), items: [
    { attr: 'zimbraMtaBlockedExtension', label: tr('Zakázané prípony'), kind: 'list', help: tr('bez bodky, napríklad exe'), risk: tr('Správy s týmito prílohami server nedoručí.') },
    bool('zimbraMtaBlockedExtensionWarnRecipient', tr('Oznámiť zablokovanie príjemcovi')), bool('zimbraMtaBlockedExtensionWarnAdmin', tr('Oznámiť zablokovanie správcovi')),
    bool('zimbraVirusBlockEncryptedArchive', tr('Blokovať archívy chránené heslom'), tr('antivírus do nich nevidí')), bool('zimbraVirusWarnRecipient', tr('Oznámiť vírus príjemcovi')),
  ] },
  { title: tr('Antispam'), items: [
    { attr: 'zimbraSpamTagPercent', label: tr('Označiť ako spam od %'), kind: 'int', min: 0, max: 100, help: tr('menšie číslo je prísnejšie; správa skončí v priečinku Nevyžiadaná pošta') },
    { attr: 'zimbraSpamKillPercent', label: tr('Zahodiť od %'), kind: 'int', min: 0, max: 100, risk: tr('Zahodená správa sa nedoručí a príjemca sa o nej nedozvie. Pri nízkej hodnote sa stratia aj bežné správy.') },
    { attr: 'zimbraSpamSubjectTag', label: tr('Text pridaný do predmetu'), kind: 'text', max: 32 },
    { attr: 'zimbraMtaRestriction', label: tr('Zoznamy zlých odosielateľov (RBL)'), kind: 'rbl', help: tr('adresa zoznamu na každý riadok, napríklad zen.spamhaus.org'), risk: tr('Poštu od serverov na týchto zoznamoch server odmietne. Chybný alebo zrušený zoznam môže odmietať všetko.') },
  ] },
  { title: tr('Distribučné zoznamy'), items: [bool('zimbraMilterServerEnabled', tr('Vynucovať, kto smie písať do zoznamu'), tr('služba milter'))] },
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
  for (const [n, one, few, many] of [[86_400, tr('deň'), tr('dni'), tr('dní')], [3600, tr('hodinu'), tr('hodiny'), tr('hodín')], [60, tr('minútu'), tr('minúty'), tr('minút')]] as const) if (s >= n && s % n === 0) { const k = s / n; return `${k} ${k === 1 ? one : k < 5 ? few : many}`; }
  return `${s} s`;
}
