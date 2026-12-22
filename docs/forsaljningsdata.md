# Försäljningsdata i Next Wave

Varifrån siffrorna under Översikt kommer, hur de räknas, och hur historik och försäljning från andra system kommer in.
Gäller varje bolag för sig: inget delas mellan bolagen.

## Källorna

| Källa | Vad | När den räknas |
| --- | --- | --- |
| Shop | Ordrarna från klubbarnas shoppar och de anslutna webbshopparna | Från att ordern tas emot. Avbrutna räknas inte |
| Beställningar | Beställningarna från portalen och Beställningar | Från den dag de bekräftas. Utkast, nekade och avbrutna räknas inte |
| Inläst | Historik ur en fil, eller rader från ett anslutet system | När klubben är känd. Avbrutna och borträttade rader räknas inte |

- Alla belopp är exklusive moms och utan frakt. Shoppens priser är med moms och räknas om.
- En beställning där priset sätts av New Wave räknas i antal men inte i belopp. Hur många det gäller står bredvid.
- En publicerad artikel är en klubbprodukt som ligger ute i klubbens shop. Den som är godkänd men inte uppladdad till
  New Wave än räknas för sig, som "väntar på uppladdning".
- Perioden innan är lika många dagar, direkt före den valda.
- Översikten, klubbens sida, jämförelsen, möjligheterna, portalen och Excel läser samma rader (`lib/forsaljning/rader.ts`).

## Läsa in en fil

Översikt → Inläst data → Läs in fil. Kräver behörigheten att hantera användare (administratören). Excel (`.xlsx`) eller
CSV, högst 25 MB och 200 000 rader i taget.

1. Kolumnerna gissas ur rubrikerna och går att ändra. Datum, klubb, artikel och antal behövs. Belopp, ordernummer,
   artikelns namn, storlek, färg, status och valuta är valfria. Beloppet kan gälla raden eller styck, med eller utan moms.
2. Innan något sparas står det hur många rader som är nya, som ersätter äldre, som redan är inlästa, som saknar klubb
   eller artikel och som inte går att läsa, med radnumret i filen.
3. Klubbar och artiklar som inte gick att para ihop står i en lista. Ett val gäller alla rader med samma text, också i
   nästa fil. Rader utan klubb räknas inte förrän klubben är vald. En artikel som ingen känner igen räknas under det
   namn den har i filen.
4. En inläsning går att ångra. Raderna tas bort, och det de ersatte gäller igen.

Filen sparas inte, bara de kopplade kolumnerna. Kundens namn, adress, e-post och telefon läses aldrig.

## Samma rad räknas aldrig två gånger

- En rad känns igen på ordernumret, dagen, klubben, artikeln och storleken. Kommer den igen med ett annat antal eller
  belopp gäller den senaste. Utan ordernummer känns den igen på dag, klubb, artikel, storlek, antal och belopp.
- Två likadana rader i samma fil är två rader.
- Finns ordernumret redan som order eller beställning i Next Wave för samma klubb räknas den inlästa raden inte. Next
  Waves läge gäller: en order som avbrutits eller nekats här räknas inte heller när den står i en fil.
- En order som avbrutits läses in en gång till med statusen avbruten. Då försvinner den ur siffrorna.

## Ett anslutet system

En extern webbshop eller ett ordersystem skickar sina rader till `POST /api/v1/forsaljning` med egen nyckel. Nyckeln
skapas under Översikt → Inläst data → Anslut system och visas en gång. Den går att byta och stänga av, och gäller bara
bolaget den skapades i. Beskrivningen (OpenAPI) ligger öppet på `/api/v1/forsaljning/openapi` (`docs/forsaljning-api.yaml`).

- Skicka hela ordern i samma anrop, med alla dess rader. Skicka den igen när den ändras eller avbryts. En rad som inte
  längre står med räknas inte (`removed` i svaret). Avvisas någon av orderns rader står de gamla kvar tills ordern
  kommer hel.
- En gång i timmen räcker. Högst 5 000 rader per anrop.
- Svaret säger hur många rader som är nya, ändrade, oförändrade, borttagna och nekade, och hur många som saknar klubb
  eller artikel. De nekade står också på dygnets inläsning under Inläst data.
- `GET /api/v1/forsaljning` ger senast mottaget och andelen ihopparade rader, för övervakning.

## Datakvaliteten

Under Inläst data står när något senast lästes in, antalet rader och hur stor andel som är ihopparad med både klubb och
artikel. Avbrutna och borttagna rader är inte med. Andelen och dagen står också vid källan på Översikt. Finns rader utan
klubb står det under Väntar på er.

## Vem som ser vad

| Vem | Vad |
| --- | --- |
| Med rapporter (inte spärrad till klubbar) | Översikt, för de bolag personen är medlem i |
| Säljare med rapporter | Försäljning i portalen, för sina klubbar |
| Klubb | Försäljning i portalen, för sin klubb, utan partnernas beställningar |
| Partner | Försäljning i portalen, bara sina egna och sitt företags beställningar |
| Utan "Se priser" | Samma siffror i antal. Beloppen lämnar aldrig servern, heller inte i Excel |
| Administratören | Läser in, rättar, ångrar och ansluter system |
