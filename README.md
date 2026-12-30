# Orbita Správa

Program pre Windows na správu poštového servera Zimbra 8 cez jeho administrátorské SOAP rozhranie.

Zobrazí prehľad, kontá, stav servera a poštovú frontu. Po zapnutí úprav vie založiť a upraviť konto: meno, triedu, kvótu, stav, heslo, hlavnú a ďalšie adresy.

## Bezpečnosť
- Heslo ani prihlásenie sa neukladajú.
- Certifikát sa kontroluje pred odoslaním prvého bajtu. Vlastný (self-signed) certifikát treba raz potvrdiť podľa odtlačku; ak sa neskôr zmení, spojenie sa zastaví.
- Po prihlásení je program len na čítanie. Úpravy sa zapínajú zvlášť a po 30 minútach sa samy vypnú.
- Povolené volania aj vlastnosti konta sú v pevnom zozname. Mazanie v programe nie je.
- Každá zmena ukáže stav teraz a po zmene, čaká na potvrdenie, zapíše sa do denníka v počítači a overí sa na serveri. Heslá sa nezapisujú.
- Vlastné konto správcu a systémové kontá sú chránené.
- Diagnostika obsahuje len názvy volaní, časy, kódy chýb a názvy polí.
- Port správy 7071 nevystavujte do internetu.

## Vývoj
Potrebný je Node.js 22.

    npm ci
    npm start          # spustí program
    npm run mock       # falošný server s vymyslenými údajmi na 127.0.0.1:7071
    npm test           # testy spojenia a údajov
    npm run test:ui    # prejde celý program proti falošnému serveru
    npm run dist       # inštalátor pre Windows

Všetky údaje v kóde, testoch a príkladoch sú vymyslené. Do repozitára nepatria skutočné adresy, mená, odpovede servera ani snímky z neho.
