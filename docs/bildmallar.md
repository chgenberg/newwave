# Bildmallarna

Produktbilder av riktiga foton, utan AI. En mall är ett foto med uppritade ytor. Välj mall, klubbar och vad som ska ligga
på ytorna, kör, granska, godkänn och hämta. Bilderna ligger under Bildmallar i Crafts dashboard, och de godkända når
säljaren och partnern under Material i portalen.

**Bilderna är till för visning.** Produktionsfilen byggs aldrig av dem. Varje fil heter `…-visning…` och har samma sak
i sina metadata (`somVisning` i `lib/bildmallar/motor.ts`), så att den går att känna igen hos ett tryckeri. Tryckfilerna
görs av samma wordmark och märke, från originalen, se `lib/nwg/filer.ts` och `lib/egna/filer.ts`.

## Det som går att visa

| Produkt | Håller | Tänk på |
|---|---|---|
| Tröjor, hoodies, jackor, byxor | fram, rygg, ärm och sida, ljust och mörkt | veck och skuggor kommer från fotot |
| Keps och mössa | tryck, brodyr och vävt emblem på panelen eller vikningen | formen "Böjd" |
| Mugg, flaska, termos | tampongtryck och gravyr i en färg, transfer i flera | formen "Rund"; vinkeln när fotot är taget uppifrån |
| Tygkasse, handduk, vimpel | tryck på hela ytan | sömmar och handtag målas bort med masken |
| Halsduk | klubbens godkända halsduk maska för maska, eller ett eget motiv | mönstret görs i halsduksflödet; utan godkänd halsduk blir klubben ett undantag |

- **Motivet:** wordmarket (även med ändrade delar), märket, en sparad design, text och uppladdad grafik, var för sig
  eller flera i samma yta. Varje yta kan ha sitt eget. Texten tar `{klubb}`, `{ort}`, `{år}`, `{smeknamn}`, `{sport}`
  och `{kortnamn}`; saknar klubben uppgiften blir den ett undantag i körningen i stället för en tom rad. Orten finns
  för nästan alla klubbar i registret, grundåret bara för ungefär var nionde.
- **Färgen:** klubbens tre färger, vitt, svart eller en vald. Är klubbfärgens kontrast mot plagget under 3:1 byts den
  mot en som syns. Vitt, svart och en vald färg behålls, och klubben blir ett undantag när kontrasten är under 2:1.
- **Grupper:** upp till åtta frilagda foton i samma bild, i sin inbördes storlek, med skugga mot golv eller vägg. Byggs
  gruppen om följer det som ändrats på ytorna med produkten.
- **Närbild:** ett utsnitt ur ett foto, i fotots egen upplösning, med broderiets trådar och halsdukens maskor.

## Det som krävs av ett foto

| Till | Krav |
|---|---|
| Alla mallar | JPEG, PNG eller WEBP, högst 9 MB och 8 000 px, helst 3 000 px på långsidan. Plagget omärkt där motivet ska ligga |
| Ljus och skugga | mjukt ljus från sidan, så att vecken syns utan att bli svarta eller vita |
| Grupp | jämn bakgrund, och hela produkten med luft runt om |
| Grupp på färgad bakgrund | en vit produkt ska vara fotad mot grått, inte vitt |
| Närbild | minst 1 000 px på kortaste sidan, i utsnittet eller det uppladdade fotot; för affisch och presentation minst 3 000 px |
| Rätt storlek | produktens mått. New Waves plagg och de egna produkterna har dem; för ett annat foto ställs höjden in i gruppen |

Ett foto som inte duger får ett nej med skälet. Det förstoras inte till en suddig bild.

## Gränserna

- Motivet följer tyget där det syns i fotot. Ett djupt veck som gömmer en del av ytan måste maskas för hand.
- I en grupp följer fotots egen skugga på bottnen med som skugga, för mörka och färgade produkter hela vägen in. En vit
  produkt på vit botten går inte att skilja helt från sin skugga: på färgad bakgrund kan små ljusa flisor bli kvar under
  den, och hålet i ett vitt handtag eller inne i ett smalt band kan förbli vitt.
- En närbild av ett vanligt produktfoto räcker till webbshop, kvadrat och nyhetsbrev. Format den inte fyller skarpt erbjuds inte.
- Små bokstäver på grovt stickat blir svårlästa, precis som på riktigt.
- Rygg och sidor finns bara för de plagg och färger där New Waves foto redan ligger på volymen. Inget hämtas utifrån.
- Den som är med på en bild byts inte ut och ändras inte. Bara ytorna på plagget ritas om.
- Märket läggs utan sin botten: den godkända vektorn, annars bilden med en ljus, jämn botten borttagen. Ett märke som
  bara finns på en färgad ruta får rutan med. Mallar från innan lägger bilden av märket som den är, tills ytans motiv
  väljs om.

## Rätten till fotot

Ett eget foto får typ, rätt att använda, fotograf eller källa, och ett sista datum när det finns ett. När datumet har
passerat går mallen inte att köra, inte i en grupp eller en närbild heller, och bilderna som redan är gjorda går inte att
hämta, varken här eller i portalen. I exporten av bolaget är fotot och bilderna utelämnade, och det står i `mall.json` och
`innehall.csv`. De står under "Utgångna" i listan. En grupp får det tidigaste datumet av sina foton.
Ändras rätten till ett foto följer det med till närbilderna och grupperna som gjordes av det. Varje ändring står i
händelserna.

## Körningen

- Klubbarna ritas en i taget medan sidan är öppen. Stängs den fortsätter körningen när sidan öppnas igen.
- Undantagen samlas per skäl, med antalet. De stoppar inte resten.
- Zipfilen har högst 100 klubbar. Är de godkända fler blir det en fil per hundra, och varje klubb har sin mapp.
- En bild som hämtas innan den är godkänd slutar på `-ej-godkand`.
- En vanlig bild tar ungefär 1 MB på volymen, en grupp upp till 5 MB. Körningen stannar när mindre än 500 MB är ledigt.
- "Ta bort körningen" tar bort bilderna också från portalen. Tas mallen bort följer dess körningar och bilder med.
- Raderas en klubb tas dess bilder bort ur alla körningar. Raderas bolagets material går alla körningar, men mallarna står kvar.

## Formaten

| Format | Storlek |
|---|---|
| Webbshop | 2048 × 2048 |
| Inlägg 4:5 | 2160 × 2700 |
| Inlägg 1:1 | 2160 × 2160 |
| Story | 2160 × 3840 |
| Affisch (A4, 300 dpi) | 2480 × 3508 |
| Nyhetsbrev | 1200 × 800 |
| Säljpresentation 16:9 | 3840 × 2160 |

Produkten visas hel. Person- och miljöbilder fyller formatet, med motivet i bild.

## Så hänger det ihop

- `lib/bildmallar/motor.ts` – ytorna och bilden. Själva läggningen på tyget är `lib/newwave/printSurface.ts`, som
  klubbflödet också använder.
- `lib/bildmallar/motivdel.ts` och `motiv.ts` – motivets delar, fälten, färgerna och kontrasten.
- `lib/bildmallar/frilagg.ts`, `uppstallning.ts` och `grupp.ts` – friläggningen, platserna och gruppbilden.
- `lib/bildmallar/detalj.ts` – närbilden och vilka format den räcker till.
- `lib/bildmallar/mallar.ts` – mallarna i databasen, importen ur New Waves foton och rätten.
- `lib/bildmallar/korning.ts` – körningen över klubbarna, godkännandet, zipfilen och det portalen och säljmaterialet
  hämtar.

Alla nya fält är valfria, och en mall utan dem ritas som förut.
