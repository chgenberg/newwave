# Egna produkter

Produkter som inte finns i New Waves sortiment, t.ex. en halsduk eller en mössa från lager, en flaska eller en mugg.
En administratör lägger in dem under Produkter. De väljs i klubbkollektionen bredvid New Waves plagg och går samma väg:
mockup per klubb, granskning, publicering, order, produktionsfil, export, kanalflöde, bildmallar (`docs/bildmallar.md`) och material.

## Så hänger det ihop

- `lib/egna/lager.ts` – produkterna, kategorierna och reglerna i databasen (`lib/egna/schema.ts`), lästa till minnet så
  att katalogen kan vara synkron. Utan rader i tabellerna är allt som förut.
- `lib/egna/bas.ts` – produkten som basplagg i flödet. Basens id är `egen-<id>.<version>`: en klubbprodukt pekar på sin
  version, så att det som är publicerat och beställt står still när produkten ändras.
- `lib/egna/motiv.ts` och `bild.ts` – motivet lagt i ytan efter tekniken: måttet, emblemets botten och kant, antalet
  färger, minsta linje och minsta text. Det som inte går att tillverka stoppas med skälet; den som får godkänna kan häva
  stoppet med en motivering, för de klubbar som visades i förhandsvisningen.
  Linjer under gränsen görs bredare eller tas bort. Försvinner detaljer står motivet som "Förenklat motiv" i
  förhandsvisningen, med bilden av motivet i produktionsfilen intill; försvinner fler än 15 (`MAX_BORTA`) stoppas det.
- `lib/egna/filer.ts` – produktionsfilerna: vävt emblem, broderi, gravyr och tampongtryck som vektor (PDF och SVG) i
  exakt mått med placeringsbild, och färglista (hex och närmaste PMS) när motivet har flera färger. Transfer som PDF.
- En stickad halsduk som egen produkt har inga foton eller ytor: den stickas av samma motor som klubbhalsduken.

## Reglerna per teknik

Standardvärdena i `lib/egna/typer.ts` (`REGELFORSLAG`) är våra förslag och kommer inte från New Wave. De ändras och
bekräftas under Produkter → Kategorier och regler, för alla kategorier eller en. En produkt behåller reglerna den
skapades med. Gravyr är alltid en färg, och ett vävt emblem har minst två (bottnen och kanten).

## Dold

En dold produkt säljs inte någonstans: den går inte att välja i kollektionen och försvinner ur shopparna, beställningen,
klubbens sida, förslagen och kanalflödet. Det som redan är beställt står kvar och går att tillverka. När produkten visas
igen är allt tillbaka. En produkt som används döljs när någon tar bort den.

## Pris

Ett pris på produkten är shoppriset inklusive moms, och beställningen räknar sitt pris ur det. Utan pris går produkten
att skapa men inte att köpa i shoppen, och beställningen säger "Pris saknas". Första gången priset sätts får de klubbprodukter som saknar
pris det; ett pris som finns rörs inte.

## Behörighet

Produkterna, kategorierna och reglerna ändras av den som får hantera användarna, i sitt eget bolag, och varje ändring
står i händelserna under Användare. Bilden på en egen produkt syns för bolagets personal, och för klubben, partnern och
säljaren när den är publicerad hos en klubb de har. Produktionsfilerna hämtas bara av personalen.

## Gränser

- En egen produkt skickas aldrig till New Waves produkt-API eller orderflöde: där finns ingen artikel. Den är märkt "Egen
  produkt" i beställningen och i Excel, och en shoporder till affärssystemet har `ownProduct` på raden.
- Ingen broderimaskinfil (DST) görs. Brodören får vektorunderlaget och digitaliserar det.
- Artikelnumret är unikt i hela plattformen och går inte att ändra.
