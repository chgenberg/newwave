// Omvärldsbevakningen från kommandoraden (lokalt, eller i tjänstens skal):
//   JITI_ALIAS='{"@/":"<repo>/"}' node node_modules/.bin/jiti scripts/omvarld.ts kor [--sokord Craft] [--fran 2026-11-24] [--nyckel prov:1]
//     en körning i förgrunden: webbsökning per marknad, sidorna läses och kontrolleras, analysen sparas
//   … omvarld.ts sokord                          sökorden som bevakas
//   … omvarld.ts traffar [--antal 30]             de senaste relevanta träffarna
// Databasen och nycklarna läses ur .env.local, som när Next.js startar.
import { allaSokord, omvarldsData } from "@/lib/omvarld/db";
import { korDirekt } from "@/lib/omvarld/korning";

try {
  process.loadEnvFile(".env.local");
} catch {}

const [kommando, ...rest] = process.argv.slice(2);
const text = (namn: string) => {
  const i = rest.indexOf(`--${namn}`);
  return i >= 0 ? rest[i + 1] : undefined;
};

async function main() {
  if (kommando === "kor") {
    const t0 = Date.now();
    const st = await korDirekt({ sokord: text("sokord"), fran: text("fran"), nyckel: text("nyckel") });
    if (!st) console.log("Körningen med den nyckeln är redan gjord eller pågår – ange en annan med --nyckel.");
    else console.log(JSON.stringify(st, null, 2), `\n${((Date.now() - t0) / 1000).toFixed(0)} s`);
  } else if (kommando === "sokord") {
    for (const s of await allaSokord()) console.log(`${s.id}\t${s.sokord}\t${s.avgransning}\t${s.utesluts.join(", ")}`);
  } else if (kommando === "traffar") {
    const d = await omvarldsData();
    for (const t of d.traffar.slice(0, Number(text("antal") ?? 30))) console.log(`${t.datum}${t.datumOsakert ? "?" : ""}\t${t.marknad}\t${t.ton}\t${t.kalla} | ${t.rubrik}\n\t${t.sammanfattning}\n\t${t.url}`);
    for (const a of d.analyser) console.log(`\nAnalys (${a.fran}–${a.till}, ${a.antal}): ${a.text}`);
  } else {
    console.log("Kommandon: kor, sokord, traffar");
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
