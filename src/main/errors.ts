import { tr } from '../shared/i18n';
export class AppFault extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

const SOAP_TEXT: Record<string, string> = {
  'account.AUTH_FAILED': tr('Nesprávne meno alebo heslo.'),
  'account.CHANGE_PASSWORD': tr('Heslo vypršalo. Zmeňte ho v pôvodnej správe Zimbry a prihláste sa znova.'),
  'account.MAINTENANCE_MODE': tr('Konto alebo server je v režime údržby.'),
  'account.ACCOUNT_INACTIVE': tr('Správcovské konto nie je aktívne.'),
  'account.TOO_MANY_SEARCH_RESULTS': tr('Server má viac kont, než dovolí vypísať naraz.'),
  'account.NO_SUCH_ACCOUNT': tr('Konto na serveri už neexistuje.'),
  'account.ACCOUNT_EXISTS': tr('Táto adresa už na serveri existuje.'),
  'account.ALIAS_EXISTS': tr('Táto adresa už na serveri existuje.'),
  'account.DISTRIBUTION_LIST_EXISTS': tr('Túto adresu už používa distribučný zoznam.'),
  'account.INVALID_PASSWORD': tr('Heslo nespĺňa pravidlá servera. Skúste dlhšie alebo zložitejšie.'),
  'account.PASSWORD_RECENTLY_USED': tr('Toto heslo sa už nedávno použilo.'),
  'account.PASSWORD_LOCKED': tr('Zmena hesla je pre toto konto na serveri zakázaná.'),
  'account.INVALID_ATTR_VALUE': tr('Server niektorú hodnotu neprijal.'),
  'account.INVALID_ATTR_NAME': tr('Server niektorú vlastnosť nepozná.'),
  'account.NO_SUCH_COS': tr('Trieda služieb na serveri už neexistuje.'),
  'account.NO_SUCH_DOMAIN': tr('Doména na serveri neexistuje.'),
  'account.NO_SUCH_ALIAS': tr('Táto ďalšia adresa na serveri už neexistuje.'),
  'account.TOO_MANY_ACCOUNTS': tr('Doména už má najvyšší povolený počet kont.'),
  'account.NO_SUCH_DISTRIBUTION_LIST': tr('Zoznam na serveri už neexistuje.'),
  'account.DOMAIN_EXISTS': tr('Táto doména už na serveri existuje.'),
  'account.DOMAIN_NOT_EMPTY': tr('Doména nie je prázdna. Najprv zmažte alebo presuňte jej kontá, zoznamy a zdroje.'),
  'account.COS_EXISTS': tr('Trieda s týmto názvom už existuje.'),
  'account.NO_SUCH_ZIMLET': tr('Zimlet na serveri už neexistuje.'),
  'account.NO_SUCH_MEMBER': tr('Niektorá z adries už v zozname nie je.'),
  'account.NO_SUCH_CALENDAR_RESOURCE': tr('Miestnosť alebo zdroj na serveri už neexistuje.'),
  'account.NO_SUCH_GRANT': tr('Toto oprávnenie už na serveri neexistuje.'),
  'service.INVALID_REQUEST': tr('Server požiadavku neprijal ako platnú.'),
  'mail.NO_SUCH_FOLDER': tr('Priečinok v schránke už neexistuje.'),
  'mail.CANNOT_GRANT': tr('Tento priečinok sa zdieľať nedá.'),
  'service.PERM_DENIED': tr('Toto konto nemá na túto časť práva správcu.'),
  'service.AUTH_EXPIRED': tr('Prihlásenie vypršalo. Prihláste sa znova.'),
  'service.AUTH_REQUIRED': tr('Prihlásenie vypršalo. Prihláste sa znova.'),
  'service.UNKNOWN_DOCUMENT': tr('Server túto funkciu nepozná.'),
};

/** Text chyby bez údajov zo servera – ten môže obsahovať adresy, preto sa ďalej neposiela. */
export function soapFault(code: string): AppFault {
  const text = SOAP_TEXT[code] ?? tr`Server odmietol požiadavku (${code || tr('neznáma chyba')}).`;
  return new AppFault(code || 'SOAP_FAULT', text);
}

export function networkFault(e: unknown): AppFault {
  if (e instanceof AppFault) return e;
  const code = String((e as NodeJS.ErrnoException)?.code ?? 'NETWORK');
  const text: Record<string, string> = {
    ENOTFOUND: tr('Server s touto adresou sa nenašiel. Skontrolujte adresu a či ste vo vnútornej sieti.'),
    EAI_AGAIN: tr('Adresu servera sa nepodarilo zistiť. Skontrolujte pripojenie k sieti.'),
    ECONNREFUSED: tr('Server spojenie odmietol. Skontrolujte port správy (zvyčajne 7071).'),
    ETIMEDOUT: tr('Server neodpovedá. Skontrolujte, či ste vo vnútornej sieti.'),
    EHOSTUNREACH: tr('Server je nedostupný. Skontrolujte, či ste vo vnútornej sieti.'),
    ECONNRESET: tr('Server prerušil spojenie. Skúste to znova.'),
  };
  return new AppFault(code, text[code] ?? tr`Spojenie so serverom zlyhalo (${code}).`);
}
