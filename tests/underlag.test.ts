import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { sattTillval, tillval } from "@/lib/koppling/tillval";
import { stilPaket } from "@/lib/nwg/stil";
import { fargtext, pmsNamn, tryckfarger } from "@/lib/nwg/tryckfarger";
import { clubProductDrafts, designVersion, pocClub } from "@/lib/poc/build";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Underlaget: tryckets färger med hex och närmaste PMS, och designens version i filerna som produktionen får. */

createRequire(import.meta.url)("playwright-core");

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, koppling_lage CASCADE");
  await tomKonton();
});
after(stang);

test("tryckets färger: vektorns fasta färger exakt, i storleksordning, utan kanternas mellanfärger", async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="400" height="300" fill="#C8102E"/><circle cx="500" cy="150" r="90" fill="#FFFFFF"/></svg>';
  const farger = await tryckfarger(await sharp(Buffer.from(svg)).png().toBuffer(), svg);
  assert.deepEqual(farger.map((f) => f.hex), ["#C8102E", "#FFFFFF"]);
  assert.match(farger[0].pms, /^PMS \S+ C$/);
  assert.equal(farger[1].pms, "Vit");
  assert.ok(farger[0].andel > 0.7);
  assert.equal(fargtext(farger), `#C8102E (${farger[0].pms}), #FFFFFF (Vit)`);
  assert.ok(pmsNamn("#C8102E").avvikelse < 3);
  assert.deepEqual(await tryckfarger(await sharp({ create: { width: 10, height: 10, channels: 4, background: "#00000000" } }).png().toBuffer()), []);
});

test("paketet till New Wave har designens version och tryckets färger i datafilen, och de skickas bara när det är påslaget", async (t) => {
  const plagg = pocCatalog().find((c) => c.kind === "plagg" && c.baseId?.startsWith("nwg-"));
  if (!plagg || !(await pocClub("aik-friidrott"))) return t.skip("New Waves sortiment eller klubben finns inte här");
  const d = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await query("UPDATE designs SET version = 3 WHERE id = $1", [d.id]);
  assert.equal(await designVersion(d.id), 3);
  const [p] = await upsertClubProducts((await clubProductDrafts(d, ["aik-friidrott"], [plagg.sku])).map((u) => ({ ...u, status: "publicerad" as const })));
  const paket = await stilPaket(p.id, "craft");
  assert.ok(paket);
  assert.equal(await stilPaket(p.id, "merch-mechanics"), null, "ett annat bolag får inte paketet");
  const zip = await JSZip.loadAsync(paket.data);
  const data = JSON.parse(await zip.file("data.json")!.async("string")) as { design: { version: number }; prints: { colors: { hex: string; pms: string }[] }[] };
  assert.equal(data.design.version, 3);
  assert.ok(data.prints[0].colors.length > 0);
  for (const f of data.prints[0].colors) assert.match(`${f.hex} ${f.pms}`, /^#[0-9A-F]{6} (PMS .+|Vit)$/);
  const las = await zip.file("LAS-MIG.txt")!.async("string");
  assert.match(las, /Design: .*version 3\./);
  assert.match(las, /först när det slås på under Integration/);
  assert.equal((await tillval()).extrafalt, false, "avstängt från början");
  await sattTillval({ extrafalt: true }, "Elin");
  assert.equal((await tillval()).extrafalt, true);
});
