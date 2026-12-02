# Produktplan: Next Wave som färdig tjänst mot New Waves Merch API

Skriven 1 december 2026. Bygger på Robins besked samma dag, på förslaget "Klubbagenter för 2 000 klubbar"
(5 oktober) och på en genomgång av koden. Detaljerna om API:et står i `docs/merch-api-plan.md`.

## Läget 1 december 2026

Spår 1 och det mesta av spår 2 är byggt och ligger i produktionen, med uppladdningen avstängd: vi hämtar från New
Wave men skickar inget. Provat i produktionen med `scripts/nwg-flode.mjs` (29 kontroller).

| Del | Läge |
| --- | --- |
| Sortimentet ur API:et, i katalogen och klubbkollektionen | Klart. 14 plagg, 1 212 varianter, egna foton per färg |
| Tryckytor och hinder per plagg, bildgranskning per färg | Klart. Ytorna för 120-serien är lånade och juniormåtten antagna |
| 3D-modeller och 3D-vy på produktsidan | Klart för alla 14 plagg |
| Tryckfil (PDF i exakt storlek, vektor), placeringsbild, produktbilder, JSON | Klart. Fältnamnen i JSON:en är delvis antagna (`lib/nwg/mappning.ts`) |
| Förberedda produkter på Crafts integrationssida, med paketet att ladda ner | Klart |
| Uppladdningen (`PUT /styles`) | Byggd men avstängd (`NWG_SEND`). Aldrig körd, inte ens med `dryRun`. JSON:en följer Robins exempel från 2 december |
| Kön för uppladdning i volym, och knappen i klubbkollektionen | Kvar |
| Klubbens sida med magisk länk, veckokörningen, chatten (spår 3) | Kvar. Materialet per produkt (3a) finns redan under Utskick |

Robin svarade 2 december (avsnitt 2 i `docs/merch-api-plan.md`). Nästa steg står i den planens avsnitt 5: den nya
hemligheten in, sedan en `dryRun` mot New Wave för en provprodukt.

## 1. Vad tjänsten är

Robin har dragit gränsen: vi designar och laddar upp färdiga produkter med tryckfiler och marknadsmaterial. New Wave
sköter priser, Intersports shoppar, ordrar och tryckeriet. Tjänsten blir därför fyra delar:

| Del | Vad den gör | Finns i dag |
| --- | --- | --- |
| **Sortimentet** | New Waves blankplagg hämtas ur API:et, med bilder, mått och tryckytor. Varje plagg får en 3D-modell | Platshållare. 3D-modeller görs för hand |
| **Kollektionen** | Craft gör en design, den blir varje klubbs egen och laddas upp till New Wave | Ja, fram till uppladdningen |
| **Klubben** | Varje klubb får sitt material (inlägg, bilder, nyhetsbrev, affisch), godkänner och delar | Två halvor som inte hänger ihop, se avsnitt 2 |
| **Agenten** | En körning i veckan per klubb: väljer tillfälle, tar fram produkt och material, mejlar klubben | Bara för en demoklubb |

## 2. Läget i koden

Koden har två generationer. Det avgör vad som är lättast.

| | Oktober (`lib/newwave/**`) | November (`lib/poc/**`) |
| --- | --- | --- |
| Innehåll | Veckokörningen, materialstudion, klubbagentens chatt, varumärkesläsning, klubbens regler, godkännanden | Klubbkollektionen, innehållsutkast per produkt, säsonger, roller |
| Klubbar | Hårdkodat till Åsa IF | Alla 4 920 i registret |
| Lagring | Filer på volymen, en egen kopia per webbläsare | Postgres |
| Utskick | Inget mejlas, inget publiceras | Utkast sparas, inget mejlas |

Det som saknas helt: konton för klubbar, schemalagda körningar, utskick, publicering i sociala medier och all kod
mot Tripo (`TRIPO_API_KEY` finns i `.env.local` men läses aldrig).

## 3. Lättaste vägen

1. **Bygg på novemberflödet och flytta över oktoberfunktionerna en i taget.** Skriv inte om något. Postgres, registret,
   rollerna och kön finns redan där.
2. **En kö för allt som är långsamt eller kan misslyckas:** synk mot New Wave, 3D-modeller, filbyggen, uppladdning,
   veckopaket, mejl. Mönstret finns i utkorgen (`lib/poc/hub/outbox.ts`): lås, nya försök, larm.
3. **Wordmarks före AI-motiv.** Wordmarken ger rätt resultat varje gång och behöver ingen granskning. De bär volymen.
   AI-motiven från veckokörningen blir ett tillval.
4. **Magisk länk i stället för lösenord.** Klubben loggar in från mejlet. Adresser finns för 1 422 klubbar.
5. **Dela först, publicera sedan.** Klubben får färdiga inlägg och delar dem från mobilen. Direkt publicering till
   Instagram och Facebook kräver Metas granskning och att varje klubb kopplar sitt konto. Det kommer i ett senare steg.
6. **Sluta äga det New Wave äger.** Ordrar, hubbkoppling, producentköer och priser blir demo eller tas bort.
7. **Använd det API:et ger.** Plaggets längd och tryckytan står i bilderna. Med dem räknas skala och placering ut,
   i stället för att ställas in för hand per plagg.

## 4. Tre spår

Spåren kan gå samtidigt. Spår 1 kräver inget svar från Robin.

### Spår 1 – Sortimentet och 3D (kan börja nu)

**Katalogen.** Klient mot API:et, tabellen `nwg_garments`, synk en gång per dygn och på knapp. Klubbkollektionen visar
New Waves plagg, färger och storlekar. (Fas 1 i `merch-api-plan.md`, 1–2 dagar.)

**3D genom Tripos API.** Alla 497 bilder är hämtade i originalstorlek (3000 × 4000) till `~/Desktop/NWG-blankplagg/`,
och de 14 plaggen i svart ligger i `~/Desktop/Tripo-underlag-NWG/`. Så här görs det med API:et i stället för för hand:

| Steg | Hur |
| --- | --- |
| 1. Underlag | Fram, vänster, bak och höger i svart. Tripo tar adresserna direkt, så inget behöver laddas upp |
| 2. Jobb | `POST https://openapi.tripo3d.ai/v3/generation/multiview-to-model` med `Authorization: Bearer <nyckel>`, `model: "v3.1-20260211"`, `inputs: [{front}, {left}, {back}, {right}]`, `texture` och `pbr` på, `face_limit` cirka 30 000 för webben, `compress: "geometry"` (samma komprimering som dagens modeller) |
| 3. Vänta | `GET /v3/tasks/{id}` tills `status` är `success`. Hämta `output.model_url` direkt, adressen kan sluta gälla efter några minuter |
| 4. Efterarbete | Vrid modellen så att framsidan pekar rätt (visaren kräver Y upp och framsidan mot +Z), och gör texturerna till WebP. Samma verktyg som dagens modeller är byggda med (glTF-Transform) |
| 5. Mått | Plaggets största mått räknas ur bildens måttlinje. Tryckets plats räknas ur ytan i bilden. Inget ställs in för hand |
| 6. Granskning | Fyra stillbilder per modell med ett provtryck, på ett blad. En modell visas först när Christopher godkänt den. Annars används fotot |
| 7. Lagring | Tabellen `nwg_models` och filen på volymen. Samma jobb körs av sig självt när ett nytt plagg dyker upp i API:et |

Det börjar som ett skript som körs från datorn (`scripts/nwg-modeller.ts`). När det fungerar anropas samma funktion
av servern.

- **Kostnad på Christophers nyckel:** 0,30 dollar per modell med textur, 0,40 med skarpare textur. Alla 14 plagg kostar
  alltså cirka 5 dollar. Påfyllning går från 1 dollar.
- **Inte kontrollerat:** att nyckeln i `.env.local` gäller för Tripos nya API (v3) och har pengar på sig, och hur lång
  tid ett jobb tar.
- **Känd svaghet 1:** PF-plaggens modeller blev skrynkliga och visas inte för kunder. Därför granskningen i steg 6.
- **Känd svaghet 2:** visaren kan bara färga mörka modeller, och vitt på en svart modell blir ljusgrått. Vitt är den
  vanligaste plaggfärgen. Antingen justeras färgningen i visaren, eller så görs en vit modell till per plagg.
- **Att rätta samtidigt:** klubbens länk släpper bara igenom modeller som heter `P000.glb`
  (`lib/newwave/clubLink.ts`). Nya modeller måste släppas igenom.

**Klart när:** klubbkollektionen visar New Waves plagg i foto och i 3D, och ett nytt plagg i API:et får bilder, mått
och modell utan handarbete.

### Spår 2 – Uppladdningen till New Wave (väntar delvis på Robin)

Faserna 2–5 i `merch-api-plan.md`: tryckfil och placeringsbild som PDF, produktbilder, kontroll med `dryRun`,
uppladdning med kö, Crafts gränssnitt och körning i volym. Cirka 8–12 arbetsdagar.

Robin har svarat på frågorna 1–6 (2 december). Plagget sätter ingen största storlek för trycket, så vårt brösttryck
håller. Kvar är fråga 7: vilka plagg kollektionen ska byggas på.

**Klart när:** en provprodukt ligger i New Waves katalog och tryckeriet har godkänt filerna, och Craft kan sedan
ladda upp för tio klubbar utan vår hjälp.

### Spår 3 – Från Crafts märke till klubbens inlägg (ändrat 1 december)

Christophers besked 1 december: **klubbarna har inget inlogg.** Allt görs från Crafts inloggning:

1. Craft laddar upp ett eget märke, gjort för en klubb.
2. Agenten läser märket (namn, märke, dekor, färger) och gör en liknande design för de klubbar Craft väljer.
3. Craft väljer plagg, ser varje klubbs produkter och godkänner.
4. Produkterna förbereds för New Wave, och inlägget till sociala medier skapas och mejlas till klubben.

Byggt 1 december: ingången "Ladda upp eget märke" i klubbkollektionen, läsningen (fanns sedan oktober under Designa),
vägen vidare till klubbkollektionen med designen och klubbarna förvalda, förberedelsen efter godkännandet (också som
kö på servern, `lib/nwg/ko.ts`), ytan vald per färg (`lib/nwg/val.ts`) och mejlet till klubben (`lib/poc/klubbmejl.ts`,
avstängt tills mejltjänsten är inställd och `KLUBBMEJL_SEND=1`). Provas med `scripts/nwg-eget-marke.mjs`.

**Stegen i klubbkollektionen (1 december, kväll).** Sidan är en guide med flikar, ett steg i taget
(`components/poc/craft/CollectionBuilder.tsx`, stegraden i `Stegrad.tsx`):

| Steg | Vad Craft gör |
|---|---|
| 1. Design | Väljer wordmarks (de egna först), en egen fil eller sparade designer – eller laddar upp ett wordmark, som efter Spara i uppladdningen eller designstudion kommer tillbaka hit, redan valt |
| 2. Produkter | Väljer plagg. Vid varje valt plagg: plaggets färg och tryckets plats, med ytan inritad på plaggets foto (framifrån, bakifrån eller från sidan för ärmen), ytans mått och var regeln kommer ifrån |
| 3. Klubbar | Söker och väljer klubbar |
| 4. Texter | Wordmarkets texter och fördelningen av flera designer |
| 5. Förhandsvisning | Ser varje klubbs produkter i stora bilder med bildgranskarens besked och kontrollen av texterna (klubbar där namnet blir för litet eller sporten står på två rader), kan vrida plagget i 3D, och godkänner |
| 6. Sociala medier | Egen sida (`/newwave/craft/klubbkollektion/sociala-medier?design=`): fotografierna, filmen till Stories och TikTok, produkterna i 3D, story, affisch och texter per klubb |

Flikraden fyller hela bredden med lika breda flikar. Förklarande text ligger bakom ett litet frågetecken
(`components/poc/craft/Info.tsx`) i stället för att stå på sidan: sidan visar bara det som behövs för att göra steget.
Klubbens mejl och paket får också plaggen i 3D (ritade på servern, `lib/nwg/trebild.ts`) och filmen
(`lib/poc/film.ts`). New Wave får fortfarande bara bilden på plagget med märket.

Fyra regler som gäller i guiden:

- **Bara klubbar med vektoriserat märke går att välja**, än så länge: de 2 811 vars märke är omritat som vektor och
  godkänt (`vector.k === "godkand"` i klubbregistret). Övriga visas gråa med texten "Ej vektoriserad logga ännu",
  i steget Klubbar och i klubbväljaren för eget märke.
- **Bara New Waves plagg går att välja**: de fjorton blankplaggen ur Merch API:et. Stickat (halsduken) och broderat
  (kepsen) är dolda i flödet tills vidare, inte borttagna (`lib/poc/urval.ts`, Christophers besked 1 december). De
  gamla platshållarplaggen har inga tryckytor och ingen bildgranskning och väljs ingenstans: också den guidade demon och
  säsongsförslagen använder New Waves plagg, och platshållarnas namn börjar inte längre med "Craft".
- **Ärmtryck (2 december).** Vänster ärm är en fjärde plats att välja, på New Waves egen yta (cirka 8–10 × 4–5 cm) i
  fotot från sidan. Bildgranskaren har en egen regel för ärmen: trycket ska ligga på ärmens släta tyg, inte över
  ärmsömmen, mudden eller in på bålen. Stoppas vänster ärm i en färg provas höger. Plagg utan foton från sidan
  (120-serien) har inget ärmtryck. Ett plagg har fortfarande ett enda tryck – bröst och ärm på samma plagg är inte byggt.
- **Storlekarna är kontrollerade mot New Waves data (2 december).** Ytornas mått räknades om ur rådata, oberoende av
  vår uträkning: de stämmer inom 0,15 cm för bröst och ärm, och bilderna ritar trycket i rätt skala inom några procent.
  Bröstmärket blir litet för att New Waves rekommenderade yta är liten (cirka 9 × 4,5 cm) och trycket hålls innanför
  den. Ytan är en rekommendation, ingen gräns.
- **Bröstmärkets tak (2 december).** Bredden och läget följer New Waves yta för vänster bröst (8–10 cm), och höjden får
  vara upp till 10 cm räknat från ytans överkant (`BROSTMARKE_HOJD_CM` i `lib/nwg/bas.ts`; juniorplaggen 7,5 cm). Ett
  märke som Hjälmen blir då 10,1 × 8,6 cm på en t-shirt i stället för 6,3 × 5,4. Måttet 10 cm är vårt, inte New Waves:
  deras API anger bara den rekommenderade ytan och säger att plagget inte sätter någon största storlek. Bildgranskaren
  ser den högre ytan i varje färg. Går den inte fri där – ett snöre eller en dragkedja kommer för nära – hålls märket
  inom New Waves egen lägre yta på samma sida (ytan `vanster-rek`), och först om inte heller den går flyttas det till
  höger bröst. Ett brett och lågt märke sitter alltså kvar på vänster bröst.
- **Tryckets plats följer plaggets ytor.** Vänster bröst och rygg är New Waves egna ytor ur API:et, med deras mått
  (cirka 9 × 4,5 cm och 22 × 7 cm; 120-serien lånar systerplaggens, eftersom API:et saknar mått för den). Mitt på
  bröstet är förvalet: API:et tillåter placeringen ("Chest") men ger ingen storlek för den, så måttet är vårt –
  högst 22 × 26 cm på alla plagg, bredden wordmarken är gjorda för (förut 28 × 32 cm, vilket fyllde hela framstycket
  på en t-shirt). Robin bekräftade 2 december att plagget inte sätter någon största storlek: New Waves ytor är
  rekommendationer, utom de som är märkta som gräns eller som ej tryckbara. Trycket blir aldrig större än ytan.
- **På en hoodie ligger brösttrycket under snörena.** Plagget trycks med snörena undanlagda, och i bilden hänger de
  ovanpå trycket. Snörena hänger olika i varje färgs foto, så de är uppletade i vart och ett
  (`nwg-modeller/snoren.mjs` → `lib/nwg/snoren.json`, bladen `snoren-N.jpg` i `~/Desktop/NWG-tryckytor`), och mockupen
  lägger tillbaka dem ovanpå trycket (`lib/newwave/inFront.ts`, samma metod som Gräsrot 360). I 3D-vyn får trycket hål
  där snörena sticker ut. Ett bröstmärke (vänster bröst) får fortfarande inte nudda ett snöre. Zip-hoodien har
  dragkedjan mitt på bröstet och ingen sådan yta.
- **Bildgranskaren ser varje plagg i sin färg innan något skapas** (`lib/nwg/val.ts`, `godkandaUtkast` i
  `lib/poc/build.ts`). Beskedet sparas i produktens specifikation (`review`): godkänd, flyttad till en annan yta,
  stoppad eller inte granskad. Stoppade och ogranskade produkter skapas inte – i klubbkollektionen, i shopparnas
  "lägg till produkt" och i säsongernas planerade publicering. Är en automatiskt vald färg stoppad provas de närmaste
  färgerna där trycket syns.

Det som stod här förut – klubbens sida med magisk länk, veckokörningen per klubb och chatten – utgår eller väntar:

### Tidigare tanke, sparad som referens

I den här ordningen, eftersom varje steg går att visa och använda för sig:

| Steg | Vad | Bygger på | Nytt |
| --- | --- | --- | --- |
| 3a. Material per produkt | När en produkt laddats upp får klubben ett paket: inlägg till Instagram och Facebook, story, text till nyhetsbrevet, A4-affisch med QR-kod, miljöbild | `lib/poc/content.ts` gör redan allt det här för alla klubbar | Paketet mejlas (Resend finns i projektet). Länken i inlägget går till klubbens shop hos Intersport, vilket kräver adressen från New Wave |
| 3b. Klubbens sida | En sida för mobilen: veckans material, knappen Dela, tidigare material | `/newwave/klubbar/[id]` fungerar redan för alla klubbar | Inloggning med magisk länk, tabeller för klubbkonton och sessioner i stället för en länk signerad med adminlösenordet |
| 3c. Klubbens profil | Färger, märke, ton och egna regler per klubb | Registret, varumärkesläsningen och regeltolkningen från oktober | Profilen byggs ur registret för alla klubbar och sparas i Postgres. Åsa IF tas bort ur koden |
| 3d. Veckokörningen | En gång i veckan per klubb: tillfälle ur kalendern, produkt ur wordmarken, material, mejl med Godkänn, Neka och Egen idé | Söndagskörningen och godkännandena från oktober, säsongerna från november | Schemat, kön, tak för antal modellanrop per klubb, och att godkännandet laddar upp till New Wave i stället för till demoshoppen |
| 3e. Chatten | Klubben ber agenten om ett inlägg efter en match eller en nyhet | Klubbagenten från oktober | Klubbens profil i stället för hårdkodade texter, sparad historik |
| 3f. Publicering | Inlägg läggs upp direkt i klubbens kanaler på vald tid | – | Koppling mot Meta eller en publiceringstjänst. Störst och osäkrast, därför sist |

**Klart när:** en klubb som aldrig varit i kontakt med oss får ett mejl, öppnar sin sida, ser sitt material och delar
ett inlägg, och en vecka senare kommer nästa paket av sig självt.

## 5. Beslut som är era

1. **Vem släpper en produkt?** Lättast: Craft laddar upp för många klubbar på en gång, och klubben godkänner bara
   materialet. I oktoberförslaget godkände klubben produkten först. Det går att lägga till i steg 3d.
2. **Dela eller publicera?** Planen börjar med Dela-knappen. Direkt publicering i klubbens kanaler är steg 3f.
3. **3D för alla 14 plagg nu?** Cirka 5 dollar. Ett prov på ett plagg först visar om kvaliteten håller.
4. **Demon och filmen** visar order, tryckeri och stickeri hos oss. Ska de ligga kvar tills de första riktiga
   produkterna är uppe, och sedan göras om?
5. **Juniorstorlekar** finns i New Waves sortiment men inte i vårt flöde. Ska de med från början?

## 6. Ordning och tid

Uppskattningar i arbetsdagar. De förutsätter Robins svar på frågorna 1–7 under första veckan.

| Vecka | Arbete |
| --- | --- |
| 49 (nu) | Frågorna till Robin. Katalogen från API:et. Prov med Tripo på ett plagg, sedan alla |
| 50 | Tryckfil, placeringsbild och produktbilder. Kontroll med `dryRun`. Provprodukten upp |
| 51 | Crafts gränssnitt för uppladdning. Körning i volym. Material mejlas till klubbarna (3a) |
| 52–1 | Klubbens sida med magisk länk (3b), klubbens profil (3c) |
| Januari | Veckokörningen med tio klubbar, sedan fler (3d). Chatten (3e). Därefter publicering (3f) |

Till 1 januari hinner spår 1, spår 2 och steg 3a–3b, om Robins svar kommer i tid. Veckokörningen och chatten kommer i
januari. Direkt publicering beror på Metas granskning och går inte att tidsätta än.

## 7. Det som tas bort eller blir demo

| Del | Vad händer |
| --- | --- |
| Ordrar, utkorg och inkorg mot hubben, lager (`lib/poc/orders.ts`, `lib/poc/hub/**`) | Bara demo. Kömönstret återanvänds |
| Producenternas köer och API | Bara demo |
| Demoshoppen i Intersports stil | Bara demo |
| Rensningen av kunduppgifter | Behövs inte. Vi får aldrig några kunduppgifter |
| Prisändring per shop | Tas bort. New Wave sätter priserna |
| Platshållarplaggen | Byts mot New Waves blankplagg |
| Åsa IF som hårdkodad klubb, kopian per webbläsare | Byts mot klubbprofil och konton i Postgres |

## 8. Risker utöver dem i `merch-api-plan.md`

| Risk | Hantering |
| --- | --- |
| 3D-modellerna håller inte kvaliteten | Granskning per modell. Fotot är alltid reserv, och det är New Waves eget |
| Modellanropen drar iväg i veckokörningen | Wordmarks som grund, tak per klubb och vecka, bildmodellen bara på begäran |
| Klubbarna öppnar inte mejlen | Mät öppningar och delningar från start. Craft ser vilka klubbar som är aktiva |
| Mejl till föreningsadresser hamnar i skräpposten | Egen avsändardomän med rätt inställningar hos Resend, och utskick i små omgångar först |
| Sortimentet eller tryckytan blir något annat än vi byggt för | Frågorna 6 och 7 till Robin. Wordmarken har redan en liten version |
| Klubbens konto hamnar hos fel person | Länken går bara till föreningens egen adress. Craft kan stänga ett konto |

## 9. Först i tur

1. Frågorna 1–7 till Robin.
2. Katalogen från API:et (spår 1).
3. Ett Tripo-prov på ett plagg, när Christopher sagt ja till kostnaden.
