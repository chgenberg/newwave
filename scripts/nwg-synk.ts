// Synkar sortimentet från New Waves Merch API: alla blankplagg, färger, storlekar och produktfoton hämtas, fotona
// mäts och resultatet skrivs till .data/nwg/sortiment.json (lib/nwg/sortiment.ts). Bara läsning hos New Wave.
// Hemligheten läses ur .env.local (NWG_CLIENT_SECRET) och skrivs aldrig ut.
//
//   node node_modules/.bin/jiti scripts/nwg-synk.ts

import { nwgLage } from "../lib/nwg/config";
import { sortiment, synkaSortiment } from "../lib/nwg/sortiment";

async function main() {
  // Hemligheten till New Wave, som när Next.js startar.
  try {
    process.loadEnvFile(".env.local");
  } catch {}
  const lage = nwgLage();
  if (!lage.redo) {
    console.error(`Kopplingen till New Wave är inte inställd:\n${lage.problem.map((p) => `  ${p}`).join("\n")}`);
    process.exit(1);
  }

  const r = await synkaSortiment();
  console.log(`\nSortimentet från ${lage.adress}: ${r.plagg} plagg, ${r.skuer} SKU:er och ${r.bilder} uppmätta foton (${new Date(r.synkadAt).toLocaleString("sv-SE")}).\n`);

  const rader = (sortiment()?.plagg ?? []).map((p) => {
    const bilder = p.farger.flatMap((f) => Object.values(f.bilder));
    return {
      Nr: p.nr,
      Plagg: p.namn,
      Färger: p.farger.length,
      Storlekar: `${p.storlekar.length} (${p.storlekar[0]?.namn}–${p.storlekar.at(-1)?.namn})`,
      Foton: bilder.length,
      "Med mått": bilder.filter((b) => b.matt).length,
    };
  });
  console.table(rader);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
