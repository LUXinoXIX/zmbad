# Orbita – Administration tool for Zimbra servers

Program pre Windows na správu poštového servera Zimbra 8 cez jeho administrátorské SOAP rozhranie.

Autor: VIAIMAGIA.COM & Claude AI (Anthropic).

Orbita – Administration tool for Zimbra servers is an independent open-source project and is not affiliated with, endorsed, or sponsored by Synacor, Inc. Zimbra is a registered trademark of Synacor, Inc.

Zobrazí prehľad s upozorneniami (služby, disky, certifikáty, plné schránky, fronta), kontá, stav servera a poštovú frontu. Po zapnutí úprav vie založiť a upraviť konto: meno, triedu, kvótu, stav, heslo, adresy, presmerovanie, automatickú odpoveď, IMAP a POP3. Vie otvoriť schránku používateľa a zmazať zatvorené konto. Ukáže všetky presmerovania na serveri vrátane filtrov, spravuje zdieľanie kalendárov a priečinkov a poštovú frontu. Spravuje distribučné zoznamy a ich členov, zasadačky a zariadenia. Kvótu, triedu alebo stav vie zmeniť viacerým kontám naraz a nové kontá založiť zo súboru CSV. Konto vie odhlásiť zo všetkých zariadení, opraviť mu schránku, obnoviť zmazané správy a nastaviť kalendár, osobné údaje a funkcie. Záznam o prenose pošty prečíta zo servera alebo zo súboru, dá sa v ňom hľadať a uložiť ho do CSV. V nastaveniach servera spravuje domény, triedy služieb, limity, antispam a zimlety a ukáže certifikáty a vyťaženie servera. Denník zmien sa dá uložiť do CSV.

Rozhranie aj príručka sú v slovenčine a angličtine, jazyk sa prepína na prihlasovacej obrazovke alebo vľavo dole.

**English:** A Windows desktop program for administering a Zimbra 8 mail server through its admin SOAP interface: accounts, forwarding, distribution lists, rooms, bulk changes, the mail queue, the mail log and server settings. The interface and the built-in guide are available in English and Slovak; switch the language on the sign-in screen.

Inštalátor je na stránke [Releases](https://github.com/LUXinoXIX/zmbad/releases/latest). Nie je podpísaný, preto Windows pri prvom spustení zobrazí upozornenie.

## Bezpečnosť
- Heslo ani prihlásenie sa neukladajú.
- Certifikát sa kontroluje pred odoslaním prvého bajtu. Vlastný (self-signed) certifikát treba raz potvrdiť podľa odtlačku; ak sa neskôr zmení, spojenie sa zastaví.
- Po prihlásení je program len na čítanie. Úpravy sa zapínajú zvlášť a po 30 minútach sa samy vypnú.
- Povolené volania aj vlastnosti konta sú v pevnom zozname.
- Každá zmena ukáže stav teraz a po zmene, čaká na potvrdenie, zapíše sa do denníka v počítači a overí sa na serveri. Heslá sa nezapisujú.
- Zmazať sa dá len zatvorené konto, po jednom, s dôvodom a prepísaním adresy. Program ponúkne zálohu schránky.
- Hromadná zmena najprv ukáže, čo sa stane s každým kontom. Každé konto má vlastný záznam v denníku a pri neistom výsledku sa dávka zastaví. Kontá sa hromadne nemažú.
- Heslá vymyslené pri importe sú len v pamäti, kým ich správca neuloží.
- Jediné práva, ktoré program prideľuje, sú písať do distribučného zoznamu a spravovať ho.
- Poštový záznam sa zo servera číta cez SSH samostatným používateľom, ktorému server dovolí spustiť len čítanie tohto súboru. Kľúč servera sa overuje pred prihlásením. Kľúč programu je zašifrovaný systémom Windows a heslo sa nepoužíva.
- Každé načítanie a export záznamu sa zapíše do denníka.
- Otvorenie schránky a skryté presmerovanie vyžadujú dôvod, ktorý sa zapíše do denníka.
- Program sa spája so serverom Zimbry (správa, webmail a po nastavení SSH). Raz za deň navyše zistí na GitHube číslo poslednej verzie; neposiela pri tom nič o Zimbre a v Diagnostike sa to dá vypnúť.
- Novú verziu program stiahne a nainštaluje len po súhlase správcu, iba z vydania v tomto repozitári a iba keď sedí veľkosť aj odtlačok SHA-256, ktoré uvádza GitHub. Inštalátor nie je podpísaný, preto dôvera stojí na zabezpečení tohto účtu na GitHube.
- Nastavenia servera sú v pevnom zozname (`src/shared/settings.ts`). Pri každom je vysvetlený dosah a globálna zmena vyžaduje dôvod.
- Vlastné konto správcu, jeho doména a systémové kontá sú chránené.
- Diagnostika obsahuje len názvy volaní, časy, kódy chýb a názvy polí, pri zázname pošty len počty riadkov.
- Port správy 7071 nevystavujte do internetu.

## Vydanie verzie
Zvýšte verziu v `package.json`, pridajte text vydania `notes/vX.Y.Z.md` a zlúčte do `main`. Potom na GitHube otvorte Actions → Vydanie verzie → Run workflow a vyberte vetvu `main`. Program sa otestuje, zostaví a vydá.

## Vývoj
Potrebný je Node.js 22.

    npm ci
    npm start          # spustí program
    npm run mock       # falošný server s vymyslenými údajmi na 127.0.0.1:7071
    npm test           # testy spojenia a údajov
    npm run test:ui    # prejde celý program proti falošnému serveru, po slovensky aj po anglicky
    npm run dist       # inštalátor pre Windows

Texty sú v kóde po slovensky cez `tr(…)`, anglický slovník je `src/shared/en.ts`; test zlyhá, keď v ňom niečo chýba. Príručka v programe (Pomocník) je v `src/renderer/help/prirucka.md` a `prirucka.en.md`, obe treba meniť spolu. Snímky do nej sa po zmene obrazoviek urobia nanovo príkazom `npm run help:shots`.

Všetky údaje v kóde, testoch a príkladoch sú vymyslené. Do repozitára nepatria skutočné adresy, mená, odpovede servera ani snímky z neho.

## Licencia
[MIT](LICENSE), © 2026 VIAIMAGIA.COM. Licencie pribalených knižníc sú po inštalácii v súbore `THIRD-PARTY-LICENSES.txt` v priečinku programu.
