# Stickkedjan: från kundens order till stickeriet

Hur en stickad halsduk går från en kunds order till stickeriets maskin, vad som är byggt och vad stickeriets egna system
behöver. Halsduken i klubbflödet slås på per bolag, se `docs/drift.md`.

## Vägen

1. **Ordern.** En ansluten kanal lägger den med sin nyckel: `POST /api/v1/orders` (`docs/kanal-api.yaml`). Varje
   personlig halsduk är en egen orderrad med `personlig`: namn och nummer, eller en egen text på högst två rader. Förhandsbilden är
   `GET /api/v1/halsduk/personlig`. Klubbens inloggade beställning (`/bestall`) gör samma sorts rader ur lagets lista.
2. **Kontrollen.** Innan ordern tas emot stickas halsduken med kundens text i motorn och prövas mot stickeriets regler:
   bokstäverna minst 15 mm höga, antalet garner per halsduk och per varv, marginalen mot vikningen och bolagets spärrade ord.
   Går det inte svarar API:et 400 med raden och skälet. Det finns alltså ingen fast gräns för antalet bokstäver: den
   följer av typsnittet, texten och halsdukens design.
3. **Affärssystemet.** Ordern går till hubben (`docs/hubb-api.yaml`). När den är bekräftad delas den i ett jobb per
   producent; halsdukarna går till stickeriet.
4. **Underlaget.** Filerna byggs av sig själva, en omgång per personlig rad (`01-…`, `02-…`). Ingen på bolaget behöver
   göra något. Går en fil inte att bygga larmar plattformen bolaget och jobbet visar det.
5. **Stickeriet.** Jobbet ligger i kön på `/producent/stickeri` med kundens text på raden, och samma sak finns i
   producent-API:et. Alla filer laddas ner som en zip.
6. **Tillbaka.** Stickeriet sätter status (accepterad, i produktion, skickad med spårningsnummer, eller fel med en
   anteckning), i kön eller genom API:et. Orderns status följer med och syns för kanalen, kunden och bolaget.

## Filerna för varje halsduk

| Fil | Vad |
|---|---|
| `…-240x1210.bmp` | Maskinfilen: 240 × 1 210, 8 bitar, en bildpunkt per maska, i garnernas egna färger |
| `…-korrektur.png` | Fram- och baksidan som de ser ut stickade |
| `stickorder.pdf` | Specifikationen på en sida: garner, maskininställning och kontroller |
| `garn.csv` | Garnlistan med närmaste Pantone, antal maskor och andel. Med ett färgpaket också garnets namn och kod |
| `stickorder.json` | Samma uppgifter, maskinläsbart |
| `LAS-MIG.txt` | Kort om filerna |

**Formatet är BMP, inget annat.** Plattformen skriver inte PAT och inte MOF, och visar det inte som ett val någonstans.
BMP är formatet som stickeriet läser in och matar maskinen från. Vill stickeriet ha PAT eller MOF direkt behövs
formatets beskrivning, eller provfiler från deras program för en halsduk som också finns som BMP, och en provkörning i
maskinen. Tills dess görs steget från BMP till maskinens eget format i stickeriets program, som i dag.

## Producent-API:et

Nyckeln är `PRODUCER_KEY_STICKERI`, i huvudet `x-api-key`. Inloggningen till kön är `STICKERI_PASSWORD` på `/logga-in`.

| Anrop | Vad |
|---|---|
| `GET /api/v1/producers/stickeri/jobs?status=ny` | Kön |
| `GET /api/v1/producers/stickeri/jobs/{id}` | Jobbet: raderna, kundens text och filerna |
| `GET /api/v1/producers/stickeri/jobs/{id}/files` | Alla filer i en zip |
| `GET /api/v1/producers/stickeri/jobs/{id}/files/{namn}` | En fil |
| `POST /api/v1/producers/stickeri/jobs/{id}/status` | `{ status, note?, tracking? }` |

## Det som kräver stickeriets system

Det här är inte byggt, för att det beror på vad stickeriet har. Inget av det är antaget i koden.

- **Vem hämtar.** I dag hämtar stickeriet: i kön, eller med API:et ovan. Ska filerna i stället skickas till en mapp, en
  SFTP-server eller deras affärssystem behövs adressen, inloggningen och hur de vill ha filerna namngivna.
- **Status ur maskinen.** Statusen sätts av en person i kön eller av ett anrop från deras system. Vilka lägen deras
  system har, och vad de ska motsvara här, måste de lämna.
- **Garnets lager.** Färgpaketen säger vilka garner som finns i sortimentet, inte vad som finns hemma.
- **Orderns ordning.** Halsdukarna ligger en och en i jobbet. Ska flera köras efter varandra i samma garn, för att
  slippa byta garn, behövs deras regler för det.
- **Maskinens format**, se ovan.

## Halsdukar ur halsduksagenten och generatorn

De sparas på sidan Halsdukar under bolaget och kan läggas till i klubbkollektionen för klubben de är gjorda för. De
stickas maska för maska som de sparades: BMP-filen från en order utan egen text är densamma som i agentens eller
generatorns paket (`tests/halsduk-sparade.test.ts`). De behåller sina egna garner också när bolaget har valt ett
färgpaket, och förhandsvisningen säger det när garnerna inte finns i paketet.
