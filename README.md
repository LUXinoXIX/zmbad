# Orbita Správa

Program pre Windows na správu poštového servera Zimbra 8 cez jeho administrátorské SOAP rozhranie.

**Verzia 0.1 je len na čítanie.** Zobrazí prehľad, kontá, stav servera a poštovú frontu. Nič na serveri nemení: program má pevný zoznam povolených volaní a ostatné zastaví ešte pred odoslaním.

## Bezpečnosť
- Heslo ani prihlásenie sa neukladajú.
- Certifikát sa kontroluje pred odoslaním prvého bajtu. Vlastný (self-signed) certifikát treba raz potvrdiť podľa odtlačku; ak sa neskôr zmení, spojenie sa zastaví.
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
