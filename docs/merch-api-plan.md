# Plan: koppla Next Wave till New Waves Merch API

Den här planen gäller kopplingen mot API:et. Hela tjänsten – sortiment och 3D, uppladdning, klubbens material och
agenten – står i `docs/produktplan.md`.

Skriven 1 december 2026 och omskriven 2 december, när Robin svarat på frågorna 1–6 och flera av de övriga. Uppdaterad
3 december efter Robins nästa svar: produkter kan laddas upp avstängda, svaret har produktens id, och API:et har
gränser för antal anrop. Det mesta som var antaget är nu bestämt. Det som fortfarande är antaget är utmärkt, och
avsnitt 5 är vägen till färdigt.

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
| Ladda upp | `PUT /styles/{referens}/{produktnummer}`, `multipart/form-data`: JSON i fältet `data`, filerna bredvid. Samma referens igen uppdaterar. Med `"active": false` i JSON:en laddas produkten upp avstängd |
| Kontrollera | Samma anrop med `?dryRun=true`: allt kontrolleras, ingenting sparas |
| Stänga av | `PUT /styles/{referens}/{produktnummer}/active` med `{ "active": false }`, och på igen med `{ "active": true }`. Svaret har produktens `styleId` |
| Gränser | Högst 2 skrivande anrop samtidigt (allt som inte är GET) och högst 120 anrop i minuten. Över gränsen: 429 med `Retry-After` |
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
  eller `Fyrfärg` när motivet är i fyrfärg. Sidan är beskuren till motivet (Robins besked 4 december).
- Den nya hemligheten kommer som engångslänk i ett eget mejl. Den gamla slutar gälla när den nya är skapad.
- `dryRun` på en provprodukt: ja, kör gärna.

### Robins svar 3 december

**Avstängd från början.** `PUT /styles` har ett valfritt fält `active`. Med `"active": false` laddas produkten upp
avstängd och syns inte i katalogen förrän den slås på med `PUT …/active`. Utan fältet blir en ny produkt påslagen, och
en befintlig behåller sitt läge när den laddas upp igen. Med fältet sätts läget också för en produkt som laddas upp
igen. Tryckfilen och placeringsbilden sparas hos New Wave oavsett läge.

**Att känna igen vår produkt.** Svaret på uppladdningen har `items`, och varje item har `styleId` och `configId`.
`styleId` är alltid produktnumret följt av `configId`, och `configId` är detsamma för alla plagg under samma referens.
En produkt som laddas upp avstängd finns inte i katalogen, och då är `items` tomt: då anropas `PUT …/active` med
`"active": false` direkt efteråt. Det ändrar ingenting, men svaret har `styleId`. Det finns inget anrop som listar
avstängda produkter; `GET /catalog/products` visar bara påslagna.

**Bilderna per färg.** Bilderna på en färgs första SKU gäller alla storlekar i färgen.

**`collectionId` och `collectionName`** gäller och är valfria. Med `collectionId` blir trädet idrott → klubb →
kollektion → shop. Utan ligger produkten direkt under klubben. Saknas `collectionName` används id:t som namn.

**Kontrollen** ser nu också `technique` (bara `DTF` och `Knit` godtas; `Knit` är för stickade halsdukar, som New Wave
återkommer om) och att varje SKU är en aktiv SKU på plagget – det nekas innan placeringsbilderna kontrolleras:

```
prints[0]: Technique "Transfer" is not one of ours: DTF, Knit.
skus[1]: Sku 3410010-999-99 is not an active SKU of garment 3410010.
```

**Antal anrop.** Två gränser per konto: högst 2 skrivande anrop samtidigt, och högst 120 anrop i minuten, läsande och
skrivande tillsammans. Över en gräns svarar New Wave 429 med `Retry-After` i sekunder. Ingenting av anropet har då
utförts, så det är säkert att göra om det. 503 ("Make the same call again") är ett tillfälligt fel hos dem: samma anrop
igen ger samma resultat hur många gånger det än görs.

**Provprodukten** laddas upp med `"active": false`. Vi säger till när den är uppe, så tittar New Wave och tryckeriet på
filerna och kontrollerar att den inte syns i katalogen.

**Inte bråttom:** 120-seriens mått och ytor kommer från produktdatan, och New Wave återkommer om de läggs in.
Produktbilden som JPEG i sRGB, 1 600 × 1 600 bildpunkter, fungerar bra – det är vad vi skickar.

### Robins svar 4 december: tryckfilen

Tryckeriet har tittat på provproduktens filer, och tryckfilen fungerar. En justering: sidan i tryckfilen var
220 × 129,8 mm, men motivet bara cirka 207 mm brett, med en genomskinlig kant runt. Placeringsbilden angav sidans mått,
så det var oklart vad måtten och avståndet till överkanten gällde. **Tryckfilen ska beskäras till motivet**, så att
sidan och trycket har samma storlek, och avståndet till överkanten räknas från motivets överkant.

Gjort samma dag (`lib/nwg/filer.ts`): motivet mäts i sin bild och tryckfilen beskärs till det som syns. Trycket blir
lika stort på plagget som förut och sitter på samma ställe – bara den genomskinliga kanten försvinner. `widthCm` och
`heightCm`, måtten i placeringsbilden (på millimetern) och avstånden till plaggets överkant och mitt gäller motivet.
Provprodukten blev 207,7 × 117,5 mm i stället för 220 × 129,8, och överkanten 18,4 cm från plaggets överkant i stället
för 17,8.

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

Kontrollen läser alltså våra PDF:er och hittar filerna på deras filnamn. Den 2 december kontrollerade den inte värdet i
`technique` (det gamla "Transfer" gick igenom) och inte att en SKU finns. Sedan 3 december gör den båda.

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
- **Provprodukten 3 december:** kontrollen godtar `active` och `collectionId`/`collectionName`. Uppladdningen av en
  avstängd produkt svarar `{ "success": true, "dryRun": false, "errors": [], "items": [] }`, och avstängningen som inte
  ändrar något svarar `{ "styleId": "3410010200002", "active": false }`. Katalogen visar efteråt bara New Waves egen
  testprodukt (`3410010200001`).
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
| Kollektionen | `collectionId` och `collectionName` | Designens id utan bindestreck (`ds8cd84b97ca1e`) och dess namn. Trädet blir idrott → klubb → kollektion |
| Tryckmetoden | `technique` | `DTF`. Halsduken `Knit` |
| Tryckets färger | `color` | `Fyrfärg`: motiven har klubbens märke och färger |
| Tryckets plats | Placeringsbilden | Inget fält i JSON:en |
| Priset | – | Skickas inte. New Wave sätter det |
| Ta bort en produkt | `active: false` | Det finns inget sätt att radera |
| En ny produkt | `"active": false` i uppladdningen | Allt nytt laddas upp avstängt och slås på för sig |
| Produkten i New Waves katalog | `styleId` = produktnumret + `configId` | Sparas per stil (`style_id`, `config_id`) och används i avstämningen |
| Namn och nummer | `addons` | Byggt hos oss, inte i JSON:en: se avsnittet Namn och nummer |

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
| Robins svar 3 december: avstängd uppladdning, `styleId`, kollektionen, gränserna och avstämningen mot katalogen | Byggt 3 december och provat mot låtsasservern (50 kontroller) och i webbläsaren |
| Provprodukten (steg 7) | Uppladdad avstängd 3 december: `kk-sundbyberg-ds-fb521faa9af2` / `3410010`, `styleId` `3410010200002`. Väntar på New Waves och tryckeriets besked om filerna |
| Skarpt läge, halsduken | Återstår: steg 8–9 |

`NWG_SEND` styr vad som får lämna oss. Osatt: bara hämtning. `dryrun`: också kontrollen hos New Wave, där inget
sparas. `1`: också uppladdning, avstängning och påslagning. På Railway är den osatt.

**Proven** körs utan att röra New Wave, utom det första:

| Skript | Vad |
| --- | --- |
| `scripts/nwg-dryrun.ts <id …>` | New Waves egen kontroll av en eller flera stilar. Sätter `NWG_SEND=dryrun` bara för sig självt |
| `scripts/nwg-mock.mjs` | En låtsasserver som svarar som New Wave gjorde i kontrollen |
| `scripts/nwg-uppladdning-prov.ts` | Hela vägen mot låtsasservern: kontroll, uppladdning avstängd, id:n, påslagning, avstängning, avstämning, gränserna, nya försök, fel (50 kontroller) |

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
  kön (`korBegarda`): två stilar åt gången, låsta medan de arbetas med, nya försök efter 2, 4 och 8 minuter
  vid nätfel och 5xx, och stopp med New Waves feltext när de säger nej. En sändning får högst fyra försök sammanlagt,
  också de som görs direkt i samma anrop; sedan står felet kvar på stilen och blir ett larm i appen.
- En uppladdning är alltid `dryRun` först och sedan det riktiga anropet, med samma filer.
- **En ny produkt laddas upp avstängd** (`"active": false`, skälet `ny` i tabellen) och blir säljbar först när den slås
  på. En produkt som redan ligger hos New Wave laddas upp med det läge vår tabell har, så att en ny uppladdning aldrig
  ändrar om den syns.
- **Produktens id sparas** (`style_id`, `config_id`). För en avstängd produkt är `items` tomt: då räknas id:t ur
  referensens `configId` om ett annat plagg under referensen redan har det, och annars frågas New Wave med en
  avstängning som inte ändrar något.
- **Gränserna hålls i klienten** (`lib/nwg/client.ts`), för alla anrop: högst två skrivande samtidigt och 100 i
  minuten, en bit under New Waves 120. Väntetiden i `Retry-After` sparas (`lib/nwg/paus.ts`, högst ett dygn)
  och gäller alla anrop, också efter en omstart. Högst en minut väntas ut i samma anrop; är den längre vilar kön.
- Det som redan är godkänt eller uppladdat med samma innehåll skickas inte igen. Innehållet jämförs med ett
  fingeravtryck av JSON:en och motivet – inte av PDF-filerna, som får en ny tidsstämpel vid varje bygge.
- En produkt som tas ur shoppen stängs av hos New Wave, och slås på igen om den publiceras på nytt. Det är det enda
  som sker utan begäran. En produkt som Craft stängt av för hand rörs inte.
- En begäran som blivit liggande ett dygn släpps, så att inget gammalt skickas när uppladdningen slås på – utom när den
  väntat för att New Wave bett oss vänta.
- Stilar byggda med en äldre version byggs om av kön. I produktionen tog det knappt tre minuter för 102 stilar.

**Avstämningen** (`stamAvKatalogen`, knappen "Stäm av mot katalogen" på integrationssidan) läser `GET
/catalog/products` och jämför med tabellen på `styleId`: en påslagen produkt ska finnas i katalogen och en avstängd
ska inte finnas där. Den pekar ut avstängda som syns, påslagna som saknas, produkter under våra klubbar som tabellen
inte känner, och uppladdade utan id. Bara läsning, så den går också med uppladdningen avstängd.

### Steg 6 – Crafts gränssnitt (klart, i produktion)

- Efter godkännandet i klubbkollektionen (steget Sociala medier): läget hos New Wave på en rad och knapparna
  "Kontrollera hos New Wave", "Ladda upp till New Wave", "Stäng av" och "Slå på". Uppladdningen bekräftas med ett
  klick till ("Nya produkter laddas upp avstängda och syns inte hos Intersport förrän de slås på"), och påslagningen
  likaså ("Produkterna blir säljbara hos Intersport direkt").
- En ny produkt står som "Uppladdad, inte påslagen" tills den slås på.
- Integrationssidan visar läget per produkt med New Waves feltext och `styleId`, samma knappar per produkt, en
  kollektions produkter med `?design=`, och knappen "Stäm av mot katalogen".
- Vilka knappar som finns avgör `NWG_SEND`. I produktionen, där den är osatt, syns bara läget.

Provat i webbläsaren mot låtsasservern 3 december: förberedd → uppladdad, inte påslagen → påslagen → avstämd.

### Steg 7 – En riktig provprodukt (kräver Christophers "kör")

Provprodukten laddas upp avstängd, så den syns aldrig för Intersport.

1. New Waves kontroll (`dryRun`) av provprodukten med den nya JSON:en (`active` och kollektionen).
2. En enda stil laddas upp med `"active": false`, från utvecklingsdatorn. Direkt efteråt hämtas `styleId`.
3. Vi ser att den inte finns i `GET /catalog/products`.
4. Robin får referensen, produktnumret och `styleId`. New Wave och tryckeriet tittar på tryckfilen och
   placeringsbilden.
5. Om Robin vill: produkten slås på en kort stund och läses tillbaka ur katalogen – rätt klubb, idrott och kollektion i
   trädet, alla storlekar, bilden på varje storlek – och stängs av igen.

**Klart när:** Robin har sagt att filerna håller. Det är den viktigaste milstolpen: först här vet vi att en riktig
order går att trycka.

**Gjort 3 december, på Christophers "kör":** punkt 1–3. Provprodukten är KK Sundbybergs t-shirt (UM T-Shirt Regular
Fit, `3410010`) i White, kollektionen "Kapselbåge", med tryck mitt på bröstet på 22 × 12,98 cm – tryckfilen helt i
vektor, produktbilden 1 600 × 1 600 i sRGB.

| | |
| --- | --- |
| Referens | `kk-sundbyberg-ds-fb521faa9af2` |
| Produktnummer | `3410010` |
| `styleId` / `configId` | `3410010200002` / `200002` |
| Trädet | `konstakning` → `kksundbyberg` → `dsfb521faa9af2` ("Kapselbåge") |
| Läge | Avstängd, aldrig påslagen. Syns inte i katalogen (kontrollerat direkt efteråt) |

Den laddades upp från utvecklingsdatorn, så raden finns i den lokala databasen och inte i produktionens. Designen
finns inte i produktionen, så produktionen kommer aldrig att röra referensen. Det som skickades och New Waves svar
ligger i `.data/nwg/prov-2026-12-03/`. Punkt 4–5 återstår: mejlet till Robin och beskedet om filerna.

### Steg 8 – Skarpt läge och skala

- Beslutet är inte tekniskt: vilken kollektion, vilka klubbar och vilken dag. `NWG_SEND=1` sätts på Railway först då.
- 10 klubbar, sedan 100, sedan resten. Tiden per stil mäts. Gränserna är kända: 2 skrivande anrop samtidigt och 120 i
  minuten. En ny stil är tre anrop (kontroll, uppladdning och ibland frågan om id:t), så 14 000 stilar tar ungefär sex
  timmar.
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
- Namn och nummer som `addons`, enligt avsnittet nedan.
- `docs/poc-flode.md` och `docs/drift.md` skrivs om. Hubbens variabler och scheman utgår.

### Namn och nummer

Hos oss är namn och nummer ett tillval per design, plagg och klubb (`lib/namn`): plats, typsnitt, storlek och färg, med
samma mått, hinder och kontrast som annat tryck. Tillvalet är av tills någon slår på det.

- Varje person i en order får en egen tryckfil i PDF med vektorer, och ordern ett blad med vem som får vad.
- Tillvalet ligger i en egen tabell (`namn_nummer_val`), inte i produktens underlag. Stilarnas JSON, filer och avtryck
  är därför desamma med och utan tillval, och inget laddas upp på nytt.
- `addons` är bara känt till namnet: vi har sett fältet i katalogens svar, men inte vad det innehåller. JSON:en har
  därför inget `addons`. När formen är känd läggs den till i `lib/nwg/mappning.ts`, från `produktensNamnval` i `lib/namn/val.ts`,
  och följer samma spärr som allt annat som skickas (`NWG_SEND`).

Det här behövs från New Wave: ett exempel på `data.addons`, var kundens namn och nummer kommer i deras order, vad
tillvalet kostar, och hur stort ett tryck på ryggen får vara. Vi räknar med högst 26 × 30 cm.

## 6. Frågorna till Robin

**Besvarade 2 december** (svaren står i avsnitt 2): 1 säljbar direkt, testbutik och avstängning · 2 `leagueId` och
`teamId` · 3 `technique` · 4 exempel på `data` · 5 flera tryck · 6 storlek per yta · 8 färger i tryckfilen ·
16 byte av hemlighet. Delvis: 9 (produktbilderna i sRGB; format och storlek inte nämnda) och 12 (halsduken kommer;
namnen på fransens färg inte nämnda).

**Besvarade 3 december** (svaren står i avsnitt 2): avstängd från början · bilderna per färg · inget anrop som listar
avstängda · `collectionId` och `collectionName` gäller · 9 produktbilden (JPEG i sRGB, 1 600 × 1 600) · 13 antal anrop.
Delvis: 10 (120-seriens mått kommer från produktdatan; New Wave återkommer).

**Till mejlet om provprodukten:**

- Får vi slå på provprodukten en kort stund när ni har tittat, för att läsa tillbaka den i katalogen?

**Kvar sedan förut, inget av dem stoppar provprodukten:**

7. Vilka av de 14 plaggen ska klubbkollektionen byggas på, och kommer fler (byxor, jackor)?
11. Marknadsmaterialet: är det produktbilderna, eller vill ni ha mer, och i så fall vart?
12. Halsduken: vilka namn på fransens färg godtas? (New Wave återkommer om halsduken.)
14. Katalogen har ett prisfält som är tomt på testprodukten. Fylls det i?
15. Kan vi läsa försäljningen per produkt?

## 7. Risker

| Risk | Hantering |
| --- | --- |
| Det vi laddar upp blir säljbart direkt, utan testmiljö | Allt nytt laddas upp avstängt och slås på för sig. `NWG_SEND` osatt i produktionen tills beslutet är fattat. `dryRun` alltid först. Uppladdning bara per kollektion, på begäran |
| En avstängd produkt syns inte i katalogen, och inget anrop listar dem | Vår tabell är sanningen om vad som är uppladdat och avstängt. Den säkerhetskopieras med databasen. Avstämningen visar om en avstängd ändå syns |
| Klubbens produkter hamnar under två noder | Id:n sparas per klubb vid första uppladdningen och återanvänds. Stavfelen i idrotterna är rättade före första uppladdningen |
| New Waves kontroll nekar något vi inte förutsett | Steg 4 före all annan kod som bygger på formatet |
| Tryckfilen håller inte i tryck | Tryckeriets besked på provprodukten (steg 7) före volym |
| Trycket ligger på en yta där det inte går att trycka | Steg 2, utöver bildgranskaren och våra egna uppmätta hinder |
| Färgerna i produktbilderna stämmer inte | Steg 3. Robin vill ha sRGB |
| 120-seriens mått är antagna | Fråga 10. Ett plagg ur serien är med i steg 4 |
| API:ets gränser stoppar tusentals uppladdningar | Gränserna hålls i klienten, 429 och 503 görs om. Skicka bara det som ändrats |
| Hemligheten läcker | Bara i lösenordshanteraren, `.env.local` och Railway. Aldrig i repot eller i chattar |

## 8. Först i tur

1. Mejlet till Robin om provprodukten: referensen, produktnumret och `styleId` (steg 7, punkt 4).
2. New Waves och tryckeriets besked om tryckfilen och placeringsbilden.
3. Beslut om första kollektionen och dagen (steg 8).
