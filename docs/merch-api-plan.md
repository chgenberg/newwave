# Plan: koppla Next Wave till New Waves Merch API

Den här planen gäller kopplingen mot API:et. Hela tjänsten – sortiment och 3D, uppladdning, klubbens material och
agenten – står i `docs/produktplan.md`.

Skriven 1 december 2026 och omskriven 2 december, när Robin svarat på frågorna 1–6 och flera av de övriga. Det mesta
som var antaget är nu bestämt. Det som fortfarande är antaget är utmärkt, och avsnitt 5 är vägen till färdigt.

## 1. Ansvarsfördelningen

Vi gör design och laddar upp färdiga produkter. New Wave äger allt efter det.

| | Vi | New Wave |
| --- | --- | --- |
| Design per klubb, tryckfiler, placeringsbilder, produktbilder, marknadsmaterial | ✔ | |
| Produkten in i New Waves katalog (`PUT /styles`), och att stänga av den | ✔ | |
| Priser | | ✔ |
| Intersports shoppar, ordrar och betalning | | ✔ |
| Tryckjobb till tryckeriet och stickeriet, med våra filer | | ✔ |
| Kontakt med tryckeriet och stickeriet | | ✔ |

Orderflödet, hubbkopplingen (`lib/poc/hub/**`) och producenternas köer är därmed bara demo. Stickeriet går samma väg
som trycket: genom API:et (avsnitt 2).

## 2. API:et

| | |
| --- | --- |
| Token | `POST https://id.gateway.nwg.se/connect/token` med `grant_type=client_credentials`, `client_id=nextwave-merch`, hemligheten och `scope=merch`. Gäller en timme |
| Adress | `https://merch.gateway.nwg.se`, alla anrop med `Authorization: Bearer <token>` |
| Butik | `nextwave` |
| Blankplagg | `GET /garments?page=&pageSize=` (högst 100). Per SKU: `sku` (produktnummer-färg-storlek), `gtin`, `productNumber`, `name`, `color`, `size`, `applicationAreas`, `images` med `measurement` och `areas` |
| Ladda upp | `PUT /styles/{referens}/{produktnummer}`, `multipart/form-data`: JSON i fältet `data`, filerna bredvid. Samma referens igen uppdaterar |
| Kontrollera | Samma anrop med `?dryRun=true`: allt kontrolleras, ingenting sparas |
| Stänga av | `PUT /styles/{referens}/{produktnummer}/active` med `{ "active": false }`, och på igen med `{ "active": true }` |
| Läsa | `GET /catalog/products?shop=nextwave`. Testprodukten `test-intersport-1` ska lämnas i fred |

### Robins svar 2 december

**En uppladdad produkt är säljbar direkt.** Utan `dryRun` syns den i katalogen för Intersport på en gång. Det finns
ingen testbutik. En avstängd produkt syns inte i katalogen, varken för oss eller för Intersport – att den finns vet
bara vår egen tabell, och vi slår på den med referensen och produktnumret. Laddas en avstängd produkt upp igen
förblir den avstängd.

**`leagueId` och `teamId` är våra egna id:n** i New Waves produktträd, inte Intersports. `leagueId` är idrotten eller
förbundet (`fotboll`, `innebandy`) och `teamId` föreningen (`spangais`). Samma id ska alltid användas för samma
förening. Id:n får bara ha bokstäverna a–z och siffror. `leagueName` och `teamName` skrivs som de ska visas ("Spånga
IS"). Noderna skapas när den första produkten laddas upp.

**`technique`** är `DTF` för tryck och `Knit` för stickat. Fler tekniker meddelas när de kommer.

**`source`** är namnet på vårt system. En referens som en gång laddats upp med ett `source` måste alltid ha det. Vårt
är `NextWave` och får aldrig ändras.

**Exemplet** – ett plagg i två färger, ett tryck som gäller båda och en placeringsbild per färg:

```json
{
  "source": "NextWave",
  "shop": { "shopId": "nextwave", "shopName": "Next Wave", "leagueId": "fotboll", "leagueName": "Fotboll", "teamId": "spangais", "teamName": "Spånga IS" },
  "skus": [
    { "sku": "3410010-900-4", "images": ["spanga-900_front.jpg"] },
    { "sku": "3410010-900-5" },
    { "sku": "3410010-100-4", "images": ["spanga-100_front.jpg"] },
    { "sku": "3410010-100-5" }
  ],
  "prints": [{ "printFile": "logga.pdf", "widthCm": 9, "heightCm": 4, "technique": "DTF", "color": "PMS 286 C" }],
  "placements": [
    { "colorCode": "900", "file": "placering-svart.pdf" },
    { "colorCode": "100", "file": "placering-vit.pdf" }
  ]
}
```

Ett tryck eller en placeringsbild utan `colorCode` gäller alla färger, med `colorCode` bara den färgen.

**Flera tryck** på ett plagg går: en rad per tryck i `prints`. Det finns inget fält för vilken yta ett tryck hör till.
Placeringsbilden visar var varje tryck sitter, och tryckeriet placerar efter den.

**Ytorna i produktbilderna har en typ.** Det som avgör är delen före ett understreck (`preffered_Left chest`):

| Typ | Betyder |
| --- | --- |
| `preffered` (stavat så) | En rekommenderad yta: ett förslag, ingen gräns |
| `constrained` | En gräns: trycket måste hamna innanför |
| `nonPrintable` | Här går det inte att trycka, till exempel dragkedjor och knappar |

Ytorna läggs in för hand per bild och kan skilja sig mellan färgerna på samma plagg. **Plagget sätter ingen största
storlek.** Ett större tryck mitt på bröstet går bra, så länge det inte hamnar på en `nonPrintable`-yta eller utanför
en `constrained`-yta. Vårt brösttryck på högst 22 × 26 cm håller alltså.

**Stickat:** halsdukar laddas upp genom samma API. New Wave skickar stickfilen till stickeriet när en order kommer,
så vi behöver inte koppla mot någon annan. En stickad produkt har `technique: "Knit"`, stickfilen som BMP (240 × 1 210
bildpunkter, högst 7 färger) och fransens färg i `color`. Ingen placeringsbild. **Halsdukarna finns inte i sortimentet
än** – New Wave hör av sig. Mössor är inte med i första versionen.

**Övrigt:**

- Produktbilder levereras i sRGB. Att New Waves förhandsbilder ser mattare ut än originalen beror på att färgprofilen
  försvinner på vägen hos dem. De rättar det.
- Tryckfilen är en PDF, helst vektor, i skala 1:1 med transparent bakgrund. Färgerna anges som PMS-koder i `color`,
  eller `Fyrfärg` när motivet är i fyrfärg.
- Den nya hemligheten kommer som engångslänk i ett eget mejl. Den gamla slutar gälla när den nya är skapad.
- `dryRun` på en provprodukt: ja, kör gärna.

### Det vi sett i de riktiga svaren

- **Sortimentet (1 december):** 14 produktnummer och 1 212 SKU:er, inga Craft-plagg. 120-serien (Tee Unisex och Junior
  i 160 och 180 gsm, Sweatshirt, Hoodie; 4 färger) och UM-serien (T-Shirt, Polo, Crewneck, Hoodie och Full Zip Hoodie
  i Regular Fit; T-Shirt, Crewneck och Hoodie i Loose Fit; upp till 18 färger). Inga byxor, jackor eller halsdukar.
- **Ytorna (1 december):** alla 3 822 ytor har typen `preffered`, en per bild. Inga `constrained` eller `nonPrintable`
  fanns då. 808 bilder, hela 120-serien, saknar både mått och yta.
- **Katalogen:** SKU:n blir `<produktnummer><configId>-<färg>-<storlek>`. Svaret har `hierarchy.league`,
  `hierarchy.club`, `collection`, `shops`, `addons`, `images` och `price` (tomt på testprodukten).
- **Hemligheten (2 december):** den gamla slutade gälla på morgonen (`invalid_client`). Den nya är inlagd på Railway
  och i `.env.local` samma förmiddag, och både produktionen och utvecklingsdatorn får token och läser `/garments`.
- **Sortimentet och ytorna 2 december:** oförändrade sedan dagen före – samma 14 plagg, 1 212 SKU:er och 497 bilder,
  fortfarande bara `preffered`-ytor och ingen halsduk.

## 3. Så översätts vår modell

| Hos oss | I API:et | Kommentar |
| --- | --- | --- |
| Plagg i katalogen | Blankplaggets produktnummer, t.ex. `3410010` | |
| Plaggets färg och storlekar | SKU:erna `produktnummer-färg-storlek` | En klubbprodukt hos oss är ett plagg i en färg |
| Klubbprodukt: design × klubb × plagg × variant | En stil: referens × produktnummer | Referensen är `<klubbens id>-<designens id>` och variantens nyckel sist. Kombinationen är unik i vår databas, så två produkter kan inte skriva över varandra |
| Klubben | `teamId` och `teamName` | Vårt klubb-id utan bindestreck: `spanga-is` blir `spangais`. Unikt för alla 4 920 klubbar, 3–41 tecken (kontrollerat) |
| Klubbens idrott | `leagueId` och `leagueName` | `fotboll` och "Fotboll". 68 idrotter i registret. Två stavfel rättas i översättningen (Vollyboll, Triatthlon), och de 197 klubbarna utan idrott eller med "Övriga" hamnar under `ovrigt` |
| Kollektionen eller säsongen | `collectionId` och `collectionName` | Valfritt enligt första beskedet, finns inte i exemplet. Skickas inte i dag |
| Tryckmetoden | `technique` | `DTF`. Halsduken `Knit` |
| Tryckets färger | `color` | `Fyrfärg`: motiven har klubbens märke och färger |
| Tryckets plats | Placeringsbilden | Inget fält i JSON:en |
| Priset | – | Skickas inte. New Wave sätter det |
| Ta bort en produkt | `active: false` | Det finns inget sätt att radera |
| Namn och nummer | `addons` | Senare |

## 4. Läget i koden

| Del | Läge |
| --- | --- |
| Klienten, sortimentet, fotona, 3D-modellerna (`lib/nwg/client`, `sortiment`, `foto`, `tre`) | I produktion |
| Tryckytorna, bildgranskningen före skapande, hoodiens tryck under snörena (`plagg.json`, `val`, `granska`, `snoren`) | I produktion |
| Tryckfil och placeringsbild som PDF, produktbild, egen kontroll (`pdf`, `filer`) | I produktion |
| Stilarna förberedda i `nwg_styles`, kön som förbereder (`stil`, `ko`) | I produktion: 95 förberedda, 7 med anmärkning, inget uppladdat |
| JSON:en efter Robins exempel, avstängningen i klienten, läget som bara släpper igenom `dryRun` | Klart lokalt 2 december (steg 1), inte pushat |
| Ytornas typer, sRGB, läge och avstängning per stil, uppladdningskön, gränssnittet, halsduken | Återstår: stegen nedan |

`NWG_SEND` styr vad som får lämna oss. Osatt: bara hämtning. `dryrun`: också kontrollen hos New Wave, där inget
sparas. `1`: också uppladdning, avstängning och påslagning. På Railway är den osatt.

## 5. Planen till färdigt

Stegen i ordning. De som är kod utan beroenden (2, 3, 5 och 6) är uppskattningsvis två till tre arbetsdagar
tillsammans. Resten styrs av hemligheten, Christophers besked och New Wave.

### Steg 0 – Den nya hemligheten (klart 2 december)

Värdet ligger i Railway (`NWG_CLIENT_SECRET`, tjänsten `newwave`) och i `content-machine/.env.local`. Kontrollerat
med läsande anrop från båda: token och `/garments` svarar. `NWG_SEND` är osatt i produktionen.

Nästa byte görs enklast i Railways flik Variables (Edit på raden, sedan Deploy) och för hand i `.env.local`.

### Steg 1 – Kontraktet (klart lokalt 2 december)

- `lib/nwg/mappning.ts` bygger JSON:en som exemplet: `technique: "DTF"`, `colorCode`, placeringsbildens fält `file`,
  produktbilderna en gång per färg på färgens första SKU, inget tomt `addons`. Id:n kontrolleras mot a–z och siffror
  innan något skickas.
- `lib/nwg/client.ts` har `nwgSetActive` (`PUT …/active`) och läget `NWG_SEND=dryrun`.
- Provat utan nät, med nätanropen utbytta: 20 kontroller, bland dem att ingenting lämnar oss när `NWG_SEND` är osatt
  och att bara `dryRun` gör det i läget `dryrun`. En lokal design är byggd om genom appen i det nya formatet.

**Klart när:** pushat, och de förberedda stilarna i produktionen är byggda om (deras sparade JSON har de gamla
fältnamnen).

### Steg 2 – Ytornas typer

- Synken sparar varje ytas typ och kommentar per bild: `preffered`, `constrained`, `nonPrintable`. I dag sparas bara
  den första ytan, utan typ.
- Varje tryck kontrolleras mot ytorna i just den färgens foto: inte över en `nonPrintable`-yta, och innanför en
  `constrained`-yta när bilden har en. Kontrollen görs när produkten skapas (samma spärr som bildgranskningen,
  `godkandaUtkast`) och igen före uppladdningen. En stoppad produkt skapas inte, med skälet utskrivet.
- En ny synk med den nya hemligheten visar om New Wave lagt in sådana ytor sedan 1 december.

**Klart när:** en yta av typen `nonPrintable` i provdata stoppar ett tryck som ligger över den, och dagens plagg går
igenom som förut.

### Steg 3 – Produktbilderna i sRGB

- New Waves foton läses med sin färgprofil (Adobe RGB) och räknas om till sRGB. I dag läses de utan profil, så att de
  ser ut som New Waves mattare förhandsbilder.
- Plaggens färger mäts om, och mockuperna, produktbilderna och placeringsbilderna ritas om.

Det här ändrar hur plaggen ser ut i hela flödet: starka färger blir klarare (Club Red #D81435 i stället för
#B91B37). Färgvalet efter kontrast kan landa annorlunda för enstaka klubbar.

**Klart när:** en röd, en blå och en grön produktbild stämmer mot New Waves original sida vid sida.

### Steg 4 – `dryRun` på en provprodukt (kräver Christophers "kör")

- Körs från utvecklingsdatorn med `NWG_SEND=dryrun`. Produktionen lämnas orörd.
- En stil i taget, en av varje slag: t-shirt med tryck mitt på bröstet, hoodie med trycket under snörena, ziphoodie
  med vänster bröst, ett plagg ur 120-serien (måtten är antagna) och ett juniorplagg.
- New Waves svar sparas. Det de anmärker på rättas, och provet körs om tills alla går igenom.

Ingenting sparas hos New Wave. Det här är första gången vi får veta om formatet håller.

**Klart när:** fem olika stilar går igenom New Waves kontroll utan fel.

### Steg 5 – Läget per stil, avstängningen och uppladdningskön

- `nwg_styles` får New Waves kontrollsvar, när stilen laddades upp, om den är aktiv och vilken version av
  översättningen den byggdes med. Lägena blir förberedd, kontrollerad, uppladdad, avstängd och fel.
- `leagueId` och `teamId` sparas per klubb vid första uppladdningen och återanvänds alltid, så att en rättning i
  klubbregistret inte flyttar klubbens produkter till en annan nod.
- En uppladdning är alltid `dryRun` först och sedan det riktiga anropet, i samma körning.
- Uppladdningen görs per kollektion, på uttrycklig begäran, aldrig av kön på egen hand. Kön tar några stilar åt
  gången, låser dem, försöker igen vid nätfel och 5xx, och stannar med New Waves feltext vid fel som inte går över.
- En produkt som tas ur shoppen, eller en design som dras tillbaka, stängs av hos New Wave.
- En stil som ändrats sedan den laddades upp (nytt klubbmärke, ny färg) laddas upp igen. Oförändrade skickas inte om.
- Stilar som byggts med en äldre version av översättningen byggs om av kön.
- Avstämning mot `GET /catalog/products`: det som ska vara aktivt finns där, det som är avstängt finns inte.

**Klart när:** hela vägen är provad mot en låtsasserver: kontroll, uppladdning, avstängning, påslagning, ny
uppladdning efter en ändring, och ett fel från New Wave som stannar hos rätt stil.

### Steg 6 – Crafts gränssnitt

- Efter godkännandet i klubbkollektionen: "Kontrollera hos New Wave" och sedan "Ladda upp till New Wave", med
  förlopp. Knappen för uppladdning säger rakt ut att produkterna blir säljbara hos Intersport direkt.
- Per klubb och plagg: kontrollerad, uppladdad, avstängd eller fel, med New Waves egen feltext.
- "Stäng av" och "Slå på" per produkt och per kollektion.
- Integrationssidan visar samma lägen i siffror.

Minimalistiskt som resten: status på sidan, förklaringen bakom frågetecknet.

**Klart när:** Craft kan gå från godkänd kollektion till kontrollerade produkter för tio klubbar utan vår hjälp –
mot låtsasservern, eller mot New Wave med `dryRun`.

### Steg 7 – En riktig provprodukt (kräver Christophers "kör" och en tid avtalad med Robin)

Eftersom det inte finns någon testbutik blir provprodukten synlig för Intersport tills den stängs av.

1. En enda stil laddas upp, från utvecklingsdatorn.
2. Den läses tillbaka ur `GET /catalog/products`: rätt klubb och idrott i trädet, alla storlekar, bilden på varje
   storlek.
3. Den stängs av direkt (`active: false`), och vi ser att den försvinner ur katalogen.
4. Robin bekräftar att tryckeriet kan använda tryckfilen och placeringsbilden.

**Klart när:** Robin har sagt att filerna håller. Det är den viktigaste milstolpen: först här vet vi att en riktig
order går att trycka.

### Steg 8 – Skarpt läge och skala

- Beslutet är inte tekniskt: vilken kollektion, vilka klubbar och vilken dag. `NWG_SEND=1` sätts på Railway först då.
- 10 klubbar, sedan 100, sedan resten. Tiden per stil mäts, och hur många anrop API:et tål (fråga 13).
- Körningen går att avbryta och fortsätta, och skickar bara det som ändrats.
- Storleksordningen: 2 811 klubbar med godkänt märke × 5 plagg är cirka 14 000 stilar för en design.

**Klart när:** en hel körning är avstämd mot katalogen, utan fel som ingen har sett.

### Steg 9 – Halsduken (när New Wave lagt upp den)

- Synken säger till när ett nytt produktnummer dyker upp i sortimentet.
- Stilen byggs med stickfilen som tryck: BMP 240 × 1 210, `technique: "Knit"`, fransens färg i `color`, ingen
  placeringsbild. Stickfilen uppfyller redan måtten; kontrollen av högst 7 färger läggs till.
- Halsduken visas i flödet igen. I dag är den dold tillsammans med kepsen (`lib/poc/urval.ts`); omkopplaren delas
  så att stickat kan visas utan broderat.

Mössor är inte med i New Waves första version. Broderat (kepsen) har ingen teknik i API:et och förblir dolt.

### Efteråt

- Flera tryck på ett plagg (bröst och rygg, eller bröst och ärm): en rad per tryck och en placeringsbild som visar
  alla.
- Namn och nummer som `addons`.
- `docs/poc-flode.md` och `docs/drift.md` skrivs om. Hubbens variabler och scheman utgår.

## 6. Frågorna till Robin

**Besvarade 2 december** (svaren står i avsnitt 2): 1 säljbar direkt, testbutik och avstängning · 2 `leagueId` och
`teamId` · 3 `technique` · 4 exempel på `data` · 5 flera tryck · 6 storlek per yta · 8 färger i tryckfilen ·
16 byte av hemlighet. Delvis: 9 (produktbilderna i sRGB; format och storlek inte nämnda) och 12 (halsduken kommer;
namnen på fransens färg inte nämnda).

**Nya, före steg 7:**

- Går det att ladda upp en ny produkt avstängd från början, så att inget syns innan vi har sett den i katalogen?
- Gäller bilderna på en färgs första SKU alla storlekar i färgen, som i exemplet?
- En avstängd produkt syns inte i katalogen. Finns det ett anrop som visar våra avstängda produkter?
- Gäller `collectionId` och `collectionName` fortfarande? De finns inte i exemplet.

**Kvar sedan förut:**

7. Vilka av de 14 plaggen ska klubbkollektionen byggas på, och kommer fler (byxor, jackor)?
9. Produktbilden: vilket format och vilken storlek? Vi skickar en bild per produkt, plagget med trycket.
10. 120-serien saknar mått och yta i bilderna. Kommer de, eller ska vi mäta själva?
11. Marknadsmaterialet: är det produktbilderna, eller vill ni ha mer, och i så fall vart?
12. Halsduken: vilka namn på fransens färg godtas?
13. Hur många anrop tål API:et? Behöver vår server släppas igenom i skyddet framför det?
14. Katalogen har ett prisfält som är tomt på testprodukten. Fylls det i?
15. Kan vi läsa försäljningen per produkt?

## 7. Risker

| Risk | Hantering |
| --- | --- |
| Det vi laddar upp blir säljbart direkt, utan testmiljö | `NWG_SEND` osatt i produktionen tills beslutet är fattat. `dryRun` alltid först. Provprodukten stängs av direkt. Uppladdning bara per kollektion, på begäran |
| En avstängd produkt syns inte i katalogen | Vår tabell är sanningen om vad som är uppladdat och avstängt. Den säkerhetskopieras med databasen |
| Klubbens produkter hamnar under två noder | Id:n sparas per klubb vid första uppladdningen och återanvänds. Stavfelen i idrotterna är rättade före första uppladdningen |
| New Waves kontroll nekar något vi inte förutsett | Steg 4 före all annan kod som bygger på formatet |
| Tryckfilen håller inte i tryck | Tryckeriets besked på provprodukten (steg 7) före volym |
| Trycket ligger på en yta där det inte går att trycka | Steg 2, utöver bildgranskaren och våra egna uppmätta hinder |
| Färgerna i produktbilderna stämmer inte | Steg 3. Robin vill ha sRGB |
| 120-seriens mått är antagna | Fråga 10. Ett plagg ur serien är med i steg 4 |
| API:ets skydd eller gränser stoppar tusentals uppladdningar | Fråga 13. Mät i steg 8, skicka bara det som ändrats |
| Hemligheten läcker | Bara i lösenordshanteraren, `.env.local` och Railway. Aldrig i repot eller i chattar |

## 8. Först i tur

1. `dryRun` på provprodukterna (steg 4), på Christophers besked. Hemligheten är inne, och provet körs med den lokala
   koden, så det behöver inte vänta på något annat.
2. Steg 1 pushas, och stilarna i produktionen byggs om.
3. Steg 2, 3, 5 och 6 byggs.
