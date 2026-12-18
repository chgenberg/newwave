# Mallen: Next Waves utseende på alla sidor

Från 18 december 2026 har varje sida i Next Wave samma utseende som Merchins återförsäljardashboard ("mallen"), med New Waves färger. Allt nytt byggs likadant.

## Grunden (rör den inte utan att säga till)

| Var | Vad |
|---|---|
| `app/globals.css`, avsnittet Mallen | Variablerna (`--m-*`) och byggstenarna (`m-*`) |
| `components/newwave/mall/DashRam.tsx` | Ramen: menyn till vänster, raden överst (Sök och hoppa, huvudknappen), kontot, telefonens huvud och meny |
| `components/newwave/mall/Sidhuvud.tsx` | `Sidhuvud` (den lilla raden och rubriken, knapparna till höger) och `Kort` (ett kort med rubrik och lista) |
| `components/newwave/mall/Ruta.tsx` | `Ruta` (rutan från höger), `Kryss`, `Punkter`, `useStangRuta` |
| `components/newwave/DashShell.tsx` | Dashboardernas skal; layouterna ger den menyn |
| `app/layout.tsx` | Typsnitten: Schibsted Grotesk (`--font-nw`), JetBrains Mono (`--font-mall-mono`), Fragment Mono (`--font-nw-mono`) |

## Byggstenarna

- **Text:** `m-oga` (den lilla raden med strecket), `m-oga-utan`, `m-rubrik` (sidans rubrik, `em` i accentfärg), `m-rubrik2` (kortets rubrik), `m-dam` (dämpad text), `m-tal` (nyckeltal), `m-varde` (den stora siffran), `m-fel`, `m-lank`.
- **Kort:** `m-kort` (vitt med en tunn ring, radie 20), `m-kort-lyft` (lyfter vid hovring), `m-stor` (det mörka kortet för den stora siffran), `m-bild` (vit ruta bakom en produktbild, bilden hel), `m-etikett`.
- **Knappar:** `m-pill` (huvudknappen i portalens färg, en per vy; ramen har redan en överst), `m-knapp` (svart), `m-knapp-tyst` (bara en ram), storlekar `m-liten` och `m-bred`, `m-rund` (rund med en symbol: pil, kryss, tre punkter), `m-kryss`, `m-fara`.
- **Märken:** `m-marke` med `m-gron`, `m-orange`, `m-rosa`, `m-bla`, `m-gra`, `m-lila`, `m-gul`, `m-rod`; `m-antal` (ett tal), `m-prick` (något väntar).
- **Listor:** `m-lista` på kortet, `m-list-huvud`, `m-rad` (66 px, linje överst; sätt `grid-template-columns` med Tailwind), `m-rad-klick`, `m-th` (rubrikraden i mono), `m-tomt`. Riktiga tabeller: `m-tabell` (rubrikerna i mono, raderna 66 px, `tr[data-klick]`). Uppgifter: `m-uppgifter` med `div > dt + dd`.
- **Filter och val:** `m-verktyg`, `m-filter` (en grupp piller; det valda har `aria-pressed="true"` eller `aria-current`), `m-sok` (sökfält), `m-val` (valbara piller).
- **Fält:** `m-falt` (label i mono över fältet), `m-in` (ett ensamt fält), `m-brytare` (`role="switch"` med `aria-checked`).
- **Rutor:** `m-skugga`, `m-ruta`, `m-ruta-bred`, `m-rut-huvud`, `m-rut-titel`. Använd komponenten `Ruta`: med `knapp` öppnar den sig själv, utan `knapp` styrs den med `oppen` och `onStang`.
- **Väntan, besked, rörelse:** `m-vanta` (en linje som glider längs nederkanten), `m-besked` (beskedet nere i mitten), `m-upp` med `--i` (delarna kommer in en i taget).

Variablerna: `--m-bg` (sidans botten #F4F4F2), `--m-surface` (kort, vitt), `--m-tint`, `--m-ink` (#111), `--m-muted` (#6F6B63), `--m-accent` (portalens färg, `--club`), `--m-line`, `--m-line-2`, `--m-hov`, `--m-falt`, `--m-danger`, märkenas `--m-<färg>-bg` och `--m-<färg>`, formerna `--m-r` (20), `--m-r-sm` (12), `--m-r-pill`, rörelsen `--m-ease`, typsnitten `--m-sans` och `--m-mono`.

## Sidans form

```tsx
<div className="m-sida">
  <Sidhuvud oga="Försäljning" titel="Ordrar">{/* knappar, t.ex. <a className="m-knapp"> */}</Sidhuvud>
  <div className="m-verktyg">{/* m-filter, m-sok */}</div>
  <Kort rubrik="…" slut={<span className="m-antal">3</span>}>
    <div className="m-rad m-th grid-cols-[…]">…</div>
    <ul>{/* <li className="m-rad grid-cols-[…]"> */}</ul>
  </Kort>
</div>
```

- Den lilla raden (`oga`) är menygruppens namn (Skapa, Försäljning, Insikter, Inställningar) eller dagen. Ingen brödsmula.
- Rubriken är sidans namn i menyn, eller en mening med en del i accentfärg (`<em>`).
- Kort i ett rutnät med 14 px mellanrum. Listor är rader i ett kort; en rad man kan klicka på har en rund pil längst till höger.
- Tom lista: en kort rad i `m-tomt` ("Inga ordrar än.").

## Regler

1. **Ingen funktion försvinner.** Varje knapp, fält, flöde, länk och läge finns kvar och gör samma sak. Ändra aldrig logik, anrop, serveråtgärder eller data för att få till utseendet. `data-*`-attribut och id som prov och skript letar efter står kvar.
2. **Förklarande text tas bort:** ingresser, hjälptexter under knappar och fält, "så här fungerar det", info-frågetecken med förklaringar. **Kvar står** etiketter, värden, lägen, felbesked och varningar, frågor före något som inte går att ångra, det lagen kräver (AI-märkning av bilder, priser med moms eller exkl. moms).
3. **En väg per funktion.** Samma sak på två ställen i samma vy tas bort på det ena. Det som behövs sällan ligger bakom ett klick (`Ruta`, en knapp med tre punkter, Fler val), inte framme. Skriv i rapporten varje knapp och väg som flyttades, och var den nås nu.
4. **Inga färgkoder i nya klasser** där en variabel finns: `bg-[var(--m-surface)]`, `text-[var(--m-muted)]`, `border-[var(--m-line)]`. Inga nya `#…` för text, linjer eller bottnar.
5. **Produktbilder beskärs aldrig:** `object-contain` på vit ruta (`m-bild`).
6. **Rörelser** bara med transform och opacity, 0,1–0,5 s. `prefers-reduced-motion` stänger av dem (byggstenarna gör det redan).
7. **Telefon:** allt fungerar på 390 px. Rader på telefon: namnet och krysset/pilen på första raden, resten under.
8. **Rör inte** halsduksgeneratorn, stickningen och klubbagenterna: `app/halsduk/**`, `components/Scarf*.tsx`, `components/scarfDemolage.ts`, `lib/scarf*`, `app/api/v1/scarf/**`, `app/newwave/klubb/(dashboard)/agent`, `components/newwave/agent/**`, `lib/newwave/klubbagent*`. Kundernas butiker (`app/intersport`, `app/newwave/klubbar/[id]/butik`, `app/newwave/s`, `app/newwave/sportshop`) har klubbens eget utseende och ingår inte.
9. Svenska i gränssnitt och kommentarer. Inga nya paket.
