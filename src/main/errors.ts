export class AppFault extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

const SOAP_TEXT: Record<string, string> = {
  'account.AUTH_FAILED': 'Nesprávne meno alebo heslo.',
  'account.CHANGE_PASSWORD': 'Heslo vypršalo. Zmeňte ho v pôvodnej správe Zimbry a prihláste sa znova.',
  'account.MAINTENANCE_MODE': 'Konto alebo server je v režime údržby.',
  'account.ACCOUNT_INACTIVE': 'Správcovské konto nie je aktívne.',
  'account.TOO_MANY_SEARCH_RESULTS': 'Server má viac kont, než dovolí vypísať naraz.',
  'account.NO_SUCH_ACCOUNT': 'Konto na serveri už neexistuje.',
  'account.ACCOUNT_EXISTS': 'Táto adresa už na serveri existuje.',
  'account.ALIAS_EXISTS': 'Táto adresa už na serveri existuje.',
  'account.DISTRIBUTION_LIST_EXISTS': 'Túto adresu už používa distribučný zoznam.',
  'account.INVALID_PASSWORD': 'Heslo nespĺňa pravidlá servera. Skúste dlhšie alebo zložitejšie.',
  'account.PASSWORD_RECENTLY_USED': 'Toto heslo sa už nedávno použilo.',
  'account.PASSWORD_LOCKED': 'Zmena hesla je pre toto konto na serveri zakázaná.',
  'account.INVALID_ATTR_VALUE': 'Server niektorú hodnotu neprijal.',
  'account.INVALID_ATTR_NAME': 'Server niektorú vlastnosť nepozná.',
  'account.NO_SUCH_COS': 'Trieda služieb na serveri už neexistuje.',
  'account.NO_SUCH_DOMAIN': 'Doména na serveri neexistuje.',
  'account.NO_SUCH_ALIAS': 'Táto ďalšia adresa na serveri už neexistuje.',
  'account.TOO_MANY_ACCOUNTS': 'Doména už má najvyšší povolený počet kont.',
  'account.NO_SUCH_DISTRIBUTION_LIST': 'Zoznam na serveri už neexistuje.',
  'account.DOMAIN_EXISTS': 'Táto doména už na serveri existuje.',
  'account.DOMAIN_NOT_EMPTY': 'Doména nie je prázdna. Najprv zmažte alebo presuňte jej kontá, zoznamy a zdroje.',
  'account.COS_EXISTS': 'Trieda s týmto názvom už existuje.',
  'account.NO_SUCH_ZIMLET': 'Zimlet na serveri už neexistuje.',
  'account.NO_SUCH_MEMBER': 'Niektorá z adries už v zozname nie je.',
  'account.NO_SUCH_CALENDAR_RESOURCE': 'Miestnosť alebo zdroj na serveri už neexistuje.',
  'account.NO_SUCH_GRANT': 'Toto oprávnenie už na serveri neexistuje.',
  'service.INVALID_REQUEST': 'Server požiadavku neprijal ako platnú.',
  'mail.NO_SUCH_FOLDER': 'Priečinok v schránke už neexistuje.',
  'mail.CANNOT_GRANT': 'Tento priečinok sa zdieľať nedá.',
  'service.PERM_DENIED': 'Toto konto nemá na túto časť práva správcu.',
  'service.AUTH_EXPIRED': 'Prihlásenie vypršalo. Prihláste sa znova.',
  'service.AUTH_REQUIRED': 'Prihlásenie vypršalo. Prihláste sa znova.',
  'service.UNKNOWN_DOCUMENT': 'Server túto funkciu nepozná.',
};

/** Text chyby bez údajov zo servera – ten môže obsahovať adresy, preto sa ďalej neposiela. */
export function soapFault(code: string): AppFault {
  const text = SOAP_TEXT[code] ?? `Server odmietol požiadavku (${code || 'neznáma chyba'}).`;
  return new AppFault(code || 'SOAP_FAULT', text);
}

export function networkFault(e: unknown): AppFault {
  if (e instanceof AppFault) return e;
  const code = String((e as NodeJS.ErrnoException)?.code ?? 'NETWORK');
  const text: Record<string, string> = {
    ENOTFOUND: 'Server s touto adresou sa nenašiel. Skontrolujte adresu a či ste vo vnútornej sieti.',
    EAI_AGAIN: 'Adresu servera sa nepodarilo zistiť. Skontrolujte pripojenie k sieti.',
    ECONNREFUSED: 'Server spojenie odmietol. Skontrolujte port správy (zvyčajne 7071).',
    ETIMEDOUT: 'Server neodpovedá. Skontrolujte, či ste vo vnútornej sieti.',
    EHOSTUNREACH: 'Server je nedostupný. Skontrolujte, či ste vo vnútornej sieti.',
    ECONNRESET: 'Server prerušil spojenie. Skúste to znova.',
  };
  return new AppFault(code, text[code] ?? `Spojenie so serverom zlyhalo (${code}).`);
}
