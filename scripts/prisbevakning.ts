// Prisbevakningen från kommandoraden (lokalt, eller i tjänstens skal):
//   JITI_ALIAS='{"@/":"<repo>/"}' node node_modules/.bin/jiti scripts/prisbevakning.ts katalog [--max 180]   Crafts kärnartiklar ur Crafts sajter (SE, NO, DK, DE)
//   … prisbevakning.ts sortiment [--land se,no] [--timmar 20]   hela Crafts sortiment (Sverige först: namn, EAN, pris;
//     övriga länder: Crafts pris); det som lästs de senaste timmarna hoppas över, så en avbruten körning fortsätter
//   … prisbevakning.ts butiker                    butikslistan (lib/prisbevakning/butiker.ts) till databasen
//   … prisbevakning.ts korning [--max N] [--butik id,id] [--land se,no] [--fortsatt]   butikerna läses och priserna
//     sparas; --fortsatt lägger priserna i den senaste körningen (för butiker som körs om samma vecka)
//   … prisbevakning.ts kontroll [--butik id,id]   butikernas träffar läses om och prövas mot matchningen; de som inte
//     håller tas bort, de som håller får ett nytt pris i den senaste körningen
//   … prisbevakning.ts egna                       Crafts egna priser ur katalogen in i senaste körningen (det som saknas)
//   … prisbevakning.ts excel [fil.xlsx]           rapporten som Excel
//   … prisbevakning.ts vecka                      veckans jobb: katalogen, butikslistan och körningen (för schemat)
// Databasen och nycklarna läses ur .env.local, som när Next.js startar.
import { writeFile } from "node:fs/promises";
import { BUTIKER } from "@/lib/prisbevakning/butiker";
import { byggKatalog, lasSortimentet } from "@/lib/prisbevakning/craft";
import { senasteKorning, sparaButik, sparaProdukt } from "@/lib/prisbevakning/db";
import { byggExcel } from "@/lib/prisbevakning/excel";
import { kontrollera, kor, sparaCraftsEgna } from "@/lib/prisbevakning/korning";
import { LANDER, LAND_KODER, type Land } from "@/lib/prisbevakning/typer";

try {
  process.loadEnvFile(".env.local");
} catch {}

const [kommando, ...rest] = process.argv.slice(2);
const flagga = (namn: string, std: number) => {
  const i = rest.indexOf(`--${namn}`);
  return i >= 0 ? Number(rest[i + 1]) : std;
};
const text = (namn: string) => {
  const i = rest.indexOf(`--${namn}`);
  return i >= 0 ? rest[i + 1] : undefined;
};

async function main() {
  if (kommando === "katalog") {
    const t0 = Date.now();
    let n = 0;
    await byggKatalog(
      LAND_KODER,
      async (p, nr, av) => {
        await sparaProdukt(p);
        n++;
        const priser = Object.entries(p.craft).map(([l, c]) => `${l} ${c?.pris ?? "–"} ${c?.valuta ?? ""}`).join(" · ");
        console.log(`${nr}/${av} ${p.nyckel} ${p.namn} · ${p.storlekar.length} storlekar · ${priser}`);
      },
      flagga("max", 180),
    );
    console.log(`\n${n} produkter sparade på ${Math.round((Date.now() - t0) / 1000)} s.`);
    return;
  }
  if (kommando === "butiker") {
    for (const b of BUTIKER) await sparaButik(b);
    console.log(`${BUTIKER.length} butiker sparade.`);
    return;
  }
  if (kommando === "vecka") {
    const t0 = Date.now();
    const logg = (s: string) => console.log(`${new Date().toLocaleTimeString("sv-SE")} ${s}`);
    let n = 0;
    await byggKatalog(LAND_KODER, async (p) => {
      await sparaProdukt(p);
      n++;
    }, flagga("max", 180));
    logg(`Katalogen: ${n} artiklar`);
    for (const b of BUTIKER) await sparaButik(b);
    const { korning, stat } = await kor({ foljRobots: rest.includes("--folj-robots"), logg });
    const priser = Object.values(stat).reduce((a, s) => a + s.traffar, 0);
    logg(`Körning ${korning} klar på ${Math.round((Date.now() - t0) / 60000)} min: ${priser} priser.`);
    return;
  }
  if (kommando === "korning") {
    const t0 = Date.now();
    const lander = text("land")?.split(",") as Land[] | undefined;
    const fortsatt = rest.includes("--fortsatt") ? ((await senasteKorning()) ?? undefined) : undefined;
    const { korning, stat } = await kor({ max: flagga("max", Infinity), butik: text("butik"), lander, korning: fortsatt, foljRobots: rest.includes("--folj-robots"), logg: (s) => console.log(`${new Date().toLocaleTimeString("sv-SE")} ${s}`) });
    console.log(`\nKörning ${korning} klar på ${Math.round((Date.now() - t0) / 60000)} min.`);
    console.table(Object.fromEntries(Object.entries(stat).map(([k, v]) => [k, v])));
    return;
  }
  if (kommando === "sortiment") {
    // Hela Crafts sortiment: grunden (Sverige: namn, EAN, pris) först, sedan Crafts pris i övriga länder.
    const logg = (s: string) => console.log(`${new Date().toLocaleTimeString("sv-SE")} ${s}`);
    for (const land of (text("land")?.split(",") ?? LAND_KODER) as Land[]) {
      const t0 = Date.now();
      const sum = await lasSortimentet(land, { grund: land === "se", timmar: flagga("timmar", 20), logg });
      logg(`${LANDER[land].namn} klar på ${Math.round((Date.now() - t0) / 60000)} min: ${sum.sparade} sparade, ${sum.hoppade} redan lästa, ${sum.lasta} sidor lästa av ${sum.av} i sitemapen.`);
    }
    return;
  }
  if (kommando === "egna") {
    // Crafts egna priser ur katalogen in i senaste körningen (när fler länders priser lästs in efter körningen).
    const korning = await senasteKorning();
    if (!korning) throw new Error("Ingen körning.");
    console.log(`${await sparaCraftsEgna(korning)} av Crafts egna priser lagda i körning ${korning}.`);
    return;
  }
  if (kommando === "kontroll") {
    const t0 = Date.now();
    const korning = await senasteKorning();
    if (!korning) throw new Error("Ingen körning att kontrollera.");
    const sum = await kontrollera({ korning, butik: text("butik"), logg: (s) => console.log(`${new Date().toLocaleTimeString("sv-SE")} ${s}`) });
    console.log(`\nEfterkontroll klar på ${Math.round((Date.now() - t0) / 60000)} min: ${sum.lasta} sidor lästa, ${sum.kvar} träffar håller, ${sum.borttagna} borttagna, ${sum.olasta} gick inte att läsa.`);
    return;
  }
  if (kommando === "excel") {
    const fil = rest[0] ?? "Craft-prisbevakning.xlsx";
    await writeFile(fil, await byggExcel());
    console.log(`Rapporten skriven: ${fil}`);
    return;
  }
  console.error("Ange katalog, butiker, korning eller excel.");
  process.exit(1);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
