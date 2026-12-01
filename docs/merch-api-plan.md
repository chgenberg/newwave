# Plan: koppla Next Wave till New Waves Merch API

Den här planen gäller kopplingen mot API:et. Hela tjänsten – sortiment och 3D, uppladdning, klubbens material och
agenten – står i `docs/produktplan.md`.

Skriven 1 december 2026, efter Robins två besked samma dag (API-beskrivningen och ansvarsfördelningen). Planen bygger
på hans mejl och på hur koden ser ut i dag. API:et har ingen öppen teknisk beskrivning (kontrollerat: ingen
OpenAPI-fil på `merch.gateway.nwg.se`), så allt som inte står i mejlet är antaganden tills vi provat med `dryRun`
eller fått svar. Antagandena är utmärkta.

## 1. Vad som har ändrats

Robin har flyttat gränsen. Vi gör design och laddar upp färdiga produkter. New Wave äger allt efter det.

| | Vi | New Wave |
| --- | --- | --- |
| Design per klubb, tryckfiler, placeringsbilder, produktbilder, marknadsmaterial | ✔ | |
| Produkten in i New Waves katalog (`PUT /styles`) | ✔ | |
| Priser | | ✔ |
| Intersports shoppar, ordrar och betalning | | ✔ |
| Tryckjobb till tryckeriet och stickeriet, med våra filer | | ✔ |
| Kontakt med tryckeriet och stickeriet | | ✔ |

Följden för det vi har byggt:

| Del | Läge efter beskedet |
| --- | --- |
| Klubbregistret, ordmallarna, varianterna, fördelningen, färgvalet efter kontrast | Används som det är. Det är kärnan i vår leverans |
| Tryckfilerna (`lib/newwave/printFiles.ts`) | Görs om till PDF i exakt tryckstorlek. Motiven och måtten finns, formatet är fel |
| Katalogen (`lib/poc/catalog.ts`) | Platshållarna byts mot blankplaggen ur `GET /garments` |
| Mockuperna | Ritas på New Waves egna produktbilder, i rätt skala med bildens mått |
| Publiceringen (`POST /api/v1/craft/designs/{id}/publish`) | Får ett steg till: uppladdning till New Wave, med kontroll först |
| Halsdukens stickfil (BMP 240 × 1 210, 8 bitar, hel palett på 256 platser) | Stämmer redan med Robins krav. Väntar på att halsduken läggs upp som blankplagg |
| Utskick, säsonger, miljöbilder | Används som de är. Det är vårt marknadsmaterial till klubbarna |
| Ordrarna, utkorgen och inkorgen mot hubben, lagret (`lib/poc/orders.ts`, `lib/poc/hub/**`) | Behövs inte i produktionen. Mönstret i utkorgen (lås, nya försök, larm) återanvänds för uppladdningen |
| Producenternas köer och API (`/producent`, `/api/v1/producers`) | Behövs inte i produktionen |
| Demoshoppen i Intersports stil (`/intersport/[clubId]`) | Bara demo |
| Rensningen av kunduppgifter (`lib/poc/privacy.ts`) | Behövs inte: vi får aldrig några kunduppgifter |

## 2. API:et som vi har förstått det

| | |
| --- | --- |
| Token | `POST https://id.gateway.nwg.se/connect/token` med `grant_type=client_credentials`, `client_id=nextwave-merch`, hemligheten och `scope=merch`. Tjänsten tar hemligheten som Basic eller i kroppen (kontrollerat i dess öppna beskrivning) |
| Adress | `https://merch.gateway.nwg.se`, alla anrop med `Authorization: Bearer <token>`. Utan token svarar `/garments` 401 (kontrollerat) |
| Butik | `nextwave` |
| Blankplagg | `GET /garments?page=&pageSize=` (högst 100) och `productNumber=`. Per SKU: `sku` (produktnummer-färg-storlek), `gtin`, `productNumber`, `name`, `color`, `size`, `applicationAreas`, `images` med `measurement` och `areas` |
| Ladda upp | `PUT /styles/{referens}/{produktnummer}`, `multipart/form-data`: JSON i fältet `data`, filerna bredvid. Samma referens igen uppdaterar. `?dryRun=true` kontrollerar utan att spara |
| Läsa | `GET /catalog/products?shop=nextwave`. Testprodukten `test-intersport-1` ska lämnas i fred |

Reglerna för filerna:

- **Tryckfil:** PDF där sidan är trycket i skala 1:1, högst 1 mm avvikelse, ingen utfallande kant, transparent bakgrund.
  `widthCm` och `heightCm` ska stämma med sidan. Varje färg på produkten ska ha minst ett tryck.
- **Placeringsbild:** PDF som visar plagget med trycket och var det sitter. En per färg. Positionen står inte i JSON:en,
  så bilden är det tryckeriet går efter.
- **Produktbilder:** per SKU, filnamnen slutar på `_front`, `_back`, `_left` eller `_right`.
- **Storlek:** högst 90 MB per anrop, alla filer tillsammans.
- **Halsduken:** stickfilen som tryck med `technique: "Knit"`, en per färgvariant, ingen placeringsbild, och `color` är
  fransens färg.

### Det vi såg i de riktiga svaren (1 december)

Hemligheten ligger på Railway och i `.env.local` (`NWG_CLIENT_SECRET`). Token, `GET /garments` (alla 13 sidor) och
`GET /catalog/products?shop=nextwave` är hämtade, bara läsning. Svaren ligger i `.data/nwg/prov-2026-12-01/`.

- **Token:** gäller i en timme, `scope` är `merch`.
- **Sortimentet:** 14 produktnummer och 1 212 SKU:er. Inget av plaggen är ett Craft-plagg.

  | Serie | Plagg | Färger | Storlekar |
  | --- | --- | --- | --- |
  | 120-serien | Tee Unisex 160 gsm och 180 gsm, Tee Junior 160 gsm och 180 gsm, Sweatshirt Unisex, Hoodie Unisex | 4: White, Navy, Grey Melange, Black | XXS–5XL, junior 90/100–150/160 |
  | UM-serien (ekologisk bomull) | T-Shirt, Polo, Crewneck, Hoodie och Full Zip Hoodie i Regular Fit; T-Shirt, Crewneck och Hoodie i Loose Fit | 18 i Regular Fit, 5–6 i Loose Fit | XXS–5XL, Loose Fit till 3XL |

  Joggingbyxor, softshelljacka och halsduk finns inte. Juniorstorlekar finns, vilket vårt flöde saknar i dag.
- **Fälten:** `color` och `size` är `{ code, name }`. `images` har `angle` (`front`, `back`, `left`, `right`, ibland
  `closeup1`), `url`, `measurement` (`x`, `y`, `x2`, `y2`, `lengthCm`) och `areas` (`type`, `x`, `y`, `width`,
  `height`). Ytans typ stavas `preffered` i API:et.
- **Ytorna:** alla plagg har `Back`, `Chest`, `LeftChest`, `RightChest`, `LeftArm` och `RightArm`. Flera har också
  `LeftSide`, `RightSide`, `Top`, `Bottom` och `OtherPlacement`.
- **Måtten:** `measurement` är plaggets längd (75,5 eller 76 cm). Bara UM-serien har mått och ytor. 120-serien har
  bilder men varken mått eller yta.
- **Den rekommenderade ytan är liten:** vänster bröst cirka 9–10 × 4 cm, övre ryggen cirka 21–23 × 6–10 cm, ärmen
  cirka 8–10 × 4 cm. Det finns ingen yta för ett stort tryck mitt på bröstet, som är det våra ordmallar är gjorda för
  (22 cm brett). Fråga 6.
- **Bilderna:** 750 × 1 000 bildpunkter, förhandsbilder på 15–30 kB. De räcker för placeringsbilden men är små som
  produktbilder. Fråga 9.
- **Katalogen:** SKU:n blir `<produktnummer><configId>-<färg>-<storlek>`, till exempel `3410010200001-100-5`. Svaret har
  `hierarchy.league`, `hierarchy.club`, `collection`, `shops`, `addons`, `images` och `price` (tomt på testprodukten).
- **Småfel i deras data:** åtta SKU:er av `3410020` i färg 100 saknar färgens namn. Koden måste tåla det.

## 3. Så översätts vår modell

| Hos oss | I API:et | Kommentar |
| --- | --- | --- |
| Plagg i katalogen | Blankplaggets produktnummer, t.ex. `3410010` | Våra platshållare (`craft-t-shirt` …) försvinner |
| Plaggets färg och storlekar | SKU:erna `produktnummer-färg-storlek` | Färgvalet efter kontrast väljer redan bland katalogens färger när de finns |
| Klubbprodukt: design × klubb × plagg × variant | En stil: referens × produktnummer | Referensen är designen för klubben, densamma för alla plagg |
| Klubben | `teamId` och `teamName` | Id får bara ha bokstäver och siffror. Våra id utan bindestreck är fortfarande unika för alla 4 920 klubbar (kontrollerat) |
| – | `leagueId` och `leagueName` | Vi vet inte vad en liga är för en breddklubb. Fråga 2 |
| Kollektionen eller säsongen | `collectionId` och `collectionName` | Valfritt. Passar våra säsonger |
| Tryckmetoden (`transfer`, `screentryck`) | `technique` | Vi känner bara värdet `Knit`. Fråga 3 |
| Tryckytan (Bilaga 2, uppmätt i mm) | `applicationAreas` och `areas` i bilderna | New Waves ytor ersätter våra uppmätta |
| Priset | – | Skickas inte. Prisändringen per shop i Crafts vy tas bort |
| Namn och nummer | `addons` | Senare, se fas 7 |

Förslag på referens: `<klubbens id>-<designens id>` och variantens nyckel sist när den finns, till exempel
`linghems-sportklubb-d41c9a-smeknamn`. Tillåtna tecken och längd (högst 100) kontrolleras i koden innan något skickas.

## 4. Det som saknas i koden

1. **En klient mot API:et.** Token med mellanlagring tills den går ut, anrop med tidsgräns och nya försök, sidhämtning.
2. **Blankplaggen som katalog.** I dag: platshållare, eller hubbens produkter i en fil på volymen. Nytt: en tabell i
   Postgres som fylls från `GET /garments`. Det tar också bort beroendet av en enda serverinstans.
3. **Tryckfiler som PDF.** I dag görs PNG i 300 dpi, filmer för screentryck och ordmallens original som SVG. Repot har
   inget PDF-bibliotek; `lib/pdf.ts` gör bara A4 genom Chromium. Ordmallarna är redan vektor (bokstäverna är banor), så
   de kan bli vektor-PDF. Uppladdade bilder blir PDF med bilden inbäddad, med genomskinlighet.
4. **Placeringsbild som PDF.** Finns inte. Görs av New Waves produktbild, måttlinjen och tryckets yta.
5. **Produktbilder på New Waves foton.** I dag ritas mockuperna på våra egna foton med handinställda ytor
   (`lib/newwave/printSurface.ts`). Med `measurement` och `areas` räknas ytan ut i stället.
6. **Uppladdningen.** Bygga `data`, köra `dryRun`, skicka, spara svaret och felen per stil, försöka igen, larma.
7. **Läget i Crafts gränssnitt.** Vad som är kontrollerat, uppladdat eller fel, med New Waves felmeddelande.

## 5. Faserna

Tiderna är uppskattningar i arbetsdagar och förutsätter att Robins svar inte ändrar bilden.

### Fas 0 – Åtkomst (klar 1 december)

- Hemligheten är inlagd av Christopher på Railway (utan ny driftsättning) och i `content-machine/.env.local`, som
  `NWG_CLIENT_SECRET`. Den hamnade i klartext i en chatt samma dag: be Robin om en ny när det passar, och lägg in den
  på samma sätt.
- Övriga variabler får standardvärden i koden och behöver bara sättas om något ändras: `NWG_TOKEN_URL`,
  `NWG_MERCH_URL`, `NWG_CLIENT_ID`, `NWG_SCOPE`, `NWG_SHOP_ID`.
- Token, blankplaggen och katalogen är lästa. Resultatet står i avsnitt 2.

**Återstår:** prova ett läsande anrop från produktionsservern, eftersom API:et ligger bakom ett skydd som kan stoppa
serveranrop. Från utvecklingsdatorn går det bra.

### Fas 1 – Klienten och katalogen (1–2 dagar)

- Ny mapp `lib/nwg/`: `config.ts`, `token.ts`, `client.ts`, `types.ts` (zod-scheman efter de riktiga svaren).
- Tabellen `nwg_garments` och en synk: på knapp i Crafts integrationssida och en gång per dygn.
- Katalogen läser blankplaggen: ett plagg per produktnummer, med färger, storlekar, bilder och ytor.
  Platshållarna ligger kvar bakom en variabel, så att demon fungerar tills bytet är gjort.
- Ytorna: `applicationAreas` översätts till våra zoner (bröst, rygg, ärm), och ytans mått i cm räknas ur `areas` och
  `measurement`.

**Klart när:** klubbkollektionen visar New Waves riktiga plagg, färger och storlekar, och förhandsvisningen ritas på
deras bilder.

### Fas 2 – Filerna (3–4 dagar)

- **Tryckfilen:** `lib/nwg/printPdf.ts`. Ordmallens SVG, eller den uppladdade bilden, läggs på en sida som är exakt
  tryckets bredd och höjd, utan bakgrund. Förstahandsvalet är Chromium, som redan finns i bygget, med en webbläsare
  som hålls öppen mellan filerna. Går det för långsamt i fas 5 byts det mot ett PDF-bibliotek.
- **Kontrollen före uppladdning:** sidans mått mot `widthCm` och `heightCm` (högst 1 mm), att bakgrunden är
  genomskinlig, att filerna tillsammans är under 90 MB. En fil som inte klarar kontrollen skickas aldrig.
- **Placeringsbilden:** `lib/nwg/placementPdf.ts`. Plaggets framsida eller baksida med trycket i rätt skala, måtten
  utskrivna (bredd, höjd, avstånd från halskanten, centrerat eller sida). En per färg.
- **Produktbilderna:** trycket ritat på New Waves foto per sida. Sidor utan tryck skickas som de är, om de krävs.

**Klart när:** en t-shirt för en klubb ger en tryck-PDF, en placerings-PDF och produktbilder som klarar vår egen
kontroll och som vi har tittat på i 100 % storlek.

### Fas 3 – Uppladdningen (2–3 dagar)

- `lib/nwg/style.ts` bygger `data` ur klubbproduktens specifikation: butik, klubb, SKU:er, tryck, placering.
- Tabellen `nwg_styles`, en rad per referens och produktnummer: läge (`väntar`, `kontrollerad`, `uppladdad`, `fel`),
  New Waves svar, felen med fältnamn, när, och ett fingeravtryck av innehållet så att oförändrade stilar inte skickas om.
- Kön byggs som utkorgen i `lib/poc/hub/outbox.ts`: en post låses av den som arbetar med den, nya försök vid nätfel
  och 5xx, stopp och larm vid fel som inte blir bättre av nya försök.
- **Alltid `dryRun` först.** En stil laddas bara upp på riktigt när kontrollen gått igenom.
- Avstämning: `GET /catalog/products?shop=nextwave` jämförs med `nwg_styles`.

**Klart när:** en provprodukt, tydligt märkt som prov och avtalad med Robin, ligger i New Waves katalog, och Robin
har bekräftat att tryckeriet kan använda filerna. Det här är den viktigaste milstolpen: först här vet vi att formatet
håller.

### Fas 4 – Crafts gränssnitt (2–3 dagar)

- Klubbkollektionens sista steg blir "Kontrollera" och sedan "Skicka till New Wave", med förlopp.
- Per klubb och plagg: kontrollerad, uppladdad eller fel. Felet visas med New Waves egen text.
- Integrationssidan visar Merch API:et i stället för hubben: token, senaste synk, antal uppladdade och fel.
- Shoppar visar det som ligger i New Waves katalog. Prisändringen tas bort.
- Ta bort en produkt: beror på svaret på fråga 1.

**Klart när:** Craft kan gå från design till uppladdade produkter för tio klubbar utan vår hjälp.

### Fas 5 – Skala (1–2 dagar, plus körtid)

- 10 klubbar, sedan 100, sedan resten. Mät tid per stil och hur många anrop API:et tål.
- Körningen ska gå att avbryta och fortsätta, och bara skicka det som ändrats.
- Storleksordningen: 4 920 klubbar × 5 plagg är cirka 25 000 stilar för en enda design.

**Klart när:** en hel körning är genomförd och avstämd mot `GET /catalog/products`, utan fel som ingen har sett.

### Fas 6 – Halsduken (när den finns som blankplagg)

- Stickfilen skickas som tryck med `technique: "Knit"`. Filen uppfyller redan måtten och paletten.
- Kontrollera att inget recept ger fler än 7 färger.
- Fransens färg: stickordern har redan fransens garn. Det behövs ett namn per garn ("Vit", "Svart" …). Fråga 12.

### Fas 7 – Efteråt

- Namn och nummer som `addons`.
- Demoflödet: bestäm om stegen efter publiceringen (order, tryckeri, stickeri) ska ligga kvar som demo, märkas som
  "så går det sedan hos New Wave" eller tas bort. Flödesfilmen visar dem i dag.
- `docs/poc-flode.md` och `docs/drift.md` skrivs om. Hubbens variabler och scheman utgår.

## 6. Frågor till Robin

**Behöver svar innan vi laddar upp något på riktigt:**

1. Blir en uppladdad produkt säljbar hos Intersport direkt? Finns en testbutik eller ett sätt att ladda upp utan att
   den syns? Hur tar vi bort eller stänger av en produkt?
2. Vad ska `leagueId` och `teamId` vara för en breddklubb? Ska de vara Intersports egna id, och finns i så fall en
   lista? Annars föreslår vi vårt klubb-id utan bindestreck.
3. Vilka värden kan `technique` ha, utöver `Knit`?
4. Finns ett exempel på `data` för en hel produkt, eller en teknisk beskrivning av API:et? Särskilt hur `skus`,
   `prints` och `placements` anges per färg.
5. Kan ett plagg ha flera tryck (bröst och ärm), och hur anges då vilken yta varje tryck hör till?
6. Hur stort får ett tryck vara på varje yta? Bilderna visar bara en liten rekommenderad yta (vänster bröst cirka
   10 × 4 cm, övre ryggen cirka 21 × 6 cm). Våra designer är gjorda för ett tryck på cirka 22 cm mitt på bröstet. Går
   det, eller är tanken små tryck? Ytorna skiljer sig också mellan färgerna på samma plagg (höjden 3–6 cm), så de
   verkar vara ritade för hand per foto. Vilket mått gäller?
7. Vilka av de 14 plaggen ska klubbkollektionen byggas på, och kommer fler (byxor, jackor)? Plaggen är omärkta, och
   det är meningen: Craft står bakom, men det är aldrig Craft-plagg.

**Kan vänta tills första provprodukten är uppe:**

8. Färger i tryckfilen: går RGB bra, eller vill tryckeriet ha CMYK eller dekorfärger? Är `color` bara upplysning?
9. Produktbilden: vi skickar en enda bild per produkt, plagget med trycket (inga 3D-bilder och inga fotografier).
   Vilket format och vilken storlek vill ni ha?
10. 120-serien saknar mått och yta i bilderna. Kommer de, eller ska vi mäta själva?
11. Marknadsmaterialet: är det produktbilderna, eller vill ni ha mer (miljöbilder, texter) och i så fall vart?
12. Halsduken: när läggs den upp, och vilka namn på fransens färg godtas?
13. Hur många anrop tål API:et? Vi kommer att ladda upp tusentals produkter. Behöver vår server släppas igenom i ert
    skydd framför API:et?
14. Katalogen har ett prisfält som är tomt på testprodukten. Fylls det i, så att vårt material till klubbarna visar
    rätt pris?
15. Kan vi läsa försäljningen per produkt, till Crafts insikter och till klubbarna?
16. Hur byter vi hemlighet?

## 7. Risker

| Risk | Hantering |
| --- | --- |
| Det vi laddar upp blir säljbart direkt, utan testmiljö | `dryRun` alltid först, en avtalad provprodukt, inget i volym före Robins besked |
| Fel klubb-id ger produkten i fel shop | Fråga 2 före första uppladdningen. Avstämning mot katalogen efter varje körning |
| PDF:en håller inte måtten eller tappar genomskinligheten | Egen kontroll före varje uppladdning, och tryckeriets bekräftelse på provprodukten |
| Färgerna blir fel i tryck | Fråga 8. Provtryck innan volym |
| API:ets skydd stoppar anrop från Railway | Prova tidigt från produktionsservern med ett läsande anrop. Fråga 13 |
| Tusentals uppladdningar tar för lång tid | Mät i fas 5. Skicka bara det som ändrats |
| Ytorna i API:et skiljer sig från Bilaga 2 | Tryckets storlek räknas om per plagg i fas 1 och granskas i förhandsvisningen |
| Våra designer är för stora för de rekommenderade ytorna | Fråga 6 före fas 2. Blir svaret små tryck används ordmallarnas lilla version, som redan finns för tryck upp till 10 cm |
| Sortimentet är ett annat än det vi har visat (inga Craft-plagg, inga byxor eller jackor) | Fråga 7. Demon och klubbkollektionen använder New Waves plagg sedan 1 december; filmen görs om |
| Hemligheten läcker | Bara i lösenordshanteraren, `.env.local` och Railway. Aldrig i repot eller i chattar |

## 8. Först i tur

1. Frågorna 1–7 går till Robin.
2. Fas 1 börjar: klienten och katalogen, på de riktiga svaren.
3. Ett läsande anrop provas från produktionsservern.
