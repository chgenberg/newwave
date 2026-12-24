# Drift: Next Wave Commerce Hub i produktion

För den som sköter driften: Christopher och New Waves IT. Hur flödet hänger ihop står i `docs/poc-flode.md`, och
hubbens API i `docs/hubb-api.yaml` (också på `/api/v1/hub/openapi`). Här står det som behövs för att köra det:
miljövariablerna, scheman, säkerhetskopior, testmiljö, larm, loggar, vad som händer när hubben inte svarar, hur
personuppgifterna tas bort och en checklista för skarp start.

## Var allt körs

| Del | Var |
| --- | --- |
| Sajten och API:erna | Railway, projektet "Newwave", miljön `production`. En tjänst byggd från `Dockerfile` (Next.js 16, Node 20). Adress: `https://www.nextwaveproduction.se` |
| Databasen | Postgres-tjänsten i samma Railway-projekt. Appen når den med `DATABASE_URL`. Tabellerna skapas av koden själv vid första anropet, så inget migreringssteg behövs |
| Filerna | Volymen på `/app/.data`: designer, mockuper, miljöbilder, varumärkespaket, klubbmärken i hög upplösning och annat som sajten gjort. Klubbregistret följer med bygget (`registry/clubs`) |
| Koden | GitHub-repot `chgenberg/newwave`. Push till `main` bygger och driftsätter (fem till åtta minuter) |

Efter en push skriver Railway en status på commiten:
`gh api repos/chgenberg/newwave/commits/<sha>/status --jq '.statuses[0] | "\(.state) – \(.description)"'` ger först
`pending` och sedan `success`.

## Miljövariabler

Sätts på appens tjänst i Railway (Variables). En ändrad variabel gäller efter omstart, som Railway gör själv när
variablerna sparas. Hemligheter görs långa och slumpade, till exempel med `openssl rand -base64 32`, och skrivs aldrig
i koden, i ärenden eller i chattar. Variabler i fetstil måste vara satta i produktion: utan dem är den delen avstängd
(koden har inga demovärden i produktion).

### Grunden

| Variabel | Vad |
| --- | --- |
| **`DATABASE_URL`** | Postgres. Sätts som referens till databastjänsten: `${{Postgres.DATABASE_URL}}` |
| `NODE_ENV` | `production` – sätts redan av `Dockerfile` |
| `PORT` | Sätts av Railway |
| `DEMO_PASSWORD` | Lösenord framför hela sajten. Utan den är sajten öppen. Flödets API:er (ordrar, producenter, katalog, hubben, scheman) är undantagna och kontrollerar själva nyckel eller inloggning, se `OPEN` i `lib/access.ts` |
| `ADMIN_PASSWORD` | Eget lösenord till besöksstatistiken (`/newwave/besok`) |

### Inloggning och nycklar i flödet

| Variabel | Vad |
| --- | --- |
| **`CRAFT_PASSWORD`**, **`STICKERI_PASSWORD`**, **`TRYCKERI_PASSWORD`** | Lösenorden för Crafts, stickeriets och tryckeriets inloggning (`/logga-in`) |
| **`POC_SESSION_SECRET`** | Signerar inloggningens cookie och fillänkarna till hubben. Byts den loggas alla ut och redan skickade fillänkar slutar gälla |
| **`PRODUCER_KEY_STICKERI`**, **`PRODUCER_KEY_TRYCKERI`** | Producenternas API-nycklar (`x-api-key`) till `/api/v1/producers/{stickeri,tryckeri}/…` |
| **`INTERSPORT_API_KEY`** | Butikens nyckel till `POST /api/v1/orders` och `POST /api/v1/orders/lookup` |
| **`CRAFT_SEASON_KEY`** | Schemats nyckel för säsongsplanerna (`POST /api/v1/craft/sasong/kor`) |
| **`POC_RENSA_KEY`** | Schemats nyckel för rensningen av personuppgifter (`POST /api/v1/poc/rensa`) |
| `POC_KUNDUPPGIFTER_MANADER` | Hur många månader kundens uppgifter sparas efter att ordern skickats eller avbrutits. Standard `12` |

### Personliga konton och den första administratören

| Variabel | Vad |
| --- | --- |
| `KONTON=pa` | Bara personliga konton gäller för personalen: Crafts gemensamma lösenord (`CRAFT_PASSWORD`) slutar fungera. Utan den fungerar båda. Stickeriet och tryckeriet loggar in som förut |
| `KONTO_SECRET` | Signerar kontonas kaka. Utan den härleds nyckeln ur databasens adress; byts den loggas alla ut |
| `FORSTA_ADMIN` | Den första administratören i ett bolag: en eller flera `e-post:bolag` med komma emellan, till exempel `namn@bolaget.se:craft`. Bolagen heter `craft` och `merch-mechanics` |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` | Inloggningen med Microsoft. Svarsadressen är `/konto/entra/svar` |
| `RESEND_API_KEY`, `NW_MAIL_FROM` | Mejlen med inloggningslänkar, inbjudningar och besked om ordrar. Utan dem går inga mejl ut |

Så tas kontona i drift:

1. Se till att någon kan logga in: med Microsoft (`ENTRA_*`) eller med en länk i mejlet (`RESEND_API_KEY`, `NW_MAIL_FROM`).
   Finns inget av dem än skriver `scripts/konto-lank.ts namn@bolaget.se` ut en inloggningslänk i tjänstens skal.
2. Sätt `FORSTA_ADMIN` till adressen som ska bli administratör, och låt personen logga in på `/konto/logga-in`. Den får
   rollen Administratör i bolaget, bara om bolaget då saknar en aktiv administratör och bara en gång per adress. Det
   står i händelseloggen (`forsta_admin`).
3. Bjud in resten på sidan Användare: rollen, och vid behov rättigheterna för den enskilda personen.
4. Ta bort `FORSTA_ADMIN`, och sätt `KONTON=pa` när alla har sina konton. Går något fel tas `KONTON` bort igen; då gäller
   Crafts lösenord som förut.

Den som har rollen Säljare, Partner eller Klubb når bara portalen (`/portal`) och sina egna klubbar. Andra sidor leder
dit och andra API:er svarar 403 (`proxy.ts`), utom för den som också har demots lösenord.

### Kopplingen mot New Waves hubb

| Variabel | Vad |
| --- | --- |
| **`HUB_MODE`** | `http` mot den riktiga hubben. `simulerad` (standard) svarar själv och ska bara användas i test. Ett okänt värde räknas som `http` och fallerar stängt |
| **`HUB_API_URL`**, **`HUB_API_KEY`** | Hubbens adress (https, utan avslutande snedstreck) och nyckel |
| `HUB_AUTH_HEADER` | Rubriken som bär nyckeln. Standard `Authorization` med `Bearer <nyckel>`; ett annat namn skickar nyckeln som den är |
| **`HUB_WEBHOOK_SECRET`** | Hemligheten för signaturen (HMAC-SHA256) på hubbens händelser till `POST /api/v1/hub/webhook` |
| **`HUB_CRON_KEY`** | Schemats nyckel för utkorgen och hämtningen (`POST /api/v1/hub/kor`) |
| `HUB_PULL` | `1`: vi hämtar lager och produkter från hubben själva, om hubben inte skickar händelser |
| `HUB_FILE_TTL_H` | Hur många timmar fillänkarna till hubben gäller. Standard `336` (två veckor), högst 90 dygn |
| `PUBLIC_BASE_URL` | Sajtens adress i länkarna till hubben. Standard `https://www.nextwaveproduction.se`; i testmiljön testmiljöns adress |
| **`ALERT_WEBHOOK_URL`** | Larmen, t.ex. en Slack-webhook. Utan den skrivs larmen bara i loggen |

Med `HUB_MODE=http` och en saknad eller ogiltig adress eller nyckel skickas ingenting: ordrarna väntar i utkorgen och
ett larm går. Det faller aldrig tillbaka på simuleringen. Vad som saknas syns på Crafts integrationssida, utan
nycklarnas värden.

### Demoläget

Knappen "Demo" finns uppe till höger på halsduksagentens sida och i Crafts sidhuvud. Flödena är desamma som annars –
samma steg, samma anrop, samma laddningsrutor – men det som tar tid är förberett.

- **Halsduksagenten** (`lib/scarfDemoMinne.ts`, `components/scarfDemolage.ts`): med Demo påslaget skickar sidan raden
  `x-nw-demo: 1` med varje anrop, och servern svarar ur minnet i stället för att fråga modellerna. Första gången ett
  steg körs i demoläget sparas svaret på volymen (`.data/halsduk/demominne/`); nästa gång spelas det upp på någon
  sekund. Det gäller signalerna, förslagen, stickningen, granskningen, materialet och kortens fyra fotografier – för
  den klubb och de önskemål som kördes. **En klubb förbereds alltså genom att köra den en gång med Demo på.** Svar där
  en modell inte hann svara sparas inte. Stickfilerna packas alltid på nytt.
- **Klubbkollektionen** (`lib/poc/demolage.ts`): Demo öppnar flödet på första steget med valen ifyllda – wordmarket
  Hjälmen, t-shirt och hoodie, och fyra klubbar med godkänt märke. Kollektionen som skapas märks som demo
  (`source.demo` på designen). Då återanvänds klubbarnas fotografier från förra gången samma klubb fick samma plagg med
  samma tryck (`ateranvandFoto` i `lib/poc/content.ts`, kolumnen `nyckel` i fototabellerna), utan anrop till
  bildmodellen och utan att räknas mot timmens gräns. Filmerna följer med av sig själva, eftersom de sparas efter sitt
  innehåll. En demokollektion i taget: när en ny skapas tas de tidigare ur klubbarnas shoppar.
- **Efter en ändring av hur trycket ritas** (`PREVIEW_VERSION`) gäller inte de gamla fotografierna längre: kör
  klubbkollektionens demo en gång till, så görs de nya. Ändras valen i `lib/poc/demolage.ts` gäller samma sak.
- Utan Demo går allt som vanligt, och inget sparas i demominnet.

### Halsduksagenten: receptet Logopanel

Önskemålet **Logopanel** på halsduksagentens sida (`/halsduk/agent`) gör en beställares färdiga upplägg i stället för
agentens egna idéer: tunna ränder i märkets färger längs halsduken, och en vit panel i ena änden med märket stående
och en kort rad under (till exempel årtalet). Det kom till för World Cup Ulricehamn 2027 (december 2026), som vill ta
fram sin halsduk själva i verktyget.

- **Så används det:** välj klubben eller ladda upp loggan (klubbväljaren, Ladda upp en egen logga), välj Logopanel,
  skriv raden under märket i fältet Egen önskan (högst 12 tecken, till exempel 2027) och tryck Skapa tre förslag. De
  tre förslagen är samma halsduk i tre bottnar: vit, en ljus och en mörk ur märkets egna färger. Raden går att ändra
  efteråt med Ändra. Stickfilerna hämtas som vanligt på varje kort.
- **Så är det byggt:** receptet `panel` i `lib/scarfRecipes.ts` sätter ihop halsduken av motorns vanliga delar
  (längsränder, en enfärgad panel, märket vridet ett kvarts varv, text tvärs över änden). Stickfilen skrivs av samma
  kod som alla andra halsdukar, så stickeriets regler gäller oförändrade: 240 × 1 210, 50 enfärgade varv i varje ände,
  10 nålar fritt mot vikkanterna, samma färg runt vikkanten, högst sju garner. De tre färgvarianterna görs utan
  språkmodellen (`panelIdeas`); granskaren ser dem som andra halsdukar men gör inte om dem till något annat.
- **Att tänka på:** ränderna och märket ger oftast fem garner på samma varv, så halsduken körs i enkelsystem (stickordern
  säger det). Märket blir högst 15 cm brett: mycket små rader inne i märket går inte att sticka läsbart. Ladda då upp en
  version av loggan utan den lilla raden, om varumärkets regler tillåter det.

### Halsduksagenten: Ladda upp en skiss (läsagenten)

Knappen **Ladda upp en skiss** på halsduksagentens sida gör en färdig skiss till stickade halsdukar utan fler steg:
läsagenten läser bottnen, ränderna, märkets plats och raderna ur skissen, och halsduken visas stickad direkt – med
maskinkontrollen, granskaren och stickfilerna som för alla andra halsdukar.

- **Så används det:** välj klubben eller ladda upp loggan först (märket stickas från sin egen fil, inte från skissen),
  tryck Ladda upp en skiss och välj en bild (JPG, PNG, WebP) eller en PDF (första sidan läses). Visar skissen samma
  halsduk i flera färgställningar blir det ett kort per färgställning, högst tre. Över korten står vad läsagenten inte
  kunde återge – till exempel mönster, ikoner, toningar, eller att märkets minsta text blir för liten att sticka.
- **Ändra efteråt:** knappen Ändra på kortet har bottnens färg, ränderna (inga, längs eller tvärs; varje rands färg,
  lägg till och ta bort; plats, bredd, mellanrum och avstånd från kanten) och märket (i ena änden, i båda, mitt på
  eller inget; fältets färg; stående eller liggande), utöver texterna. Halsduken stickas om utan språkmodellen och
  byter namn efter bottnen. Samma ruta finns på Logopanelens halsdukar.
- **Så är det byggt:** ett upplägg (`ScarfLayout` i `lib/scarfLayout.ts`) beskriver halsduken i byggstenar, och
  recepten `skiss` och `panel` i `lib/scarfRecipes.ts` gör det till en design med motorns vanliga delar. Logopanelen
  är ett färdigt upplägg (`panelLayout`) och ger samma stickfil som förut, maska för maska. Läsagenten
  (`lib/scarfSketch.ts`, rutten `POST /api/v1/scarf/agent/sketch`) är ett anrop till språkmodellen med skissen och
  märket som bilder; färgerna rättas sedan mot skissens egna bildpunkter och byts mot märkets garn där det är samma
  färg (skissens marinblå blir märkets blå), så att garnerna ryms i maskinens sju.
- **Reglerna gäller alltid:** receptet rättar måtten, inte läsagenten. Längsränder håller 10 nålar från vikkanterna,
  ränder som inte ryms blir smalare eller stryks, tvärränder ligger på samma varv fram och bak, och ändvarven är
  enfärgade. Maskinkontrollen stoppar det som ändå inte går att sticka.
- **Att tänka på:** byggstenarna är botten, ränder med samma bredd, ett märke med en kort rad och en text längs
  halsduken. Mönster, ikoner, toningar och diagonaler återges inte – läsagenten säger det i sin rad. I demoläget spelas
  samma skiss för samma klubb upp som den lästes förra gången.

### Kopplingen mot New Waves Merch API

Blankplaggen hämtas ur API:et, och produkterna förbereds hos oss (tryckfil, placeringsbild, produktbilder och JSON).
New Wave sköter priser, shoppar, ordrar och tryckeriet. Se `docs/merch-api-plan.md` och `docs/produktplan.md`.

| Variabel | Vad |
| --- | --- |
| **`NWG_CLIENT_SECRET`** | Hemligheten för klienten `nextwave-merch`. Utan den går inget att hämta |
| `NWG_SEND` | Osatt: bara hämtning – stilarna byggs och kontrolleras, men inget lämnar oss. `dryrun`: också New Waves kontroll (`PUT /styles/…?dryRun=true`), där inget sparas. `1`: också uppladdning, avstängning och påslagning. Det finns ingen testbutik: en ny produkt laddas därför upp avstängd (`"active": false`) och blir säljbar hos Intersport först när den slås på |
| `NWG_GRANSKA` | `0` stänger av bildgranskningen av tryckytorna. Standard: på, när `OPENAI_API_KEY` finns |
| `NWG_TOKEN_URL`, `NWG_MERCH_URL`, `NWG_CLIENT_ID`, `NWG_SCOPE`, `NWG_SHOP_ID` | Har standardvärden i koden (`lib/nwg/config.ts`). Sätts bara om New Wave ändrar något |

- **New Waves gränser** hålls i klienten (`lib/nwg/client.ts`): högst två skrivande anrop samtidigt och 100 i minuten
  (deras gräns är 120). Svarar de ändå 429 eller 503 görs samma anrop om efter den tid de anger. Kör aldrig två
  uppladdningar mot samma konto från två ställen samtidigt i onödan – gränserna gäller kontot, inte processen.
- **Avstämningen** ("Stäm av mot katalogen" på integrationssidan) jämför tabellen `nwg_styles` med New Waves katalog på
  `styleId`. Katalogen visar bara påslagna produkter och inget anrop listar de avstängda, så tabellen är det enda som
  vet vad som ligger avstängt hos New Wave: ta aldrig bort en rad som har `sent_at`.
- **Sortimentet** hämtas med knappen "Hämta sortimentet" på Crafts integrationssida, eller i tjänstens skal:
  `node node_modules/.bin/jiti scripts/nwg-synk.ts`. Det sparas på volymen (`.data/nwg/sortiment.json`), och fotona
  hämtas dit första gången de visas (`.data/nwg/foto/`). Ett nytt bygge behöver alltså ingen ny hämtning.
- **Det vi vet om plaggen utöver API:et** – skalan, tryckytorna, hindren (snören, dragkedja, ficka, sömmar) och
  3D-modellen – ligger i koden: `lib/nwg/plagg.json` och `public/newwave/models/nwg-<produktnummer>.glb`. De görs med
  verktygen i `~/Desktop/Newwave/nwg-modeller/` (utanför repot). Ett plagg som finns i API:et men inte där går inte att
  välja, och står på integrationssidan.
- **Bildgranskningen** anropar språkmodellen en gång per plagg, färg och yta, och sparar beskedet i databasen
  (`nwg_granskningar`). Den anropas aldrig per klubb.
- **Fotografierna först, sedan filmerna.** Filmkön väntar så länge fotokön kan göra fotografier (`korFilmKo` i
  `lib/poc/fotoko.ts`), så att alla klubbars bilder blir klara innan filmerna klipps – högst fyra minuter om
  bildmodellen inte svarar, och inte alls när timmens gräns är nådd. Medan sidan Sociala medier står öppen driver den
  på köerna (`POST /api/v1/craft/innehall/kor`), så att det går direkt i stället för en gång i minuten; gränsen per
  timme är densamma. Laddningsbannern (`components/newwave/shop/AgentLoader.tsx`) visar förloppet där, i
  förhandsvisningen och när kollektionen skapas.
- **Crafts dashboard visar bara klubbflödet** (`BARA_KLUBBFLODET` i `lib/poc/urval.ts`): klubbkollektionen och sidorna
  den leder till – eget märke, utskick och produkterna hos New Wave. Menyn, växlingen mellan ingångarna, hjälpen och
  demoflödets hubb är dolda, och startsidan leder till klubbkollektionen. Övriga sidor finns kvar på sina adresser.
  `NEXT_PUBLIC_HELA_DASHBOARDEN=1` visar allt igen och kräver en ny byggning.
- **Fotona och färgerna:** New Waves foton är i Adobe RGB och räknas om till sRGB (`lib/nwg/farg.ts`). Sparade foton
  och mockuper bär en version och görs om av sig själva när omräkningen ändras. Efter en ändring där ska sortimentet
  hämtas på nytt, så att plaggens färger mäts om.
- **Det som skickas till New Wave** begärs uttryckligen – för en kollektion i steget Sociala medier, eller per produkt
  på integrationssidan – och utförs av serverns kö varje minut (`korBegarda` i `lib/nwg/stil.ts`): kontroll,
  uppladdning, avstängning, påslagning. Tabellen `nwg_styles` är sanningen om vad som ligger hos New Wave, eftersom en
  avstängd produkt inte syns i deras katalog. Ta aldrig bort en rad som laddats upp. Klubbarnas id:n hos New Wave
  ligger i `nwg_lag` och får inte ändras. Läget, proven och låtsasservern står i `docs/merch-api-plan.md`, avsnitt 4–5.
- **Provet av hela flödet:** `node scripts/nwg-flode.mjs --base <adress> --ut <mapp>` med `CRAFT_PASSWORD` och
  `DEMO_PASSWORD` i miljön. Det skapar en provdesign och dess klubbprodukter där det körs, och laddar inte upp något.

### Mejlet till klubbarna

När Craft har godkänt en kollektion får varje klubb ett mejl med färdigt material: bilder på produkterna, texter till
Instagram och Facebook, en story och en affisch (`lib/poc/klubbmejl.ts`, sidan Utskick). Klubbarna har inget inlogg –
mejlet är hela leveransen till klubben.

| Variabel | Vad |
| --- | --- |
| **`RESEND_API_KEY`**, **`KLUBBMEJL_FROM`** | Mejltjänstens nyckel och avsändaren, t.ex. `Craft Klubbmerch <klubb@er-domän.se>`. Domänen måste vara verifierad hos Resend. Utan båda går inget att skicka |
| `KLUBBMEJL_SEND` | `1` slår på utskicket till klubbarna. Allt annat: inget skickas till klubbar |
| `KLUBBMEJL_PROV_TILL` | En provadress. När den är satt går varje mejl dit i stället för till klubben, med klubbens adresser utskrivna överst – också när `KLUBBMEJL_SEND` är `1` |
| `KLUBBMEJL_REPLY_TO`, `KLUBBMEJL_BCC` | Valfria: svarsadress och en kopia av varje skarpt mejl |

**Fotografierna.** Klubbens material är fotografier gjorda av bildmodellen: plagget för sig och plagget på en person
i klubbens miljö, för klubbens första plagg (`lib/poc/fotoko.ts`). Serverns kö gör dem efter godkännandet, högst
`POC_MILJOBILD_PER_HOUR` i timmen (standard 30 – höj den inför en stor omgång), och ett skarpt mejl går inte ut förrän
de finns. `KLUBBFOTON=0` stänger av dem. Fotona går aldrig till New Wave eller Intersport: dit går bara plagget med
trycket.

**Plaggen i 3D.** Serverns kö ritar en 3D-bild per plagg i utkastet (högst fyra) i en egen huvudlös Chromium, utan
modellanrop (`lib/nwg/trebild.ts`, sidan `/newwave/tre/<klubbproduktens id>`). Bilderna läggs i klubbens mejl och i
paketet. På Railway ritas de i mjukvara (SwiftShader), cirka tio sekunder per bild. Går Chromium eller WebGL inte att
starta skrivs en rad som börjar `nwg/3d-bild:` i loggen och kön vilar en halvtimme – mejlet och paketet görs ändå.
`TREBILDER=0` stänger av dem, och `TREBILDER_FRAN` (en tidpunkt) flyttar gränsen för vilka utkast som får dem.

**Filmen.** En stående film på tio sekunder till Stories, Reels och TikTok klipps med ffmpeg av fotografierna,
produkterna och klubbens märke (`lib/poc/film.ts`), en i taget och utan modellanrop. Kön gör den när utkastets
fotografier är klara; den går också att skapa från steget Sociala medier. Filmen följer med i paketet och som bilaga
i mejlet när den väger högst 2,2 MB. Utan ffmpeg (finns i Dockerfilen) görs ingen film, och inget annat påverkas.

**AI-märkningen och godkännandet.** Bilder, film och texter som AI gjort är märkta i filen och synligt i bilden; text,
ikon och placering väljs per bolag på sidan AI. Ett mejl går inte ut förrän en person godkänt varje AI-bild och
AI-skriven text i det (`lib/poc/material.ts`), och det som ändras tappar sitt godkännande. En film som är klippt med en
äldre märkning klipps om av kön, en i minuten.

| Variabel | Vad |
| --- | --- |
| `AI_KONTAKT` | Adressen för frågor och fel om AI, när bolaget inte angett en egen. Saknas båda visas bara formuläret |
| `MATERIAL_AUTO` | `1`: material som blivit gammalt – nytt pris, ny eller borttagen produkt, nytt klubbmärke – görs om av sig självt, högst var tionde minut. Aldrig skickade utkast, och aldrig när texterna är skrivna för hand eller med AI. Utan den visas det som gammalt med knappen "Gör om" |

**Köerna och stora kollektioner.** De tre köerna (fotografier, 3D-bilder, film) går igenom alla utkast som inte är
skickade – inte bara de senaste – så också den sista klubben i en kollektion för tusen klubbar får sitt material.
Fotografierna är det som tar tid: med gränsen 30 i timmen blir det 15 klubbar i timmen, alltså runt sju timmar för 100
klubbar. Steget Sociala medier visar köläget som det är: hur många klubbar som har sina fotografier, ungefär hur länge
resten dröjer och var den valda klubben står i kön. Kön tar nyaste kollektionen först. Ett fotografi som inte gick att
göra provas igen efter en halvtimme.

**Vad som finns med i flödet.** Bara New Waves blankplagg ur Merch API:et. Stickat (halsduken) och broderat (kepsen) är
dolda, inte borttagna (`lib/poc/urval.ts`): de går inte att välja i klubbkollektionen, läggs inte till i shopparna,
föreslås inte i säsongerna, följer inte med i den guidade demon och visas inte i ordmärkets förhandsvisning.
`NEXT_PUBLIC_ANDRA_PRODUKTER=1` visar dem igen – värdet bakas in när sajten byggs, så det kräver en ny driftsättning.

**Stickad halsduk i klubbkollektionen, per bolag.** En administratör slår på halsduken för sitt bolag under Bolaget,
utan ny byggning (`lib/halsduk/lage.ts`, tabellen `halsduk_val`). Av från start: då är allt som i stycket ovan. På:
halsduken går att välja bredvid plaggen i kollektionen, shopparna och säsongerna, sidan **Halsdukar** finns i menyn och
kunden kan skriva en egen text i köprutan. Slås den av igen försvinner halsduken ur flödet; det som redan är publicerat
och beställt rörs inte. Byggflaggan visar halsduken för alla bolag, oavsett omkopplaren. Kepsen följer bara byggflaggan.

På Bolaget finns också:

- **Garner och nivåer** – stickeriets färgpaket (garner med namn, kod och hex, för hand eller ur CSV/Excel, högsta antal
  garner per halsduk och per varv) och nivåerna. Tomt från start: då stickas halsduken i klubbens egna färger, byte för
  byte som förut. Ett ändrat paket blir en ny version; produkter som redan finns behåller sin. Klubbens märke stickas i
  sina egna färgers närmaste garner; kan paketet inte skilja dem åt stoppas halsduken med skälet i förhandsvisningen.
  Utan paket stoppas den inte, men förhandsvisningen säger när märket syns dåligt i klubbens egna garner.
- **Spärrade ord** – får inte stickas eller tryckas i kundens namn och texter. Tomt från start. Gäller plagg och
  halsdukar, i shopparna, beställningarna och order-API:et. Kunden ser bara att texten inte kan användas.

Halsdukarna på sidan Halsdukar följer med i exporten av bolaget (`halsdukar/`, med färgpaketen, nivåerna och de spärrade
orden i `installningar.json`). De tas bort när klubben eller bolaget raderas, med designerna som är gjorda av dem och
fotona och namnteckningarna som laddats upp; det som ligger i en order står kvar. Kundens text gallras och raderas som
namnet, och jobbets produktionsfiler byggs inte om efteråt (API:et svarar 410). Priset och minsta antalet i beställningarna
sätts i prislistan, där halsduken finns när den är på. Kedjan till stickeriet står i `docs/stickkedjan.md`.

Knappen i mejlet går till klubbens shop. I dag är det demoshoppen på vår sajt, som ligger bakom sajtlösenordet: före
ett skarpt utskick behövs adressen till klubbens riktiga shop hos Intersport.

### Modeller och gränser

| Variabel | Vad |
| --- | --- |
| `OPENAI_API_KEY` | Behövs för miljöbilderna, "Skriv om med AI" och bildgranskningen av tryckytorna. Inget annat i flödet anropar en modell |
| `OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL`, `OPENAI_IMAGE_QUALITY` | Modellerna och bildkvaliteten (standard `medium`). Kostnaden för varje anrop räknas ur svarets tokens och skrivs i loggen (`poc/content`); den visas inte i gränssnittet |
| `POC_MILJOBILD_PER_HOUR`, `POC_SKRIV_OM_PER_HOUR` | Högst så många miljöbilder och omskrivningar i timmen, för alla tillsammans. Standard 30 |
| `ERP_SIMULATE_FAIL` | Bara för test: får det simulerade affärssystemet att fallera. Får inte vara satt i produktion |

### Wordmarks: uppladdning och studio

Ett wordmark laddas upp på `/newwave/craft/designa/ordmarken?flik=import` som SVG, AI, PDF, EPS, PNG eller JPG (högst
10 MB). Servern gör om filen till vektorer (`lib/newwave/wordmark/convert.ts`):

- **AI och PDF** med `pdftocairo` (paketet `poppler-utils` i `Dockerfile`).
- **EPS** först till PDF med Ghostscript (`gs`, paketet `ghostscript` i `Dockerfile`), med `-dSAFER` eftersom en
  EPS-fil är ett program. Sidan beskärs till det som faktiskt är ritat, och en EPS med förhandsbild framför (DOS EPS)
  läses också. Saknas `gs` svarar uppladdningen 503 med rådet att spara som PDF eller SVG.
- **Bokstäver som ligger som punktbilder** i en PDF eller EPS (typsnitt som blivit bilder när filen gjorts om): då
  ritas hela sidan som bild (`pdftocairo -png`) och går samma väg som en PNG. pdftocairos SVG går inte att lita på
  för sådana filer: servern har cairo 1.16, som skriver bokstäverna som en ruta per bildpunkt och tappar bort var
  stencilerna ligger på sidan. Nyare versioner skriver dem annorlunda, så prova mot serverns verktyg, inte bara lokalt.
- **PNG och JPG** vektoriseras färg för färg med potrace.

Läsagenten (`OPENAI_API_KEY`) tolkar sedan vad som är namn, märke och dekor. Tolkningen rättas under Justera
tolkningen, och designen finjusteras i designstudion (`components/newwave/craft/WordmarkStudio.tsx`): verktyg till
vänster, duken i mitten, egenskaper och lager till höger. Kortkommandona står bakom frågetecknet i studions topprad.

**En väg till klubbarna.** I klubbflödet (`BARA_KLUBBFLODET`) har sidan Wordmarks bara uppladdningen och de egna
wordmarken. "Spara och välj plagg" i utkastet och Spara i studion öppnar klubbkollektionen med wordmarket valt
(`?mall=<id>`); där väljs plagg och klubbar, och allt går genom granskningen och godkännandet. Vyn där klubbar
tilldelades direkt, inspirationsbanken, granskningskön och listan med alla mallar är dolda, inte borttagna: de finns
kvar med hela dashboarden. Rätten att använda designen måste bekräftas innan den sparas eller öppnas i studion –
bekräftelsen sparas med designen.

**Typsnitten** mäts mot originalets bokstäver utan AI (`lib/newwave/wordmark/match.ts`). Tre saker avgör att
småraderna blir rätt: flera delar med samma roll ("SEDAN" och "1932") mäts som en text, spärrad text ur en PDF läses
som ett ord ("INNEBANDY", inte "I N N E BA N DY"), och rader i samma stil delar det typsnitt som är bäst för dem
tillsammans (`withMatches` i `DesignImport.tsx`). Byts typsnittet för hand i studion nollställs bredd och lutning,
eller sätts till det typsnittets egna uppmätta värden.

**Namnet på två rader.** Ett wordmark har en liten rad (Namn 1) och en stor (Namn 2). Föreningsförkortningar blir den
lilla raden ("Åsa IF" → IF över ÅSA). Ett namn utan förkortning har två delningar (`lib/newwave/wordmark/names.ts`):
första ordet på den lilla raden ("Södertälje" över SPORTKLUBB), eller föreningsordet där och orten som det stora ordet
("Sportklubb" över SÖDERTÄLJE). Mallen väljer vid ritningen (`namesFor` i `render.ts`): den andra när föreningsordet
går att läsa på mallens lilla rad, annars den delning som ger störst text – så får ingen klubb mindre text än förut.
Den lilla raden får växa i sidled när ordet är långt (`roomFor`): ut till dukens kanter eller till det som står
bredvid på samma höjd. Grafik från en uppladdad fil mäts del för del (`artParts` i `art.ts`), så att raden ser vad som
faktiskt står bredvid den och inte hela lagrets ruta. Liggande linjer bredvid raden ger vika: de kortas inifrån så långt
ordet behöver, med samma luft som i designen, och en stump av varje linje står alltid kvar (`cutRules`). Står raden i
en kapsel eller på en platta (formerna `pill` och `plate`) växer formen med ordet, med samma luft till kanten som i
designen (`grownFor`). Formen växer som mest till designens egen bredd, så att märket inte blir bredare än det är ritat
för – annars krymper ortnamnet och klubbmärket på plagget. Där får ordet ta en del av luften i formens ändar, och det
växer bara tills det är väl läsbart (75 % av den tänkta storleken), inte till full storlek. Ett mycket långt ord kan
alltså ändå bli litet. Sitter raden i en båge, en sköld eller i grafik som omsluter den stannar den i sin ruta. Namn som klubben själv godkänt, och texter satta
för en variant, rörs inte. Ändras hur motorn ritar höjs `WORDMARK_VERSION`
(`spec.ts`), `PREVIEW_VERSION` (`lib/poc/build.ts`) och `NWG_VERSION` (`lib/nwg/stil.ts`), så att sparade bilder
släpps och det som förberetts för New Wave byggs om. Fotografier och filmer som redan är gjorda görs inte om.

**Kontrollen** ritar designen för klubbar utan AI (`/api/v1/newwave/wordmark/check`, också för en mall som inte är
sparad) och räknar namn som blir för små (under 55 % av den tänkta storleken), samma text på två rader (designen har
både sport och en rad för grundandeåret och klubben saknar år, eller klubbens namn slutar på sporten), saknade märken
och kortade namn. Den visas i studions
statusrad för de 200 största klubbarna – med en lista där ett klick visar klubben på duken – och i klubbkollektionens
förhandsvisning för de valda klubbarna. Under duken i studion syns designen för tre klubbar med kort, mellanlångt och
långt namn.

Ett sparat wordmark **delas direkt** med alla som är inloggade (`.data/newwave/wordmarks/published.json`), inte bara
med webbläsaren det sparades i. De egna ligger först bland mallarna i klubbkollektionens steg 1, det senast sparade
överst. Ett wordmark går att ta bort så länge ingen klubb, ingen kollektion och ingen favoritlista använder det;
annars svarar borttagningen 409. Att redigera ett sparat wordmark öppnar en kopia: originalet ligger kvar, eftersom
shoppar och tryckfiler kan vara ritade med det.

### Resten av demosajten

`RESEND_API_KEY`, `NW_MAIL_FROM`, `NW_MAIL_BCC`, `DEMO_MAIL_FROM`, `DEMO_MAIL_BCC` (mejl med offerter),
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` (sms), `IPINFO_TOKEN` (ort i besöksloggen), `LOGO_MODEL`,
`SCARF_PHOTO_MODEL`, `SCARF_PHOTO_QUALITY`, `SCARF_PHOTO_REVIEW`, `DERBY_IMAGES`, och gränserna per timme (`*_PER_IP_HOUR`,
`*_GLOBAL_HOUR`, `*_MAX_STORED`). Standardvärdena fungerar; ingen av dem behövs för orderflödet. `CHROMIUM_PATH` sätts
av `Dockerfile`.

### Klubbarnas bildstil och sportens arena

Klubbflödets miljöbilder ska kännas som klubbens egna bilder, och alltid tas i sportens miljö: en fotbollsklubb vid en
fotbollsplan, en pingisklubb i en pingishall, en handbollsklubb vid en handbollsplan (Christopher 7 december 2026).

- **Arenan** (`lib/scarfScene.ts`, `settingOf({ exakt: true })`): varje sport har sin plats; hallsporterna har var sin
  arena i stället för "en idrottshall". Platsen väljs i koden, aldrig av en modell. Halsduksagenten använder inte
  `exakt` och fotograferar som förut.
- **Bildstilen** (`scripts/klubb-bildstil.ts`, `lib/newwave/clubStyle.ts`): för varje klubb läses startsidans bilder
  och registrets bild från webbplatsen, och en kort stil skrivs – ljus, färgton, klubbfärgerna som inslag i miljön,
  stämning – aldrig platsen, text eller loggor. Som standard räknas den ut ur bilderna med kod, gratis
  (`lib/newwave/clubStyleCalc.ts`: ljus, kontrast, mättnad och värme mäts; färgerna sätts ord på; stämningen följer
  sporten). Med `--ai` skriver bildmodellen den i stället – det kostar ett anrop per klubb (natten 7 december drog det
  mycket på OpenAI-kontot) och körs bara när Christopher ber om det. Resultatet ligger i registrets mapp som `bildstil.json`
  (bredvid `vektor.json`) och följer med när registret publiceras. Saknar registret sporten gissar analysen den.
- **I registret** visas miljön och bildstilen under "För agenterna"; en egen bildstil sparas i klubbprofilen och gäller
  före den analyserade.

```sh
JITI_ALIAS='{"@/":"<repo>/"}' node node_modules/.bin/jiti scripts/klubb-bildstil.ts [--max N] [--klubb id,id] [--om] [--ai]
```

Körningen hoppar över klubbar som redan har en stil (`--om` gör om dem). Det mesta av tiden går åt till att hämta
klubbarnas sidor och bilder.

### Prisbevakningen

Var Crafts produkter säljs, i vilka länder, hos vilka butiker och till vilket pris – en körning i veckan. Resultatet
visas under **Prisbevakning** i Crafts sidhuvud (`/newwave/craft/prisbevakning`) och laddas ner som Excel
(`/api/v1/craft/prisbevakning/excel`). Varje pris har länken till sidan där det hittades, källan och tidpunkten.

- **Produkterna** (`lib/prisbevakning/craft.ts`): Crafts kärnartiklar läses ur Crafts egna sajter per land
  (craftsportswear.com/sv, /no, /dk, /de): artikelnummer med färgkod, EAN per storlek ur sidans data, och Crafts
  ordinarie pris i landet – riktpriset tills Craft levererar sina rekommenderade priser. Piloten tar basserierna i svart
  (`KARNSERIER`). Crafts egen webbshop är med i rapporten som en butik.
- **Butikerna** (`lib/prisbevakning/butiker.ts`): huvudvägen är butikens sida med Craft-produkter; varje produktsida
  jämförs med artiklarna på EAN (säkrast), artikelnummer med färgkod, eller bara artikelnummer (markeras osäker).
  Priset läses ur sidans strukturerade data (JSON-LD, microdata, inbäddad JSON som XXL:s).
- **Matchningen** (`lib/prisbevakning/matcha.ts`): produktsidor bär också rekommenderade produkter ("andra köpte",
  "liknande") med EAN och pris i sin inbäddade data. En EAN som inte står i sidans egen produktdata räknas därför bara
  när sidans produkt är artikeln (artikelnumret eller hela namnet), och en sida som uppger ett annat artikelnummer eller
  bara andra EAN är aldrig en träff. Färgen räknas som bekräftad via EAN, artikelnummer med färgkod (också i
  produktbildens filnamn) eller färgen i ord; annars markeras priset osäkert. Har en butik artikeln på flera sidor visar
  rapporten den säkraste.
- **Hämtningen** (`lib/prisbevakning/hamta.ts`, `webblasare.ts`): en kö per sajt med paus mellan anropen. Sidor som
  inte går att läsa direkt läses i en riktig Chrome som går in via startsidan, godkänner cookies, skrollar och klickar
  "visa fler" som en besökare. Craft valde 7 december 2026 att robots.txt inte följs (`--folj-robots` slår på den).
  Inget döljer att det är en automatiserad webbläsare och inga CAPTCHA löses: en butik som stoppar oss markeras
  Blockerad, och priset behöver en annan källa (Google Shopping, affiliateflöden eller butikens eget flöde).
- **Tabellerna** `pb_produkter`, `pb_butiker`, `pb_traffar`, `pb_priser` (historik per körning) och `pb_korningar`.

Kommandon (lokalt eller i tjänstens skal, med databasen i miljön):

```sh
JITI_ALIAS='{"@/":"<repo>/"}' node node_modules/.bin/jiti scripts/prisbevakning.ts vecka    # hela veckojobbet
… scripts/prisbevakning.ts katalog | butiker | korning [--butik id] [--land se,no] | excel [fil.xlsx]
… scripts/prisbevakning.ts kontroll [--butik id,id]   # läser om sparade träffar och tar bort dem som inte håller
```

`kontroll` behövs när matchningen har skärpts efter att en körning sparat träffar: varje träffad sida läses om och
prövas igen; en träff som inte håller tas bort med sina priser, en som håller får ett färskt pris i senaste körningen.

Körningen får ta flera timmar (hundratals produktsidor per butik i lugn takt). Den ska inte gå i webbprocessen: på
Railway blir den en egen tjänst med samma avbild, schemat `0 1 * * 1` (natten mot måndag, UTC) och startkommandot
ovan med `vecka`; på AWS ett schemalagt ECS-jobb. Chromium finns redan i avbilden.

### Omvärldsbevakningen

Var Craft (och andra sökord Craft lägger till) nämns på nätet: nyheter, branschpress, pressmeddelanden, förbundens och
klubbarnas sidor, tester och forum i Sverige, Norge, Danmark, Tyskland och internationellt. Visas under
**Omvärldsbevakning** i Crafts sidhuvud (`/newwave/craft/omvarldsbevakning`), upplagd som en nyhetsöversikt: översikt,
veckans analys och träffarna sorterade på publiceringsdatum med källa, antal ord, sammanfattning, ton och utdrag.

- **Sökningen** (`lib/omvarld/sok.ts`): textmodellen söker själv på webben (OpenAI:s sökverktyg), en marknad i taget på
  marknadens språk. Googles och Bings nyhetsflöden används inte – deras villkor tillåter bara privat, icke-kommersiellt
  bruk.
- **Kontrollen** (`lib/omvarld/korning.ts`, `sida.ts`): varje adress läses av oss; sidan måste nämna sökordet och vara
  publicerad inom perioden. En sida som inte går att läsa behålls bara om adressen fanns bland sökningens egna källor.
  Sökordets egna webbplatser (för Craft craftsportswear.com och newwavegroup.com) räknas inte.
- **Analysen** (`lib/omvarld/analys.ts`): relevans (Craft sportmärket, inte hantverk), sammanfattning, ton för varumärket
  och ämne per träff, och veckans samlade analys.
- **När:** en gång i veckan, från måndag kl. 03 svensk tid (processens minuttimer, `omvarldTimer`), från förra
  körningen och framåt; den allra första körningen görs direkt. Ett nytt sökord söks av direkt, två veckor bakåt. En
  körning som misslyckas eller hänger sig görs om, högst tre gånger. En gång i veckan i stället för varje natt ger samma
  täckning – träffarna dateras efter publicering – till en sjundedel av modellanropen.
- **Tabellerna** `omv_sokord`, `omv_korningar` (med tokens och sökningar i `statistik`), `omv_traffar` och `omv_analyser`.

```sh
JITI_ALIAS='{"@/":"<repo>/"}' node node_modules/.bin/jiti scripts/omvarld.ts kor [--sokord Craft] [--fran 2026-11-24] [--nyckel prov:1]
… scripts/omvarld.ts sokord | traffar [--antal 30]
```

### Beställningarna (B2B) till och från New Waves orderflöde

| Variabel | Vad |
| --- | --- |
| `NWG_B2B_URL`, `NWG_B2B_KEY` | Adressen och nyckeln dit bekräftade beställningar skickas (`lib/b2b/flode.ts`), som `POST` med JSON, `Authorization: Bearer` och `Idempotency-Key`. Utan båda skickas ingenting: ordrarna står kvar som Bekräftad, och personalen sätter läget för hand på orderns sida |
| `NWG_B2B_STATUS_KEY` | Nyckeln som New Wave använder för att lämna besked om en order till `POST /api/v1/b2b/status`. Utan den är adressen stängd (401) |

Besked om en order, med nyckeln i `x-api-key` eller som `Authorization: Bearer`:

```sh
curl -fsS -A "NextWave-schema/1.0" -X POST -H "x-api-key: $NWG_B2B_STATUS_KEY" -H "Content-Type: application/json" \
  -d '{"order":"B-100001","status":"shipped","eventId":"unikt-id","occurredAt":"2027-01-18T08:00:00Z","reference":"ert ordernummer","message":"","tracking":{"carrier":"PostNord","number":"123","url":"https://…"}}' \
  https://www.nextwaveproduction.se/api/v1/b2b/status
```

`status` är `received`, `in_production`, `shipped`, `delivered`, `rejected` eller `cancelled`; bara `order` och `status`
krävs. Samma `eventId` två gånger räknas en gång, och ett äldre besked som kommer sent flyttar inte ordern bakåt.
Svaret är `{"order","status","changed"}`. Okänd order ger 404, och ett läge som inte går att sätta ger 409.

En order som orderflödet nekat (4xx) blir Avvikelse. När den skickas igen får den ett nytt revisionsnummer, och
`Idempotency-Key` blir `B-100001-r2`.

Beskeden inne i appen (menyn, översikten och portalen) syns alltid. Är mejl inställt (`RESEND_API_KEY`, `NW_MAIL_FROM`)
får de som får godkänna i bolaget ett mejl när en order väntar, och adresserna under Beställningar → Priser och villkor →
Villkor. Mejl till beställaren är av tills administratören slår på det på samma sida.

Klubbarna och produkterna ett bolag arbetar med, och vart det publicerar, väljs under Bolaget. Utan val gäller allt.
En bekräftad order räknas av i lagret tills New Wave skickar ett nytt saldo.

Hur pris, lager, lägen, avvikelser och godkännanden hänger ihop står i `docs/bestallningar.md`.

### New Waves miljö, AI och spårbarhet (18 december 2026)

| Variabel | Vad |
|---|---|
| `NWG_MILJO=1` | New Waves egen miljö: bara plattformen nås (`lib/miljo.ts`). Demo- och konceptsidorna, demobutikerna (`/intersport`, `/newwave/shop`, `/newwave/s/`, `/newwave/sportshop`, `/newwave/klubbar`), konceptstudion, chattsupporten, kameran, halsduksagenten, de äldre AI-tjänsterna, omvärlds- och prisbevakningen och Circle K svarar 404, omvärldsbevakningens timer går inte, och startsidan leder till inloggningen. Personliga konton krävs alltid (som `KONTON=pa`), och varken `DEMO_PASSWORD` eller Crafts gemensamma lösenord släpper in någon. Stickeriet och tryckeriet når sin inloggning på `/logga-in` och sin kö på `/producent`. Kundens orderstatus finns kvar. Demobutiken finns inte att länka till: ange klubbarnas shop på en kanal. |
| `SITE_URL` | Miljöns publika adress, bara värden, t.ex. `https://klubb.exempel.se`. Alla länkar som lämnar sajten tar den: inloggningsmejlen, inbjudan, delade länkar, orderstatusen, produktflödet och Entra ID:s svarsadress. Anropets egna rubriker (`Host`, `X-Forwarded-Host`) används aldrig i produktion. Utan den gäller `https://www.nextwaveproduction.se`. Saknas den i New Waves miljö, eller står något mer än värden i den, säger serverns logg det vid starten. |
| `AI=av` | Nödstoppet: stänger av all AI på plattformen, i alla bolag, oavsett omkopplarna på sidan AI (`lib/ai/lage.ts`). |
| `AI_STANDARD=av` | Varje AI-funktion (AI-bilder, bildgranskningen, designläsningen, texterna, wordmark-agenten) är av tills en administratör slår på den på sidan AI. Sätts i New Waves miljö. |
| `IP_UPPSLAG=pa` | Besöksloggen slår upp IP-adressernas plats hos ipinfo.io. Utan den lämnar ingen adress plattformen. Loggen sparas i 30 dagar. |

Händelseloggen per design (`design_events`, `lib/handelser/logg.ts`) går att ladda ner per design (Klubbkollektion → Fler val → Händelser) och för hela bolaget på sidan Historik. Radering med torrkörning: `lib/radering.ts`. Exportpaket per design i öppna format: `lib/export.ts`; allt för bolaget, och stora designer, byggs i bakgrunden på sidan Export (`lib/koppling/export.ts`). Radering av allt i bolaget kräver administratör och bolagets namn; det som ligger i en order eller hos New Wave står kvar och redovisas. En design som används i ett förslag står kvar tills förslaget är återkallat eller borttaget, och teknikreglerna är en inställning som alltid står kvar. Varje radering tar också bort de ritade bilder och filmer i `.data/poc/innehall` som inget utkast i något bolag längre använder. Exporten av bolaget har med försäljningen (`forsaljning/`), men inga delningslänkar. Plaggens ytor, hinder och mått administreras under Produkter (`lib/nwg/plaggAdmin.ts`, tabellen `nwg_plagg_admin`) och går före `lib/nwg/plagg.json`.

**AI per bolag.** Varje funktion som anropar en modell står i registret `lib/ai/funktioner.ts` och har en egen omkopplare på sidan AI. Valet är bolagets (`ai_bolag`); har bolaget inte valt gäller det gemensamma läget (`ai_lage`), som var det enda förut. Ett anrop går alltid genom `openai("<funktion>")` i `lib/openai.ts`; `tests/ai-omkopplare.test.ts` fäller kod som anropar en modell på något annat sätt. På sidan skrivs också in vem hos New Wave som godkänt funktionen, riskklassen och villkoren.

**AI-loggen** (`ai_anvandning`, `lib/ai/logg.ts`): en rad per anrop, och när ett sparat resultat används igen, med funktion, modell, person, bolag, design, klubb, utfall och vem som sedan godkände. Aldrig prompten, svaret eller kostnaden. Det AI gjorde före den 22 december 2026 läses ur det som redan var sparat; i filen och API:et är de raderna märkta (`harledd`), och inget skrivs om. Raderingen lämnar loggen kvar.

**Historik** (sidan Historik, administratörer): händelserna och AI-användningen för en period, och "Ladda ner allt" (`GET /api/v1/craft/revision?fran=&till=`), en ZIP som strömmas utan tak med händelser, AI-användning, användare, AI-funktioner och `las-mig.txt`. Utan period gäller allt. IP-adresser sparas inte i händelseloggen och finns inte i filen.

**Läs-API:t** (`/api/v1/historik/handelser` och `/ai`, beskrivet i `docs/historik-api.yaml` och på `/api/v1/historik/openapi`): bolagets egna system hämtar samma rader med en läsnyckel. Nyckeln skapas och återkallas av en administratör under Historik → API, visas en gång och sparas som avtryck (`historik_nycklar`).

**Avstängt konto**: Användare → personen → Stäng av kontot. Gäller i det bolaget (`medlem_avstangd`), sessionerna där slutar gälla direkt, och en inloggning via Microsoft öppnar det inte igen.

**Säkerhetsrubrikerna** (CSP, `X-Frame-Options`, HSTS m.fl.) sätts för alla svar i `lib/sakerhetsrubriker.ts`. En ny extern källa för skript, anrop eller filmer måste läggas till där. Bilder får komma från andra adresser över https.

**Nya routes**: `tests/routekontroll.test.ts` fäller en route eller serveråtgärd som ändrar något utan att kontrollera rättigheten. Behövs ingen kontroll skrivs den in bland undantagen med skälet.

**Adresser för andra system** (egen nyckel i stället för inloggning) står på två ställen: `lib/access.ts`, som släpper dem förbi lösenordet, och `lib/bots.ts`, som i produktionen annars stoppar curl, Python, Java och andra vanliga HTTP-klienter innan nyckeln prövas.

**Ett bolags egna klubbar** (`club_registry.company_id`) syns bara för bolaget, klubben och, när något är publicerat, i shoppen. Bilderna prövas i varje route och klubbens sidor (`/newwave/klubbar/<klubb>`, `/intersport/<klubb>`) i `proxy.ts`, båda med `farSeKlubb` i `lib/koppling/bildatkomst.ts`. Wordmarks som ett bolag sparat går bara att läsa, tilldela och göra designer av i det bolaget (`bolagetsMall`).

### Kanaler, anropslogg, larm och export (22 december 2026)

Alla variablerna är valfria; utan dem gäller standardvärdet.

| Variabel | Standard | Vad |
|---|---|---|
| `NWG_LOGG_DAGAR` | 90 | Så länge sparas loggen över anropen till New Wave (tabellen `nwg_anrop`, visas och laddas ner under Integration). Aldrig nycklar eller innehåll. |
| `NWG_AVLASNING=av` | på | Stänger av den dagliga läsningen av New Waves katalog. Den görs bara när något är uppladdat, och bara som läsning. |
| `EXPORT_DAGAR` | 7 | Så länge ligger en färdig export kvar att ladda ner. |
| `EXPORT_DEL_MB` | 120 | Ungefärlig storlek på exportens delar. De ligger i `.data/exporter`, på volymen. |

- **Kanaler** (`lib/koppling/kanaler.ts`, sidan Kanaler): en butik hos New Wave per bolag eller kampanj, och produktflöden till andra webbshoppar. Utan en kanal gäller `NWG_SHOP_ID` och demobutikens adress, som förut. Flödet: `GET /api/v1/kanal/produkter` (JSON, eller `?format=csv` i Shopifys importformat) med kanalens nyckel, och `POST /api/v1/kanal/status` med shoppens besked. Samma nyckel lägger, läser och avbryter shoppens egna ordrar (`/api/v1/orders`). Beskrivningen ligger på `/api/v1/kanal/openapi` (`docs/kanal-api.yaml`). Bara nyckelns avtryck sparas.
- **Klubbens shop i QR-koder och länkar**: kanalens adress med `{klubb}`, eller en egen adress per klubb.
- **Väntetiden från New Wave** sparas i `koppling_lage` och gäller alla anrop, också efter en omstart. En sändning får högst fyra försök sammanlagt och blir sedan ett larm.
- **Larm i appen** (`larm`): produktionsfiler och underlag som inte gick att bygga, sändningar och exporter som inte gick. De syns i Översikten och under Integration. Krysset gömmer larmet, men en trasig fil går att bygga igen på ordern tills den är lagad. Larmen går dessutom till `ALERT_WEBHOOK_URL` när den är satt.
- **Tillvalet** att skicka designens version och tryckets färger till New Wave är avstängt tills en administratör slår på det under Integration.

### Försäljningsdata (22 december 2026)

Översikten räknar ihop shoppens ordrar, beställningarna och det inlästa (`docs/forsaljningsdata.md`). Inget behöver
ställas in: utan en inläst fil eller ett anslutet system räknas bara ordrarna och beställningarna i Next Wave.
`POST /api/v1/forsaljning` tar emot rader med systemets egen nyckel och är undantagen lösenordet framför sajten
(`OPEN` i `lib/access.ts`). Tabellerna heter `salj_kallor`, `salj_inlasningar`, `salj_rader` och `salj_par` och
innehåller inga kunduppgifter. Excel-filerna skrivs medan de skickas, så även en stor fil börjar laddas ner direkt.

### Säljmaterial och förslag (22 december 2026)

Säljblad, kataloger och presentationer (`lib/salj/`) och förslag till kunder (`lib/forslag/`), i portalen och dashboarden.
Inga miljövariabler, ingen AI.

- **Uppgifterna i materialet** – kontakt, leveranstid och tyska villkor – skrivs på sidan Säljargument av en administratör.
  Det som inte är ifyllt utelämnas. Minsta antal och de svenska villkoren är beställningarnas egna. Utan kontakt står den
  som gjorde materialet.
- **Filerna** (PDF, PowerPoint, bilder) görs första gången någon hämtar dem och ligger i `.data/salj` på volymen i 14 dagar.
  De görs om när innehållet ändras, eller när `VERSION` i `lib/salj/fil.ts` höjs. PDF och bilder kräver Chrome, som i övrigt.
- **Länkarna** är signerade med kontonas nyckel (`KONTO_SECRET`) och gäller 7, 30 eller 90 dagar. De går att återkalla
  direkt. Byts nyckeln slutar alla länkar gälla.
- **Svaren på ett förslag**: högst 12 per förslag och 6 i timmen. Olästa svar räknas för säljaren och Craft var för sig.
- **Tabellerna**: `sales_settings`, `sales_arguments`, `sales_docs`, `sales_links`, `proposal_customers`, `proposal_replies`.

## Scheman

| Vad | Anrop | Hur ofta | Nyckel |
| --- | --- | --- | --- |
| Utkorgen till hubben (nya ordrar och avbokningar), larmet om obekräftade ordrar och, med `HUB_PULL=1`, hämtningen av lager och produkter | `POST /api/v1/hub/kor` | Varje minut: processens egen timer (`instrumentation.ts`) gör det. Schemat på Railway är reserven, var femte minut | `HUB_CRON_KEY` |
| Säsongsplanerna som ska publiceras | `POST /api/v1/craft/sasong/kor` | Varje timme | `CRAFT_SEASON_KEY` |
| Rensningen av personuppgifter | `POST /api/v1/poc/rensa` | En gång om dygnet, på natten | `POC_RENSA_KEY` |

Alla tre tål att köras oftare eller två gånger samtidigt: utkorgen låser varje post, en plan publiceras bara en gång
och en rensad order rensas inte igen.

**På Railway:** ett schema är en egen tjänst med ett cron-schema (Settings → Cron Schedule) och ett startkommando som
gör sitt och avslutas. Railway kör schemat i UTC, högst var femte minut, och hoppar över en körning om den förra inte är
klar – därför sköter processens timer varje minut och schemat är reserv.

1. Ny tjänst i projektet: Docker-avbildningen `curlimages/curl`.
2. Variabler på tjänsten, som referenser till appens: `HUB_CRON_KEY=${{<appens tjänst>.HUB_CRON_KEY}}` (och
   `CRAFT_SEASON_KEY`, `POC_RENSA_KEY` på respektive tjänst).
3. Startkommando och schema, till exempel:

```sh
# Utkorgen och hämtningen, var femte minut: */5 * * * *
curl -fsS -A "NextWave-schema/1.0" -X POST -H "x-api-key: $HUB_CRON_KEY" https://www.nextwaveproduction.se/api/v1/hub/kor

# Säsongsplanerna, varje hel timme: 0 * * * *
curl -fsS -A "NextWave-schema/1.0" -X POST -H "x-api-key: $CRAFT_SEASON_KEY" https://www.nextwaveproduction.se/api/v1/craft/sasong/kor

# Rensningen av personuppgifter, 02.30 UTC varje natt: 30 2 * * *
curl -fsS -A "NextWave-schema/1.0" -X POST -H "x-api-key: $POC_RENSA_KEY" https://www.nextwaveproduction.se/api/v1/poc/rensa
```

`-A` behövs: sajten stoppar anrop med curls egen user-agent i produktion (botfiltret i `lib/bots.ts`). `-f` gör att
körningen syns som misslyckad i Railway om svaret inte är 2xx. Varje schema provas en gång för hand efter att det satts
upp, och svaret och loggen kontrolleras (se Loggar).

Med `DEMO_PASSWORD` påslaget måste schemats adress finnas bland de öppna adresserna (`OPEN` i `lib/access.ts`) för att
nå fram; där ska `/api/v1/craft/sasong/kor`, `/api/v1/hub/kor` och `/api/v1/poc/rensa` finnas.

## Personuppgifter

Kundens namn, e-post, telefon och adress finns i ordern så länge den behövs för leveransen och frågor om den. Sedan tas
de bort (`lib/poc/privacy.ts`):

- **Med tiden:** när ordern är skickad eller avbruten och inte ändrats på `POC_KUNDUPPGIFTER_MANADER` månader
  (standard 12). En order som aldrig blev klar rensas efter dubbelt så lång tid utan ändringar. Schemat kör det varje
  natt, högst 500 ordrar åt gången.
- **På begäran:** driften skickar kundens e-post till samma adress (Craft kan också, inloggad). Alla kundens avslutade ordrar rensas direkt. En
  pågående order rensas inte, eftersom adressen behövs för leveransen; den kommer tillbaka i svaret (`kept`), och
  begäran görs om när ordern är skickad eller avbruten.
- **Förslagen:** det en kund själv skrivit i sitt svar på ett förslag tas bort efter samma tid (`lib/b2b/gallring.ts`),
  liksom nya kunder som inget förslag gäller längre. Antalet kommer i svaret som `forslag`.

```sh
# Räkna först (torrkörning), sedan på riktigt.
curl -fsS -A "NextWave-drift/1.0" -X POST -H "x-api-key: $POC_RENSA_KEY" -H "content-type: application/json" \
  -d '{"email":"kunden@exempel.se","torr":true}' https://www.nextwaveproduction.se/api/v1/poc/rensa
curl -fsS -A "NextWave-drift/1.0" -X POST -H "x-api-key: $POC_RENSA_KEY" -H "content-type: application/json" \
  -d '{"email":"kunden@exempel.se"}' https://www.nextwaveproduction.se/api/v1/poc/rensa
```

Svaret är `{ dryRun, months, orders, numbers, more, kept? }`: hur många ordrar som rensades (eller skulle rensas) och
deras nummer. `?torr=1` eller `{"torr":true}` räknar bara.

Samma körning tar bort lagens namn och nummer ur beställningarna (`lib/b2b/gallring.ts`), lika många månader efter att
beställningen levererats eller avbrutits. Svaret har då `lagnamn`: antalet orderrader. Storlekarna, antalen och beloppen
finns kvar.

Det som tas bort ur ordern: namnet (ersätts med "Kunduppgifterna är borttagna"), e-post, telefon och adress. Samma
uppgifter byts mot "[borttaget]" i tidslinjens texter, i orsaken till att ordern avbröts och i producenternas
anteckningar, och spårningsnumren tas bort (de leder till adressen hos fraktbolaget). Producenternas kö läser kunden ur
ordern och visar alltså inte heller något. Ordern, raderna, beloppen, klubben och datumen finns kvar för statistiken.
Tidslinjen får en rad om när och varför uppgifterna togs bort.

**Klubbarnas adresser.** Mejlutkasten till klubbarna går till föreningens egna adresser – info@, kansli@, styrelsen@
och liknande på klubbens domän (`lib/poc/clubEmail.ts`) – aldrig till personliga adresser. Registrets paket är publikt
och har inga kontaktuppgifter, så adresserna ligger i databasen (`poc_club_emails`). De läggs in från datorn med
skrapningens filer: `POST /api/v1/craft/klubbmejl` med Crafts inloggning och `{ "clubs": { "<klubb-id>": [adresser] } }`
(högst 2 000 klubbar per anrop). Servern väljer om adresserna själv, och en klubb utan föreningsadress tas bort.
`GET` ger hur många klubbar som har adresser. Inlagt 27 november 2026: 1 422 klubbar.

Det som inte når hit och måste hanteras där: kopian i New Waves hubb och affärssystem (där Crafts bokföring sker), och
Intersports egen kopia av ordern. En begäran från en kund ska därför också gå vidare till dem. Säkerhetskopiorna
innehåller uppgifterna tills de gått ut (se nedan); spara därför inte egna dumpar längre än tre månader. Loggarna
innehåller ordernummer, klubb och belopp, men inte kundens namn, e-post eller adress.

## Säkerhetskopior

**Postgres.** På databastjänsten i Railway, fliken Backups: schemalägg dagliga och veckovisa kopior (Railway sparar
dagliga i 6 dygn, veckovisa i 27 och månadsvisa i 89). Ta också en manuell kopia före varje större ändring, till exempel
skarp start. Railways kopior försvinner om volymen tas bort, så ta en egen dump en gång i veckan och spara den utanför
Railway, krypterad:

```sh
# Databastjänstens publika adress finns i dess variabel DATABASE_PUBLIC_URL (Railway → Postgres → Variables).
# pg_dump måste vara minst samma version som servern.
pg_dump "$DATABASE_PUBLIC_URL" --format=custom --no-owner --file="nextwave-$(date +%F).dump"
```

Återställning görs i testmiljön först: `pg_restore --clean --if-exists --no-owner --dbname "$TESTMILJONS_DATABAS" fil.dump`.
Prova en återställning en gång i kvartalet, så att det är känt att kopiorna fungerar.

**Volymen `/app/.data`.** På appens tjänst, fliken Backups: samma schema (dagligt och veckovis). Det viktiga där är
filerna som sajten gjort och som inte går att göra om gratis (designer, mockuper, miljöbilder, varumärkespaket,
klubbmärken i hög upplösning). Ordrarna och jobben ligger i databasen, och produktionsfilerna byggs om ur den vid varje
nedladdning.

En återställning i Railway tar bort de kopior som är nyare än den som återställs: ta en manuell kopia av läget före,
om det inte är det som gått sönder.

## Testmiljö

En egen miljö i samma Railway-projekt (Environments → New Environment, kopia av `production`), med egen databas och
egen volym, kopplad till en egen gren (till exempel `test`) så att `main` inte påverkas. Skillnaderna mot produktionen:

- `HUB_MODE=simulerad`, eller `http` mot New Waves testhubb med testhubbens `HUB_API_URL` och `HUB_API_KEY`.
- `PUBLIC_BASE_URL` = testmiljöns adress, så att fillänkarna till testhubben pekar på testmiljön.
- Egna lösenord, nycklar och `POC_SESSION_SECRET` – aldrig produktionens.
- `DEMO_PASSWORD` påslaget.
- `ALERT_WEBHOOK_URL` till en egen testkanal, eller inte alls.

Lokalt: `npm run dev` med `.env.local` och databasen `nextwave_poc`. Provhubben (`scripts/hub-mock.mjs`) och provet av
hela kretsen (`scripts/hub-e2e.mjs`) körs mot den lokala servern.

## Larm

Allt som behöver en människa larmar: en order eller avbokning som inte kommer fram till hubben, hubben som inte svarat
på en knapp timme, hubben som saknar inställningar eller nekar nyckeln, lager och produkter som inte går att hämta.
Larmet skrivs alltid i loggen som `poc/larm [nyckel] text`, och med `ALERT_WEBHOOK_URL` skickas `{ "text": "…" }` dit,
högst en gång i timmen per larm (ett fel som upprepas varje minut dränker inte kanalen).

Slack: skapa en app med Incoming Webhooks i den kanal som ska få larmen, och sätt adressen i `ALERT_WEBHOOK_URL`. Andra
tjänster som tar emot `{ "text": … }` som JSON fungerar också.

Utöver det: slå på Railways aviseringar för misslyckade byggen och tjänster som kraschar (projektets inställningar), och
låt gärna en extern övervakning hämta `https://www.nextwaveproduction.se/robots.txt` varje minut – den är öppen och
svarar bara om sajten är uppe.

## Loggar

Railway-CLI:t, i repots mapp (inloggat och länkat till projektet):

```sh
railway logs --lines 400 --since 40m            # programmets logg
railway logs --http --lines 200 --since 40m     # anropen, med status och svarstid
railway logs --lines 2000 --since 24h | grep "poc/larm"
```

Raderna börjar med delen de kommer från: `poc/orders` (nya ordrar: nummer, klubb, affärssystemets nummer, summa),
`poc/larm` (larmen), `poc/hubb` (utkorgen och hämtningen), `poc/privacy` och `poc/rensa` (rensningen), `poc/content`
(modellanropen och deras kostnad), `poc/auth` (saknade lösenord och nycklar vid start). Loggarna sparas olika länge
beroende på Railway-planen; ladda ner det som behöver sparas längre.

## När hubben inte svarar

- **Butikens order tas emot ändå.** Den sparas, kunden får ordernummer och statussida, och en post läggs i utkorgen i
  samma transaktion. Ordern står som "mottagen" tills hubben bekräftat den.
- **Utkorgen försöker igen:** direkt, sedan efter 1, 5, 15, 30 och 60 minuter och därefter varje timme i ett dygn. Efter
  en knapp timme går larmet att hubben inte svarar. Efter sista försöket blir posten "misslyckad", ett larm går och Craft
  kan skicka igen från ordervyn. Avbokningar går samma väg.
- **Aldrig två ordrar:** varje försök bär samma `Idempotency-Key` (vårt ordernummer), och hubben ska svara som förra
  gången i stället för att lägga ordern igen. Därför börjar ordernumren aldrig om, inte heller efter att demodatan tagits
  bort.
- **Producenterna** får jobben först när hubben bekräftat ordern. Inget tillverkas utan bekräftelse.
- **Fel som inte blir bättre av nya försök** (hubben nekar posten med 4xx utom 408 och 429): posten blir "misslyckad"
  direkt och larmar. Svarar hubben 429 med `Retry-After` väntar utkorgen så länge.
- **Saknas hubbens inställningar** (adress eller nyckel), eller nekas nyckeln: allt väntar i utkorgen utan att försöken
  räknas, och ett larm går. När inställningen är rättad går posterna iväg av sig själva.
- **Lager:** utan lagersaldo från hubben säljs artikeln som i dag.
- **Om vår sajt ligger nere** når hubbens händelser och butikens ordrar inte fram; de behöver försöka igen från sin
  sida. Samma händelse två gånger behandlas bara en gång.

Det som har fastnat syns i Crafts ordervy (orderns status och hubbens svar) och på integrationssidan.

## Språken

Gränssnittet finns på svenska, norska, danska och tyska. Flaggan längst upp till höger byter språk; valet ligger i
kakan `nw-sprak` i ett år. Svenska är standard, och då laddas ingenting av det här.

- **Så fungerar det:** sidorna är skrivna på svenska som förut. När en sida ritas byts texterna i elementen mot
  ordbokens (`lib/oversatt`, kopplad i `tsconfig.json` med `jsxImportSource`). Text som inte finns i ordboken visas som
  den är: klubbnamn, varunamn, det någon har skrivit.
- **Det som aldrig översätts:** filer, API-svar, mejl, stick- och tryckunderlag. Klubbarnas material följer klubbens
  land (`lib/sprak.ts`), inte språket på skärmen. `translate="no"` på ett element lämnar dess text orörd.
- **En ny text:** skriv den på svenska i koden, lägg översättningen i `lib/oversatt/texter/nya.json` som
  `"svensk text": ["norska", "danska", "tyska"]` (eller `null` om den inte ska översättas) och kör

  ```sh
  node scripts/oversatt.mjs saknas   # vad som inte är översatt
  node scripts/oversatt.mjs bygg     # skriver ordböckerna i lib/oversatt/ordbok
  ```

  `tests/oversatt.test.ts` säger till om något saknas. Ord som kommer ur en lista eller databasen står i `ord.json`.
- **Skriv hela ord:** `${n === 1 ? "foto" : "foton"}`, inte `foto${n === 1 ? "" : "n"}`. En ändelse går inte att översätta.
- **En ny version av Next:** språket läses ur Nexts egen lagring (`lib/oversatt/server.ts`). Testerna säger till om den
  har flyttats.

## Skarp start: checklista

1. **Säkerhetskopior:** manuell kopia av Postgres och volymen i Railway, och en egen `pg_dump`. Schemalägg dagliga och
   veckovisa kopior.
2. **Miljövariablerna:** allt i fetstil ovan satt med nya, slumpade värden. `HUB_MODE=http` med den riktiga hubbens
   `HUB_API_URL`, `HUB_API_KEY` och `HUB_WEBHOOK_SECRET`. `PUBLIC_BASE_URL` rätt. `ERP_SIMULATE_FAIL` inte satt. Loggen
   vid start (`poc/auth`) säger inte att något saknas, och Crafts integrationssida visar hubben som klar.
3. **Botfiltret:** hubbens, Intersports och producenternas system når sina adresser i produktion (`lib/bots.ts` stoppar
   t.ex. `Java/`, `okhttp`, `axios`, `python-requests` och anrop utan user-agent). Prova med deras riktiga klienter.
4. **Öppna adresser:** med `DEMO_PASSWORD` påslaget finns `/api/v1/hub/kor`, `/api/v1/hub/webhook`, `/api/v1/hub/filer/`
   och `/api/v1/poc/rensa` i `OPEN` i `lib/access.ts`.
5. **Demodatan bort:** i tjänstens skal på Railway (`railway ssh`, där `DATABASE_URL` redan är satt), först som
   torrkörning:

   ```sh
   node node_modules/.bin/jiti scripts/poc-rensa-demodata.ts --produktion=<värdnamnet skriptet skriver ut>
   node node_modules/.bin/jiti scripts/poc-rensa-demodata.ts --ta-bort --produktion=<värdnamnet>
   ```

   Skriptet listar provordrarna, innehållspaketen, säsongsplanerna och vad som får stå kvar. Designerna och
   klubbprodukterna (det som ligger i shopparna) står kvar; `--med-designer` tar bort även dem om shopparna ska börja om
   tomma. Hubbens tabeller som hör till ordrarna följer med; andra står under "Rörs inte" och tas bara med `--även=`.
6. **Hela kedjan i testmiljön** mot New Waves testhubb: en order från butiken, bekräftelse, jobb hos stickeriet och
   tryckeriet, filerna nedladdade, status tillbaka till kunden, en avbokning. Sedan en riktig order i produktionen.
7. **Scheman** uppsatta och provade en gång var för hand: `/api/v1/hub/kor`, `/api/v1/craft/sasong/kor`,
   `/api/v1/poc/rensa` (först med `?torr=1`).
8. **Larmen:** `ALERT_WEBHOOK_URL` satt, och ett larm har kommit fram (till exempel i testmiljön med en felaktig
   `HUB_API_KEY`). Railways aviseringar påslagna.
9. **Personuppgifterna:** tiden i `POC_KUNDUPPGIFTER_MANADER` bestämd, vem som tar emot kundernas begäran och hur den
   går vidare till New Wave och Intersport.
10. **Inloggningarna** lämnade till Craft, stickeriet och tryckeriet på ett säkert sätt, och producenternas
    API-nycklar till den som kopplar deras system.
