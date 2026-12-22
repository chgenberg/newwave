# Egna produkter

Produkter som inte finns i New Waves sortiment, t.ex. en halsduk eller en mössa från lager, en flaska eller en mugg.
En administratör lägger in dem under Produkter. De väljs i klubbkollektionen bredvid New Waves plagg och går samma väg:
mockup per klubb, granskning, publicering, order, produktionsfil, export, kanalflöde, bildmallar och material.

## Så hänger det ihop

- `lib/egna/lager.ts` – produkterna, kategorierna och reglerna i databasen (`lib/egna/schema.ts`), lästa till minnet så
  att katalogen kan vara synkron. Utan rader i tabellerna är allt som förut.
- `lib/egna/bas.ts` – produkten som basplagg i flödet. Basens id är `egen-<id>.<version>`: en klubbprodukt pekar på sin
  version, så att det som är publicerat och beställt står still när produkten ändras.
- `lib/egna/motiv.ts` och `bild.ts` – motivet lagt i ytan efter tekniken: måttet, emblemets botten och kant, antalet
  färger, minsta linje och minsta text. Det som inte går att tillverka stoppas med skälet; den som får godkänna kan häva
  stoppet med en motivering.
- `lib/egna/filer.ts` – produktionsfilerna: vävt emblem, broderi, gravyr och tampongtryck som vektor (PDF och SVG) i
  exakt mått med placeringsbild, och färglista (hex och närmaste PMS) när motivet har flera färger. Transfer som PDF.
- En stickad halsduk som egen produkt har inga foton eller ytor: den stickas av samma motor som klubbhalsduken.

## Reglerna per teknik

Standardvärdena i `lib/egna/typer.ts` (`REGELFORSLAG`) är våra förslag och kommer inte från New Wave. De ändras och
bekräftas under Produkter → Kategorier och regler, för alla kategorier eller en. En produkt behåller reglerna den
skapades med.

## Gränser

- En egen produkt skickas aldrig till New Waves produkt-API: där finns ingen artikel. Den är märkt "Egen produkt" i
  beställningen, och ordern till affärssystemet har `ownProduct` på raden.
- Ingen broderimaskinfil (DST) görs. Brodören får vektorunderlaget och digitaliserar det.
- Artikelnumret är unikt i hela plattformen och går inte att ändra. En produkt som används göms när den tas bort.
