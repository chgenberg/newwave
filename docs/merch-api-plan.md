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

### New Waves kontroll (dryRun 2 december)

Fem provprodukter gick igenom kontrollen utan fel: t-shirt och hoodie med tryck mitt på bröstet, ziphoodie med vänster
bröst, en hoodie ur 120-serien och en junior-t-shirt. Svaret är `{ "success": true, "dryRun": true, "errors": [],
"items": [] }`. Ett nej kommer som 400 med samma form och felen som meningar i `errors`. Svaren ligger i
`.data/nwg/prov-2026-12-02/`.

Tio avsiktligt felaktiga varianter visade vad kontrollen ser:

| Fel | New Waves svar |
| --- | --- |
| Tryckfilen saknas bland filerna | `prints[0]: Print file … was not uploaded.` och `Style … color 100 has no print.` |
| Placeringsbilden saknas | `placements[0]: Placement picture … was not uploaded.` |
| Produktbilden saknas | `skus[0]: Picture … was not uploaded.` |
| `widthCm` stämmer inte med PDF-sidan | `Print file "…" is 22 × 12.98 cm; the print is 30 × 12.98 cm. A print file's page must be the size it is printed, within 1 mm.` |
| `leagueId` med versal och å | `shop: LeagueId "Konståkning" must be letters and digits only.` |
| Ingen placeringsbild för färgen | `Color 100 has no placement picture.` |

Kontrollen läser alltså våra PDF:er och hittar filerna på deras filnamn. Den kontrollerar **inte** värdet i
`technique` (det gamla "Transfer" gick igenom) och inte att en SKU finns – det ansvaret är vårt.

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
| Steg 1: JSON:en efter Robins exempel, avstängningen i klienten, läget som bara släpper igenom `dryRun` | I produktion sedan 2 december (`13dca50`). Stilarna där är ombyggda i det nya formatet |
| Steg 2, 3, 5 och 6: ytornas typer, fotona i sRGB, läget per stil med kö mot New Wave, gränssnittet | I produktion sedan 2 december (`e26857b`). Sortimentet är hämtat på nytt där, och kön byggde om alla 102 stilar: 95 förberedda, 7 med anmärkning, alla med den färg de skapades med |
| Steg 4: `dryRun` på fem provprodukter | Klart 2 december: alla fem godkända, också med den slutliga koden |
| En riktig provprodukt, skarpt läge, halsduken | Återstår: steg 7–9 |

`NWG_SEND` styr vad som får lämna oss. Osatt: bara hämtning. `dryrun`: också kontrollen hos New Wave, där inget
sparas. `1`: också uppladdning, avstängning och påslagning. På Railway är den osatt.

**Proven** körs utan att röra New Wave, utom det första:

| Skript | Vad |
| --- | --- |
| `scripts/nwg-dryrun.ts <id …>` | New Waves egen kontroll av en eller flera stilar. Sätter `NWG_SEND=dryrun` bara för sig självt |
| `scripts/nwg-mock.mjs` | En låtsasserver som svarar som New Wave gjorde i kontrollen |
| `scripts/nwg-uppladdning-prov.ts` | Hela vägen mot låtsasservern: kontroll, uppladdning, avstängning, påslagning, nya försök, fel (34 kontroller) |

De två TypeScript-skripten körs med `JITI_ALIAS="{\"@\":\"$PWD\"}" node node_modules/.bin/jiti <skript>`.

## 5. Planen till färdigt

Stegen i ordning. Steg 0–6 är gjorda 2 december. Steg 7–9 styrs av Christophers besked och New Wave.

### Steg 0 – Den nya hemligheten (klart 2 december)

Värdet ligger i Railway (`NWG_CLIENT_SECRET`, tjänsten `newwave`) och i `content-machine/.env.local`. Kontrollerat
med läsande anrop från båda: token och `/garments` svarar. `NWG_SEND` är osatt i produktionen.

Nästa byte görs enklast i Railways flik Variables (Edit på raden, sedan Deploy) och för hand i `.env.local`.

### Steg 1 – Kontraktet (klart, i produktion)

- `lib/nwg/mappning.ts` bygger JSON:en som exemplet: `technique: "DTF"`, `colorCode`, placeringsbildens fält `file`,
  produktbilderna en gång per färg på färgens första SKU, inget tomt `addons`. Id:n kontrolleras mot a–z och siffror
  innan något skickas.
- `lib/nwg/client.ts` har `nwgSetActive` (`PUT …/active`) och läget `NWG_SEND=dryrun`.
- Pushat som `13dca50`, och de 102 stilarna i produktionen är ombyggda.

### Steg 2 – Ytornas typer (klart, i produktion)

- Synken sparar varje ytas typ och kommentar per bild (`ytor` i sortimentet): rekommenderad, gräns eller ej tryckbar.
  En typ vi inte känner tas inte med, och synken säger till.
- `lib/nwg/ytor.ts` är regeln: inget tryck över en ej tryckbar yta, och innanför en gräns när bilden har en.
- Regeln gäller på två ställen. När produkten skapas kontrolleras hela ytan i färgens foto (`lib/nwg/val.ts`), före
  bildgranskaren: en stoppad yta flyttar trycket till nästa som går, med skälet utskrivet. Före uppladdningen
  kontrolleras själva trycket (`lib/nwg/filer.ts`), och ett stopp blir en anmärkning.
- Provat med ett sortiment med två påhittade ytor: en ej tryckbar remsa över bröstet och en gräns som bara rymmer
  vänster bröst flyttar båda trycket till vänster bröst. New Waves riktiga data har fortfarande bara rekommenderade
  ytor, så inget plagg påverkas i dag.

Känd begränsning: en gräns som är mindre än vår yta stoppar hela ytan i den färgen. Trycket krymps inte in i gränsen.

### Steg 3 – Produktbilderna i sRGB (klart, i produktion)

- New Waves foton är i Adobe RGB. Fyra av fem original bär profilen. Resten saknar den men har samma färgvärden
  (kontrollerat mot samma plagg i olika vinklar), och förhandsbilderna tappar den nästan alltid. Alla räknas om till
  sRGB (`lib/nwg/farg.ts`). Vår omräkning ger samma resultat som bildbibliotekets efter profilen.
- Synken mäter plaggens färger i sRGB och sparar det gamla värdet bredvid (`hexForut`), så att produkter skapade före
  omräkningen hittar sin färg. Alla 130 färger har sitt gamla värde kvar.
- Sparade foton och mockuper görs om av sig själva (de bär en version). Produktbilden till New Wave får sRGB-profilen
  med sig.
- Synken varnar om förhandsbildernas färger slutar stämma med originalen – New Wave har sagt att de ska rätta dem.

Starka färger blir klarare i hela flödet: Club Red #D81436 i stället för #B91B38, Club Cobalt #0F3C87 i stället för
#273E84. Jämförelsen ligger i `~/Desktop/Next-Wave-plaggfarger-fore-och-efter.jpg`.

Efter en ändring av omräkningen ska sortimentet hämtas på nytt i produktionen, så att färgerna mäts om. Det gjordes
2 december: 130 färger med sitt gamla värde kvar, och 393 av 492 bilder med ytornas typer.

### Steg 4 – `dryRun` på provprodukter (klart 2 december)

Fem stilar, en av varje slag, gick igenom New Waves kontroll från utvecklingsdatorn – först med steg 1, sedan igen
med den slutliga koden (sRGB-bilderna). Ingenting sparades hos New Wave. Det kontrollen ser och inte ser står i
avsnitt 2.

### Steg 5 – Läget per stil, avstängningen och kön (klart, i produktion)

- `nwg_styles` har New Waves kontrollsvar, uppladdningen, om stilen är aktiv och versionen den byggdes med. Läget
  räknas ur det: förberedd, kontrollerad, nekad, uppladdad, ändrad, avstängd, anmärkning eller fel.
- Tabellen är sanningen om vad som ligger hos New Wave. En rad som laddats upp tas aldrig bort.
- `leagueId` och `teamId` sparas per klubb vid första uppladdningen (`nwg_lag`) och gäller sedan alltid.
- Kontroll, uppladdning, avstängning och påslagning begärs för en kollektion eller en produkt (`begar`) och utförs av
  kön (`korBegarda`): två stilar åt gången, låsta medan de arbetas med, nya försök efter 2, 4, 8, 16 och 32 minuter
  vid nätfel och 5xx, och stopp med New Waves feltext när de säger nej.
- En uppladdning är alltid `dryRun` först och sedan det riktiga anropet, med samma filer.
- Det som redan är godkänt eller uppladdat med samma innehåll skickas inte igen. Innehållet jämförs med ett
  fingeravtryck av JSON:en och motivet – inte av PDF-filerna, som får en ny tidsstämpel vid varje bygge.
- En produkt som tas ur shoppen stängs av hos New Wave, och slås på igen om den publiceras på nytt. Det är det enda
  som sker utan begäran. En produkt som Craft stängt av för hand rörs inte.
- En begäran som blivit liggande ett dygn släpps, så att inget gammalt skickas när uppladdningen slås på.
- Stilar byggda med en äldre version byggs om av kön. I produktionen tog det knappt tre minuter för 102 stilar.

Inte byggt än: avstämningen mot `GET /catalog/products`. Katalogens svar har ingen referens, så den görs när den
första riktiga produkten visat hur våra stilar känns igen där (steg 7).

### Steg 6 – Crafts gränssnitt (klart, i produktion)

- Efter godkännandet i klubbkollektionen (steget Sociala medier): läget hos New Wave på en rad och knapparna
  "Kontrollera hos New Wave", "Ladda upp till New Wave", "Stäng av" och "Slå på". Uppladdningen bekräftas med ett
  klick till, med texten "Produkterna blir säljbara hos Intersport direkt."
- Integrationssidan visar läget per produkt med New Waves feltext, samma knappar per produkt, och en kollektions
  produkter med `?design=`.
- Vilka knappar som finns avgör `NWG_SEND`. I produktionen, där den är osatt, syns bara läget.

Provat i webbläsaren mot låtsasservern: förberedd → kontrollerad → uppladdad → en produkt avstängd.

### Steg 7 – En riktig provprodukt (kräver Christophers "kör" och en tid avtalad med Robin)

Eftersom det inte finns någon testbutik blir provprodukten synlig för Intersport tills den stängs av.

1. En enda stil laddas upp, från utvecklingsdatorn.
2. Den läses tillbaka ur `GET /catalog/products`: rätt klubb och idrott i trädet, alla storlekar, bilden på varje
   storlek.
3. Den stängs av direkt (`active: false`), och vi ser att den försvinner ur katalogen.
4. Avstämningen mot katalogen byggs klart på det svaret: hur en stil känns igen där.
5. Robin bekräftar att tryckeriet kan använda tryckfilen och placeringsbilden.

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

1. En tid avtalas med Robin för den riktiga provprodukten (steg 7), och följdfrågorna i avsnitt 6 ställs.
2. Provprodukten laddas upp, läses tillbaka och stängs av, på Christophers besked.
3. Beslut om första kollektionen och dagen (steg 8).
