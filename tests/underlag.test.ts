import "./hjalp";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { andraKanal, skapaKanal } from "@/lib/koppling/kanaler";
import { sattTillval, tillval } from "@/lib/koppling/tillval";
import { begar, byggOmForNyButik, forberedStil, korBegarda, stil, stilPaket } from "@/lib/nwg/stil";
import { fargtext, pmsNamn, tryckfarger } from "@/lib/nwg/tryckfarger";
import { clubProductDrafts, designVersion, pocClub } from "@/lib/poc/build";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Underlaget: tryckets färger med hex och närmaste PMS, och designens version i filerna som produktionen får. */

createRequire(import.meta.url)("playwright-core");

before(async () => {
  await testdatabas();
  await stil("finns-inte"); // skapar tabellerna
});
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, koppling_lage, kanaler, nwg_styles, nwg_lag CASCADE");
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

/** En publicerad klubbprodukt på New Waves plagg, av kampanjens version 3. Null när sortimentet eller klubben saknas här. */
async function produkten() {
  const plagg = pocCatalog().find((c) => c.kind === "plagg" && c.baseId?.startsWith("nwg-"));
  if (!plagg || !(await pocClub("aik-friidrott"))) return null;
  const d = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await query("UPDATE designs SET version = 3 WHERE id = $1", [d.id]);
  assert.equal(await designVersion(d.id), 3);
  const [p] = await upsertClubProducts((await clubProductDrafts(d, ["aik-friidrott"], [plagg.sku])).map((u) => ({ ...u, status: "publicerad" as const })));
  return p;
}
const SAKNAS = "New Waves sortiment eller klubben finns inte här";

test("paketet till New Wave har designens version och tryckets färger i datafilen", async (t) => {
  const p = await produkten();
  if (!p) return t.skip(SAKNAS);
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
});

test("versionen och färgerna följer med i anropet bara när bolaget slagit på det, och ändrar inte fingeravtrycket", async (t) => {
  const p = await produkten();
  if (!p) return t.skip(SAKNAS);
  // En låtsasserver på den egna datorn: den läser formulärets data och svarar som New Wave.
  const skickat: { vag: string; data: Record<string, unknown> }[] = [];
  const server = createServer((req, res) => {
    const delar: Buffer[] = [];
    req.on("data", (d: Buffer) => delar.push(d));
    req.on("end", async () => {
      const svara = (kropp: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(kropp));
      if (req.url === "/token") return svara({ access_token: "token", expires_in: 3600 });
      if (req.url?.includes("/active")) return svara({ styleId: `${req.url.split("/")[3]}abc` });
      const form = await new Response(new Uint8Array(Buffer.concat(delar)), { headers: { "content-type": req.headers["content-type"]! } }).formData();
      skickat.push({ vag: req.url!, data: JSON.parse(String(form.get("data"))) as Record<string, unknown> });
      svara({ items: [] });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const bas = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const forut = { ...process.env };
  Object.assign(process.env, { NWG_TOKEN_URL: `${bas}/token`, NWG_MERCH_URL: bas, NWG_CLIENT_SECRET: "x", NWG_SEND: "1" });
  try {
    assert.equal((await forberedStil(p))?.status, "förberedd");
    const laddaUpp = async () => {
      skickat.length = 0;
      await query("UPDATE nwg_styles SET sent_finger = 'annat' WHERE club_product_id = $1", [p.id]);
      assert.equal((await begar({ bolag: "craft", ids: [p.id] }, "uppladdning")).begarda, 1);
      await korBegarda();
      assert.deepEqual(skickat.map((s) => s.vag.includes("dryRun")), [true, false]);
      return { data: skickat[1].data, finger: (await query<{ sent_finger: string }>("SELECT sent_finger FROM nwg_styles WHERE club_product_id = $1", [p.id]))[0].sent_finger };
    };
    assert.equal((await tillval("craft")).extrafalt, false, "avstängt från början");
    await sattTillval("merch-mechanics", { extrafalt: true }, "Karin");
    const utan = await laddaUpp();
    assert.ok(!("design" in utan.data), "ett annat bolags val gäller inte här");
    assert.ok(!JSON.stringify(utan.data).includes("colors"));
    assert.equal((utan.data.shop as { shopName: string }).shopName, "Next Wave");

    await sattTillval("craft", { extrafalt: true }, "Elin");
    const med = await laddaUpp();
    assert.equal((med.data.design as { version: number }).version, 3);
    assert.ok((med.data.prints as { colors: unknown[] }[])[0].colors.length > 0);
    assert.equal(med.finger, utan.finger, "produkten räknas inte som ändrad för fältens skull");
    assert.equal((await stil(p.id))?.lage, "avstängd");

    // En egen butik med ett eget namn: underlaget byggs om, och id:t och namnet följer med.
    const { kanal } = await skapaKanal("craft", "newwave", { namn: "Derby", butikId: "derby1", butikNamn: "Derbybutiken", alla: true }, "Elin");
    assert.equal(await byggOmForNyButik("craft"), 1);
    await forberedStil(p);
    assert.equal(await byggOmForNyButik("craft"), 0);
    const shop = (await laddaUpp()).data.shop as { shopId: string; shopName: string };
    assert.deepEqual([shop.shopId, shop.shopName], ["derby1", "Derbybutiken"]);
    await andraKanal(kanal.id, "craft", { butikNamn: "" });
    assert.equal(await byggOmForNyButik("craft"), 1, "bara namnet är ändrat");
  } finally {
    for (const k of ["NWG_TOKEN_URL", "NWG_MERCH_URL", "NWG_CLIENT_SECRET", "NWG_SEND"]) {
      if (forut[k] === undefined) delete process.env[k];
      else process.env[k] = forut[k];
    }
    server.closeAllConnections();
    server.close();
  }
});
