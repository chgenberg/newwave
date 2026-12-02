// Låter New Wave kontrollera en eller flera stilar med dryRun: allt kontrolleras hos dem, ingenting sparas där.
// Stilarna byggs ur den lokala databasen (DATABASE_URL i .env.local) och beskedet sparas på stilen (nwg_styles).
// Skriptet sätter NWG_SEND=dryrun för sin egen process, så att bara kontrollen kan lämna datorn – varken
// uppladdning eller avstängning går härifrån. Hemligheten läses ur .env.local och skrivs aldrig ut.
//
//   JITI_ALIAS="{\"@\":\"$PWD\"}" node node_modules/.bin/jiti scripts/nwg-dryrun.ts <klubbproduktens id> [fler id] [--ut=<mapp>]
//
// Med --ut sparas New Waves svar för varje stil som JSON i mappen.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {}
  process.env.NWG_SEND = "dryrun";
  const { nwgLage } = await import("@/lib/nwg/config");
  const { stangPdfMotorn } = await import("@/lib/nwg/pdf");
  const { kontrolleraStil } = await import("@/lib/nwg/stil");
  const { query } = await import("@/lib/poc/db");

  const ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const ut = process.argv.find((a) => a.startsWith("--ut="))?.slice(5);
  if (!ids.length) throw new Error("Ange minst en klubbprodukts id.");
  const lage = nwgLage();
  if (!lage.redo) throw new Error(`Kopplingen är inte inställd: ${lage.problem.join("; ")}`);
  if (lage.skickar || !lage.kontrollerar) throw new Error("Skriptet ska bara kunna kontrollera – NWG_SEND är fel satt.");
  if (ut) mkdirSync(ut, { recursive: true });

  let nej = 0;
  for (const id of ids) {
    const start = Date.now();
    const s = await kontrolleraStil(id);
    if (!s) {
      console.log(`${id}: finns inte, eller ligger inte på ett av New Waves plagg`);
      nej++;
      continue;
    }
    const [rad] = await query("SELECT kontroll_svar, kontroll_at FROM nwg_styles WHERE club_product_id = $1", [id]);
    const farsk = rad?.kontroll_at && new Date(rad.kontroll_at as string).getTime() >= start - 1000;
    console.log(`\nPUT /styles/${s.referens}/${s.produktnummer}?dryRun=true · ${s.matt ? `${s.matt.yta}, ${s.matt.breddCm} × ${s.matt.hojdCm} cm, ${s.matt.farg}` : ""}`);
    console.log(`  läge: ${s.lage}${s.problem.length ? ` · våra anmärkningar: ${s.problem.join(" | ")}` : ""}${s.nwFel ? ` · New Wave: ${s.nwFel}` : ""}`);
    if (farsk) console.log(`  svar: ${JSON.stringify(rad.kontroll_svar).slice(0, 1500)}`);
    if (ut && farsk) writeFileSync(path.join(ut, `dryrun-${s.referens}-${s.produktnummer}.json`), JSON.stringify({ referens: s.referens, produktnummer: s.produktnummer, lage: s.lage, data: s.data, filer: s.filer, svar: rad.kontroll_svar }, null, 1));
    if (s.lage !== "kontrollerad") nej++;
  }
  await stangPdfMotorn().catch(() => {});
  console.log(`\n${ids.length - nej} av ${ids.length} gick igenom New Waves kontroll.`);
  process.exit(nej ? 1 : 0);
}

main().catch((e) => {
  console.error("FEL:", e instanceof Error ? e.message.slice(0, 500) : e);
  process.exit(2);
});
