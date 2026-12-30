## Začíname

Orbita – Administration tool for Zimbra servers je program pre Windows, ktorým správca spravuje poštový server Zimbra 8. Všetky mená, adresy a čísla na obrázkoch sú vymyslené.

### Inštalácia

1. Rozbaľte stiahnutý archív a spustite súbor `OrbitaAdmin-Setup`.
2. Ak Windows upozorní na neznámeho vydavateľa, kliknite na **Ďalšie informácie** a **Spustiť aj tak**. Program nie je podpísaný, preto sa upozornenie zobrazí. Pokračujte len vtedy, ak ste inštalátor stiahli zo stránky projektu.
3. Program sa nainštaluje len pre vaše konto vo Windows.

Počítač musí byť vo vnútornej sieti, z ktorej je dostupný port správy 7071.

### Prihlásenie

Zadajte adresu servera, správcovské konto a heslo. Adresu a meno si program zapamätá, heslo nie.

![Prihlasovacia obrazovka](./help/img/1-prihlasenie.png)

*Prihlasovacia obrazovka*

### Jazyk

Jazyk prepnete na prihlasovacej obrazovke alebo tlačidlom **EN** vľavo dole. Program sa spustí znova a prihlásite sa ešte raz. Záznamy, ktoré už sú v denníku zmien, ostanú v jazyku, v ktorom vznikli.

### Prvé pripojenie a certifikát

Ak má server vlastný certifikát, program pri prvom pripojení ukáže jeho odtlačok a čaká. Dovtedy na server neodošle ani heslo.

1. Na serveri spustite príkaz, ktorý je na obrazovke.
2. Porovnajte oba odtlačky.
3. Ak sú rovnaké, zaškrtnite potvrdenie a kliknite na **Dôverovať a pokračovať**.

![Overenie odtlačku certifikátu](./help/img/2-certifikat.png)

*Overenie certifikátu pri prvom pripojení*

Ak sa certifikát neskôr zmení, program sa zastaví a upozorní vás. Po plánovanej výmene certifikátu nový odtlačok overte rovnako. Ak ste nič nemenili, nepokračujte a zistite príčinu.

### Zapnutie úprav

Po prihlásení je program len na čítanie. Zmeny povolíte odkazom **Zapnúť úpravy** vpravo hore. Po 30 minútach sa samy vypnú, skôr ich vypnete odkazom **Vypnúť**.

### Ako prebieha každá zmena

1. Vyplníte formulár a kliknete na **Skontrolovať zmenu**. Na serveri sa ešte nič nemení.
2. Program ukáže, čo platí teraz a čo bude po zmene, prípadne na čo si dať pozor.
3. Kliknete na **Potvrdiť zmenu**.
4. Program zmenu vykoná, overí na serveri a zapíše do denníka.

Ak medzitým údaje zmenil niekto iný, program neuloží nič a požiada vás otvoriť zmenu znova.

![Kontrola zmeny: teraz a po zmene](./help/img/8-kontrola.png)

*Kontrola pred potvrdením zmeny*

## Prehľad

Prehľad sa otvorí po prihlásení. V časti **Vyžaduje pozornosť** sú len skutočné problémy, najvážnejšie navrchu. Odkaz **Zobraziť** vás prenesie na miesto, kde sa problém rieši.

![Prehľad s upozorneniami](./help/img/3-prehlad.png)

*Prehľad s upozorneniami*

| Upozornenie | Kedy sa zobrazí | Čo urobiť |
| --- | --- | --- |
| Služba nebeží | hneď | Spustiť ju priamo na serveri |
| Zaplnený disk | od 85 %, od 95 % treba konať hneď | Uvoľniť miesto alebo zväčšiť disk |
| Certifikát čoskoro skončí | menej ako 30 dní | Vymeniť ho na serveri |
| Plné schránky | nad 95 % kvóty | Zvýšiť kvótu alebo požiadať používateľa o upratanie |
| Odložené správy | od 1 správy, od 50 je fronta dlhá | Pozrieť dôvod v časti Server a fronta |
| Uzamknuté kontá | po zlých heslách | Počkať alebo konto odomknúť |
| Dlho nepoužívané kontá | 180 dní bez prihlásenia | Zvážiť zatvorenie |

Ak program niektorý údaj nezistí, napíše to pod zoznamom.

## Kontá

Konto nájdete podľa mena alebo adresy. Zoznam zúžite podľa domény, stavu a triedy služieb. Po kliknutí na konto sa vpravo zobrazia podrobnosti. Tlačidlá na zmeny sa objavia až po zapnutí úprav.

![Kontá s otvorenou ponukou Nastavenia](./help/img/50-ponuka-0.png)

*Zoznam kont a ponuka Nastavenia v detaile konta*

### Kde čo nájdete v detaile konta

| Miesto | Čo tam je |
| --- | --- |
| **Upraviť** | meno, trieda služieb, kvóta, stav |
| **Nové heslo** | nastavenie nového hesla |
| **Nastavenia** | pošta a presmerovanie, kalendár, zdieľanie, osobné údaje, funkcie |
| **Schránka** | otvorenie schránky, obnova zmazaných správ, oprava schránky |
| **Konto** | premenovanie, odhlásenie zo všetkých zariadení, zatvorenie, zmazanie |

Stav, heslo a adresa konta, ktorým ste prihlásený, sa zmeniť nedajú, aby ste sa nezamkli.

### Nové konto

1. Kliknite na **Nové konto**.
2. Vyplňte adresu, doménu, meno a triedu služieb.
3. Zadajte heslo alebo kliknite na **Vymyslieť**. Heslo si hneď poznačte, program ho nikam nezapíše.
4. Zmenu skontrolujte a potvrďte.

![Formulár nového konta](./help/img/9-nove-konto.png)

*Založenie konta*

### Presmerovanie a automatická odpoveď

Otvorte **Nastavenia → Pošta a presmerovanie**. Nastavíte tu presmerovanie, kópiu v schránke, automatickú odpoveď a prístup cez IMAP a POP3. Skryté presmerovanie používateľ nevidí, preto program vyžaduje dôvod.

![Pošta a presmerovanie konta](./help/img/11-posta.png)

*Pošta a presmerovanie*

### Zdieľanie kalendára

Otvorte **Nastavenia → Zdieľanie**, pri kalendári kliknite na **Zdieľať s…**, zadajte adresu a vyberte práva. Program neposiela pozvánku. Kolega si kalendár pridá vo webmaile cez **Nájsť zdieľané**.

### Otvorenie schránky používateľa

Otvorte **Schránka → Otvoriť schránku** a napíšte dôvod. Webmail sa otvorí v samostatnom okne. Máte v ňom rovnaké možnosti ako používateľ a otvorené správy sa označia ako prečítané. Dôvod sa zapíše do denníka v programe, samotný prístup zaznamená aj server.

### Obnova zmazaných správ

Otvorte **Schránka → Obnoviť zmazané správy**, napíšte dôvod, označte správy a kliknite na **Obnoviť vybrané**. Vrátia sa do priečinka Doručené.

![Obnova zmazaných správ](./help/img/35-zmazane.png)

*Výber správ na obnovu*

Obnoviť sa dajú len správy, ktoré boli zmazané v čase, keď malo konto zapnuté uchovávanie. Zapnete ho v **Nastavenia → Funkcie** alebo pre celú triedu služieb.

### Keď je konto napadnuté

1. Nastavte **Nové heslo**.
2. Vyberte **Konto → Odhlásiť zo všetkých zariadení**. Samotné odhlásenie nestačí, lebo programy s uloženým heslom sa prihlásia znova.
3. V časti **Presmerovania** overte, či konto neposiela poštu na cudziu adresu.
4. V **Server a fronta** pozrite, či z konta nečaká veľa správ.

### Zatvorenie a zmazanie konta

Bezpečnejšie je konto len zatvoriť cez **Konto → Zatvoriť konto**. Schránka ostane, používateľ sa neprihlási a nová pošta sa vráti odosielateľovi.

Zmazať sa dá len zatvorené konto:

1. Vyberte **Konto → Zmazať konto**.
2. Kliknite na **Stiahnuť zálohu** a počkajte, kým sa uloží.
3. Napíšte dôvod a na potvrdenie prepíšte adresu konta.
4. Kliknite na **Natrvalo zmazať konto**.

**Zmazanie sa nedá vrátiť späť.** Zmiznú správy, kalendáre, kontakty aj súbory.

![Zmazanie konta](./help/img/14-zmazanie.png)

*Zmazanie konta*

### Hromadná zmena

1. Zaškrtnite kontá v zozname. Odkazom vyberiete aj všetky vyfiltrované.
2. Kliknite na **Hromadná zmena** a vyberte kvótu, triedu služieb alebo stav.
3. Skontrolujte, čo sa stane s každým kontom, a potvrďte.

Naraz sa dá zmeniť najviac 500 kont. Ak si program pri niektorom nie je istý výsledkom, zastaví sa. Vrátiť späť sa dá každé konto zvlášť.

![Hromadná zmena pred potvrdením](./help/img/19-hromadna.png)

*Kontrola hromadnej zmeny*

### Import kont zo súboru CSV

1. Kliknite na **Import z CSV** a uložte si vzorový súbor.
2. V Exceli vyplňte stĺpce adresa, meno, trieda a heslo. Povinná je len adresa.
3. Súbor uložte ako CSV a vyberte ho v programe.
4. Pozrite, ktoré riadky sa vynechajú a prečo. Potom import potvrďte.
5. Ak program vymyslel heslá, kliknite na **Uložiť heslá**.

**Heslá uložte skôr, než okno zavriete.** Potom sa už nedajú zobraziť. Súbor s heslami nie je šifrovaný, po odovzdaní ho zmažte.

![Výsledok importu z CSV](./help/img/21-import-hotovo.png)

*Výsledok importu a uloženie hesiel*

## Zoznamy, zasadačky a presmerovania

### Distribučné zoznamy

Po kliknutí na zoznam uvidíte jeho členov, vlastníkov, ďalšie adresy a kto doň smie písať. Pri členovi je poznámka, ak jeho adresa už neexistuje alebo je mimo firmy.

- **Pridať členov:** adresy vložte po riadkoch, z Excelu alebo načítajte zo súboru.
- **Obmedziť:** určíte, kto smie do zoznamu písať. Server to dodržiava len so zapnutou službou milter. Ak je vypnutá, program to v detaile napíše.
- **Pridať vlastníka:** vlastník mení členov a nastavenia zoznamu vo webmaile a môže ho aj zmazať.
- **Automatickí členovia:** pri zakladaní zoznamu vyberiete doménu, triedu služieb alebo oddelenie. Ručne sa potom členovia nemenia.

Ak má konto v zozname viac svojich adries, server ich pri odobratí jednej odoberie všetky. Program ich vypíše, vrátenie späť ich však nepridá.

![Distribučné zoznamy](./help/img/22-zoznamy.png)

*Distribučný zoznam a jeho členovia*

### Zasadačky a zdroje

Tlačidlom **Pridať** založíte miestnosť alebo zariadenie, napríklad auto. Pri rezerváciách máte tri možnosti:

- **Prijať, ak je voľno, inak odmietnuť:** vhodné pre väčšinu miestností.
- **Prijať vždy:** rezervácie sa môžu prekrývať.
- **Rozhodne človek:** vyplňte aj adresu, na ktorú sa pošle kópia pozvánky. Inak sa o nej nikto nedozvie.

Miestnosť, ktorú už nepoužívate, radšej zatvorte. Zmazaním zanikne aj jej kalendár s rezerváciami.

![Úprava zasadačky](./help/img/25-zdroj-upravit.png)

*Nastavenie zasadačky*

### Presmerovania

Na jednom mieste vidíte všetky presmerovania na serveri vrátane skrytých a tých, ktoré si používatelia nastavili filtrom. Pravidelne kontrolujte tie, ktoré smerujú mimo firmy. Neznáma cudzia adresa môže znamenať napadnuté konto.

![Presmerovania na serveri](./help/img/15-presmerovania.png)

*Prehľad presmerovaní*

## Server, fronta a záznam pošty

### Stav servera

Časť **Server a fronta** ukazuje služby, zaplnenie diskov, platnosť certifikátu, počet správ za posledných 24 hodín a grafy vyťaženia. Údaje o správach a grafy dodáva služba logger, preto môžu meškať.

![Stav servera a poštová fronta](./help/img/5-server.png)

*Server a fronta*

### Poštová fronta

Samé nuly sú v poriadku: na doručenie nič nečaká. Bežná správa prejde frontou za zlomok sekundy.

| Fronta | Čo v nej je |
| --- | --- |
| Odložené | správy, ktoré sa nepodarilo doručiť; server to skúsi znova |
| Prichádzajúce | správy, ktoré server práve prijal |
| Aktívne | správy, ktoré sa práve doručujú |
| Zadržané | správy, ktoré čakajú na rozhodnutie správcu |
| Poškodené | správy, ktoré server nevie prečítať |

Označené správy môžete zadržať, zaradiť znova alebo zmazať, zadržané aj uvoľniť. Tlačidlo Doručiť všetko hneď skúsi znova poslať všetky odložené správy. Zmazaná správa sa nedoručí a odosielateľ sa o tom nedozvie.

### Záznam pošty

Záznam odpovie na otázku, či správa prišla alebo odišla a ako dopadla. Obsah správ v ňom nie je. Ukazuje však, kto komu píše, preto sa každé načítanie a export zapíše do denníka.

**Zo súboru:** kliknite na **Otvoriť zo súboru** a vyberte `zimbra.log`, ktorý ste si stiahli zo servera z priečinka `/var/log`. Otvoria sa aj zbalené staršie súbory a viac súborov naraz.

**Priamo zo servera** ho treba raz nastaviť:

1. Kliknite na **Nastaviť čítanie zo servera**.
2. Skontrolujte adresu a port SSH a kliknite na **Pripraviť príkazy**.
3. Príkazy skopírujte a spustite na serveri ako root. Vytvoria používateľa, ktorý smie len čítať tento záznam.
4. Kliknite na **Vyskúšať spojenie**.
5. Porovnajte odtlačok s riadkami, ktoré príkazy vypísali na serveri, a potvrďte ho.

Potom stačí vybrať obdobie a kliknúť na **Načítať zo servera**.

![Príprava čítania cez SSH](./help/img/38-ssh.png)

*Nastavenie čítania zo servera*

### Hľadanie v zázname

Záznam zúžite podľa odosielateľa, príjemcu, času, smeru a výsledku. Tlačidlo **Uložiť do CSV** uloží práve vyfiltrované riadky.

![Záznam pošty s filtrami](./help/img/36-zaznam.png)

*Záznam pošty*

| Výsledok | Čo znamená |
| --- | --- |
| Doručené | cieľový server správu prijal |
| Odložené | doručenie sa nepodarilo, server to skúsi znova |
| Vrátené | cieľový server ju odmietol, odosielateľ dostane oznámenie |
| Zablokované filtrom | zastavil ju antispam alebo antivírus |
| Odmietnuté | server ju neprijal |
| Vo fronte | v zázname zatiaľ nie je výsledok |

Po kliknutí na riadok uvidíte odpoveď cieľového servera a celú cestu správy.

![Detail správy v zázname](./help/img/37-zaznam-detail.png)

*Detail správy*

## Nastavenia servera

Zmeny v tejto časti zasiahnu veľa ľudí naraz. Robte ich po jednej, mimo špičky a pred potvrdením si prečítajte varovania.

| Záložka | Čo v nej nastavíte |
| --- | --- |
| **Domény** | stav, predvolená trieda, počet kont, adresa webmailu, miesto |
| **Triedy služieb** | kvóty, pravidlá hesiel, mazanie starej pošty, funkcie |
| **Celý server** | veľkosť správ, zakázané prílohy, antispam |
| **Zimlety** | zapnutie a vypnutie doplnkov webmailu |
| **Certifikáty** | len pohľad na platnosť |

![Nastavenia domény](./help/img/41-domeny.png)

*Domény*

- **Vlastná hodnota konta má prednosť pred triedou.** Ak má konto vlastnú kvótu, zmena triedy ju neovplyvní.
- **Zmazať sa dá len prázdna doména a trieda, ktorú nikto nepoužíva.**
- **Zmena celého servera vyžaduje dôvod.** Prejaví sa zvyčajne do niekoľkých minút a dotknuté služby sa pri tom môžu reštartovať.

### Mazanie starej pošty

V triede služieb určíte, po koľkých dňoch server sám zmaže správy v koši a v nevyžiadanej pošte.

**Pozor na voľbu Všetky správy.** Server začne natrvalo mazať všetky staršie správy v každom priečinku a u každého konta s touto triedou. Vrátením nastavenia sa zmazané správy neobnovia.

![Varovanie pri mazaní starých správ](./help/img/43-trieda-kontrola.png)

*Varovanie pri mazaní všetkých starých správ*

### Antispam

Menšie číslo je prísnejšie. **Označiť ako spam** presunie správu do nevyžiadanej pošty, **Zahodiť** ju zastaví úplne a príjemca sa o nej nedozvie. Hranicu na zahodenie preto znižujte opatrne.

## Denník zmien

Denník ukazuje, čo sa cez program zmenilo, aká hodnota platila predtým, kedy sa to stalo a ako to dopadlo. Je uložený len v tomto počítači a heslá v ňom nie sú. Zmeny urobené inde, napríklad v pôvodnej správe Zimbry, v ňom nenájdete. Server si vedie vlastný záznam v súbore `/opt/zimbra/log/audit.log`.

![Denník zmien](./help/img/10-dennik.png)

*Denník zmien*

- **Vrátiť späť** pripraví opačnú zmenu, ktorú ešte potvrdíte.
- **Uložiť do CSV** uloží denník do súboru pre Excel.

Vrátiť sa nedá nové heslo, založenie ani zmazanie, odomknutie konta a odhlásenie zo zariadení. Pri zmazanom zozname ostanú v denníku jeho členovia, takže sa dá založiť znova.

Ak je pri zmene výsledok **Neisté**, program nedostal potvrdenie zo servera. Zmenu neopakujte, najprv overte skutočný stav.

## Diagnostika a riešenie problémov

Keď niečo nefunguje, otvorte **Diagnostika**, kliknite na **Kopírovať** a text pošlite tomu, kto program udržiava. Adresy, mená ani heslá v ňom nie sú. Súbor `zimbra.log` nikomu neposielajte, tie v ňom sú.

![Diagnostika a verzia programu](./help/img/6-diagnostika.png)

*Diagnostika a verzia programu*

### Pomocník

Túto príručku otvoríte v programe odkazom **Pomocník** vľavo dole alebo klávesom F1. Otvorí sa vo vlastnom okne, dá sa v nej hľadať a vytlačiť ju.

### Nová verzia

Program raz za deň zistí na GitHube, či vyšla nová verzia. Neposiela pri tom nič o Zimbre. V Diagnostike sa dá kontrola vypnúť alebo spustiť hneď.

1. Keď vľavo dole uvidíte oznam o novej verzii, kliknite na **Aktualizovať**.
2. Kliknite na **Stiahnuť a nainštalovať**. Sťahovanie môžete zrušiť.
3. Program súbor overí, zatvorí sa, nainštaluje novú verziu a spustí sa znova.
4. Prihláste sa ešte raz.

Nastavenia a denník zmien ostanú. Kým na serveri prebieha zmena, inštalácia sa nespustí. Ak sa aktualizácia nepodarí, program to oznámi na prihlasovacej obrazovke a novú verziu si stiahnete zo stránky vydania.

### Časté problémy

| Čo sa deje | Čo urobiť |
| --- | --- |
| Program sa nepripojí | Overte, či ste vo vnútornej sieti a či je dostupný port 7071 |
| Certifikát je iný než naposledy | Ak ste ho nemenili, nepokračujte a zistite príčinu |
| Chýbajú tlačidlá na zmeny | Zapnite úpravy, po 30 minútach sa vypínajú |
| Údaje sa medzitým zmenili inde | Otvorte zmenu znova, nič sa neuložilo |
| Chýbajú grafy alebo disky | Overte, či na serveri beží služba logger |
| Počty správ v schránke nesedia | **Schránka → Opraviť schránku → Prepočítať správy** |
| Vyhľadávanie nenachádza správy | **Schránka → Opraviť schránku → Vytvoriť nový index**, najlepšie mimo pracovného času |
| Čítanie záznamu pošty zlyhá | Otvorte **Pripojenie**, spustite na serveri príkazy znova a vyskúšajte spojenie |

### Čo sa robí priamo na serveri

Reštart služieb, aktualizácia Zimbry, výmena certifikátu, vytvorenie kľúča DKIM a inštalácia zimletov.
