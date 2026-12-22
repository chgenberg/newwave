# Beställningar, behörighet och bolag

För New Wave och den som sköter driften: hur bulk- och B2B-beställningarna hanterar pris, lager, status, avvikelser
och godkännanden, och hur de hänger ihop med inloggningen. Miljövariablerna och anropen står i `docs/drift.md`.

## Vem gör vad

| Roll | Arbetar i | Når |
| --- | --- | --- |
| Administratör, designer, granskare, läsare | Dashboarden (`/newwave/craft`) | Bolagets klubbar |
| Säljare | Portalen (`/portal`) | Sina klubbar, med allas ordrar för dem |
| Partner | Portalen | Sina klubbar, med egna och det egna företagets ordrar |
| Klubb | Portalen | Klubben, med klubbens ordrar utom partnernas |

- Rollen ges per bolag. Rättigheterna Redigera, Godkänna, Publicera, Göra förslag, Beställa och Se priser går att slå
  av och på för varje person under Användare. En roll som bara når sina klubbar kan aldrig få redigera, godkänna eller
  publicera.
- En partner eller klubb kan läggas upp som företag med flera användare. Företaget har klubbarna och prislistan.
- Den som hör till flera bolag väljer bolag vid inloggningen och byter i menyn. Designer, produkter i shopparna, ordrar,
  priser, material och förslag hör till ett bolag. Klubbregistret, tryckytorna och AI-inställningarna är gemensamma, och
  det står på sidan Bolaget.
- På sidan Bolaget väljs klubbarna, produkterna och vart bolaget publicerar: shopparna, New Wave och mejlen till
  klubbarna. Utan val gäller allt.
- Inloggningen är Microsoft (Entra ID, med roller ur approller eller grupper) eller en engångslänk i mejlet. Servern
  kontrollerar rollen, rättigheten, bolaget och klubben vid varje sida och anrop.

## Pris och minsta antal

Priset räknas på servern, exklusive moms, i den här ordningen:

1. kundens prislista: priset för artikeln, annars listans rabatt på bolagets pris
2. bolagets prislista
3. klubbshoppens pris utan moms, med bolagets rabatt
4. annars inget pris: ordern säger att New Wave sätter det

En kundprislista gäller ett företag eller en klubb. En klubbs lista används aldrig för en partner. Minsta antal gäller
per produkt över alla storlekar, och en order under det går inte att bekräfta. Priserna sparas i ordern när den
bekräftas och ändras inte av att listan ändras. Moms och villkor visas i sammanställningen före bekräftelsen.

## Namn och nummer

- Tillvalet slås på under designens Fler val: per plagg, för alla klubbar eller en, med namn, nummer eller båda. Plats,
  typsnitt, storlek och färg väljs där. Det är av tills någon slår på det.
- I beställningen skrivs lagets lista in rad för rad, klistras in eller laddas upp som Excel eller CSV: storlek, namn,
  nummer och antal. Kolumnerna får ligga i vilken ordning som helst.
- Servern kontrollerar varje rad: längden, att typsnittet har tecknen, att storleken finns och att trycket ryms. Det
  finns ingen kontroll av olämpliga ord. En rad med storlek men utan namn och nummer tas inte emot.
- Personalen hämtar tryckfilerna på orderns sida: en PDF per person och ett blad med vem som får vad
  (`GET /api/v1/b2b/ordrar/{id}/tryckfiler`).
- Trycket sparas med raden som det var när ordern lades. Ändras tillvalet senare ändras inte ordern.
- Namnen tas bort när tiden har gått ut efter leveransen eller avbeställningen (docs/drift.md, gallringen).

## Lager

- Saldot kommer från New Wave per artikel, färg och storlek (`POST /api/v1/hub/webhook`, eller hämtat av oss). En
  artikel utan saldo går att beställa utan besked om lager.
- Räcker saldot inte visas vilka rader det gäller, hur många som finns och när fler väntas. Beställaren ändrar eller
  godtar att resten restnoteras. Antalet som saknas följer med ordern.
- Ordern räknas av när den är bekräftad, och lämnas tillbaka när den avbryts eller nekas. Ett nytt saldo från New Wave
  ersätter det vi räknat av.

## Godkännande

- Personalens egna ordrar bekräftas direkt. En klubbs, säljares eller partners order väntar på den som får godkänna.
  Under Villkor går det att släppa igenom ordrar upp till ett belopp.
- Antalet som väntar syns i menyn och på översikten. Är mejl inställt får de som får godkänna ett mejl.
- Den som godkänner kan skicka tillbaka ordern med det som ska rättas. Beställaren ändrar den och skickar om den.

## Orderns lägen

| Läge | Betyder |
| --- | --- |
| Utkast | Sparad, inte bekräftad |
| Att godkänna | Bekräftad av beställaren |
| Behöver rättas | Skickad tillbaka med ett skäl |
| Bekräftad | Godkänd, på väg till New Waves orderflöde |
| Skickad | Mottagen av orderflödet, med New Waves ordernummer |
| Behandlas, På väg, Levererad | New Waves besked, med transportör, kollinummer och länk |
| Avvikelse | Orderflödet har sagt nej, med skälet |
| Avbruten | Avbruten av beställaren, personalen eller New Wave |

Lägena efter Bekräftad kommer från New Wave (`POST /api/v1/b2b/status`) eller sätts för hand på orderns sida. Samma
besked två gånger räknas en gång. Ett besked som är äldre än det senaste sparas i händelserna men flyttar inte ordern.

## Avvikelser

- Säger orderflödet nej blir ordern Avvikelse. Personalen ändrar den, skickar den igen oförändrad eller avbryter den.
  Varje omsändning får ett nytt revisionsnummer, så att den inte räknas som samma sändning.
- Svarar orderflödet inte ligger ordern kvar som Bekräftad och skickas igen av sig själv.
- Varje steg står i orderns händelser med tid och person.

## Det som skickas

Per rad: artikel, New Waves artikelnummer och SKU, plaggets färg och storlek, antal, antal som saknas i lager, pris och
trycket (design, version, texter, yta, metod, mått och tryckfil). Därtill klubben, mottagaren, leveransadressen,
referensen och anteckningen. Fälten står i `tillFlodet` i `lib/b2b/flode.ts` och anpassas när New Waves format är
bestämt. Samma uppgifter går att hämta som Excel, för en order eller alla.

Egna produkter (`docs/egna-produkter.md`) finns inte hos New Wave och skickas aldrig. I en order med båda lämnas raderna
ute, summan räknas på det som skickas och `ownProductLines` säger hur många rader som ligger kvar. En order med bara egna
produkter skickas inte alls: personalen hämtar produktionsfilerna i ordern och sätter läget för hand.
