import "./hjalp";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import { exportDel, exporten, fortsattExport, startaExport, taBortExport, vantaExporter } from "@/lib/koppling/export";
import { sparaDelar } from "@/lib/delar/lagring";
import { sparaNamnval } from "@/lib/namn/val";
import { clubProductDrafts, pocClub } from "@/lib/poc/build";
import { pocCatalog, SCARF_SKU, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { laggTillKlubb } from "@/lib/register/klubbar";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Exporten av allt i ett bolag: i bakgrunden, i delar, utan tak, och med fortsättning efter en omstart. */

createRequire(import.meta.url)("playwright-core");
const VEM = { id: null, namn: "Elin" };
const KLUBB = "aik-friidrott";
const gjorda: string[] = [];

before(async () => {
  await testdatabas();
  await (await import("@/lib/poc/content")).modelCosts();
  await (await import("@/lib/nwg/stil")).stil("finns-inte");
});
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, orders, order_lines, exporter, larm, image_templates, image_runs, image_results CASCADE");
  await tomKonton();
});
after(async () => {
  for (const id of gjorda) await rm(path.join(process.cwd(), ".data", "exporter", id), { recursive: true, force: true });
  await stang();
});

async function filerna(id: string, bolag = "craft") {
  const e = (await exporten(id, bolag))!;
  const filer = new Map<string, Buffer>();
  for (const d of e.delar) {
    const del = (await exportDel(id, bolag, d.nr))!;
    const zip = await JSZip.loadAsync(await readFile(del.fil));
    for (const [namn, f] of Object.entries(zip.files)) if (!f.dir) filer.set(namn, await f.async("nodebuffer"));
  }
  return { e, filer, namn: [...filer.keys()] };
}

async function trasig(id: string, designId: string, klubb = "aik") {
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ($1, $2, $3, $1, 'plagg', 'T-shirt', 199, '{}', 'publicerad')", [id, designId, klubb]);
}

test("allt i bolaget: motivet som SVG och PNG, tryckfilen, stickfilen, registret och innehållsförteckningen", async (t) => {
  const plagg = pocCatalog().find((c) => c.kind === "plagg" && c.baseId?.startsWith("nwg-"));
  if (!plagg || !sellable(SCARF_SKU) || !(await pocClub(KLUBB))) return t.skip("plagget, halsduken eller klubben finns inte här");
  const d = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const utkast = await clubProductDrafts(d, [KLUBB], [plagg.sku, SCARF_SKU]);
  assert.equal(utkast.length, 2);
  await upsertClubProducts(utkast.map((u) => ({ ...u, status: "publicerad" as const })));
  await trasig("cp-trasig", d.id);
  const [delar, namnval] = [{ stor: { marke: { skala: 1.2 } } }, { nummer: { yta: "rygg-hel" as const, typsnitt: "anton", farg: "auto" as const, hojdCm: 18 } }];
  await sparaDelar({ designId: d.id, delar, bolag: "craft", vem: "u-1" });
  await sparaNamnval({ designId: d.id, sku: plagg.sku, val: namnval, bolag: "craft", vem: "u-1" });
  const annan = await insertDesign({ name: "Annan", source: { type: "ordmall", template: "kapsel" }, companyId: "merch-mechanics" });
  await trasig("cp-annan", annan.id, "hammarby");
  await query("INSERT INTO image_templates (id, company_id, namn, foto, foto_typ, bredd, hojd, skapad_av) VALUES ('bm1', 'craft', 'Studio', 'x', 'image/jpeg', 1, 1, 'e')");

  const start = await startaExport("craft", null, VEM);
  gjorda.push(start.id);
  assert.equal((await startaExport("craft", null, VEM)).id, start.id, "samma export används medan den pågår");
  await vantaExporter();
  const { e, filer, namn } = await filerna(start.id);
  assert.deepEqual([e.status, e.klara, e.totalt], ["klar", e.totalt, e.totalt]);
  assert.deepEqual(e.fel.map((f) => f.produkt), ["cp-trasig"], "en trasig produkt stoppar inget");
  for (const [vad, re] of [
    ["las-mig", /^las-mig\.txt$/],
    ["produkterna", /^produkter\.csv$/],
    ["registret", /^klubbregistret\/klubbregistret\.csv$/],
    ["designen", /^designer\/kapseln-.+\/design\.json$/],
    ["mallen", /^bildmallar\/studio-.+\/foto\.jpg$/],
    ["klubbens märke", new RegExp(`^klubbmarken/${KLUBB}\\.(svg|png)$`)],
    ["motivet som vektor", new RegExp(`^produkter/${KLUBB}/.+/motiv\\.svg$`)],
    ["motivet som bild", new RegExp(`^produkter/${KLUBB}/.+/motiv\\.png$`)],
    ["tryckfilen", new RegExp(`^produkter/${KLUBB}/.+\\.pdf$`)],
    ["stickfilen", new RegExp(`^produkter/${KLUBB}/.+/stickfil/.+-240x1210\\.bmp$`)],
    ["felet", /^produkter\/aik\/.+\/fel\.txt$/],
    ["innehållsförteckningen", /^innehall\.csv$/],
  ] as const)
    assert.ok(namn.some((n) => re.test(n)), vad);
  // Det som ställts in på designen följer med: ändrade delar i trycket, och tillvalet namn och nummer.
  const design = JSON.parse(filer.get(namn.find((n) => /^designer\/kapseln-.+\/design\.json$/.test(n))!)!.toString()) as { tryckdelar?: unknown; namnOchNummer?: unknown };
  assert.deepEqual([design.tryckdelar, design.namnOchNummer], [[{ clubId: null, delar }], [{ sku: plagg.sku, clubId: null, val: namnval }]]);
  const svg = filer.get(namn.find((n) => n.endsWith("/motiv.svg"))!)!.toString();
  assert.match(svg, /<path|<text/, "vektorn går att redigera");
  const innehall = filer.get("innehall.csv")!.toString();
  assert.equal(innehall.trim().split("\r\n").length, namn.length, "en rad per fil (och rubriken i stället för förteckningen själv)");
  assert.ok(!innehall.includes("hammarby") && !filer.get("produkter.csv")!.toString().includes("cp-annan"), "ett annat bolags produkter är inte med");
});

test("klubbregistret i exporten: bolagets egna klubbar är med, men aldrig ett annat bolags", async () => {
  await laggTillKlubb({ namn: "Exportens egen" }, "elin", "manuell", undefined, "craft");
  await laggTillKlubb({ namn: "Den andres egen" }, "elin", "manuell", undefined, "merch-mechanics");
  const start = await startaExport("craft", null, VEM);
  gjorda.push(start.id);
  await vantaExporter();
  const { filer } = await filerna(start.id);
  const namn = (JSON.parse(filer.get("klubbregistret/klubbregistret.json")!.toString()) as { namn: string }[]).map((k) => k.namn);
  assert.ok(namn.includes("Exportens egen"));
  assert.ok(!namn.includes("Den andres egen"));
});

test("en export som avbryts fortsätter efter den senaste färdiga delen", async () => {
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  for (let i = 0; i < 4; i++) await trasig(`cp-${i}`, d.id, `klubb-${i}`);
  const e = await startaExport("craft", d.id, VEM);
  gjorda.push(e.id);
  await vantaExporter();
  const hel = await filerna(e.id);
  assert.equal(hel.e.status, "klar");
  // Som om servern startats om innan den sista delen skrevs: låset har gått ut och delarna är kvar.
  await query("UPDATE exporter SET status = 'bygger', klara = 3, delar = '[]', last_till = now() - interval '1 minute', fel = jsonb_set(fel, '{0,text}', '\"Ett gammalt fel\"') WHERE id = $1", [e.id]);
  await fortsattExport(e.id, "craft");
  await vantaExporter();
  const igen = await filerna(e.id);
  assert.deepEqual([igen.e.status, igen.namn.sort()], ["klar", hel.namn.sort()]);
  assert.deepEqual(igen.e.fel, hel.e.fel, "felet på en produkt som görs om skrivs om, och står inte kvar från förra gången");

  // Delarna är borta från disken (en ny server utan samma volym): exporten görs om från början i stället för att stanna.
  await rm(path.join(process.cwd(), ".data", "exporter", e.id), { recursive: true, force: true });
  await query("UPDATE exporter SET status = 'fel', last_till = NULL, klar_at = NULL WHERE id = $1", [e.id]);
  await fortsattExport(e.id, "craft");
  await vantaExporter();
  const omgjord = await filerna(e.id);
  assert.deepEqual([omgjord.e.status, omgjord.namn.sort()], ["klar", hel.namn.sort()]);

  // Exporten av allt tas bort med sina filer, och en ny ersätter den gamla.
  const ny = await startaExport("craft", d.id, VEM);
  gjorda.push(ny.id);
  assert.notEqual(ny.id, e.id);
  await vantaExporter();
  assert.equal(await exporten(e.id, "craft"), null);
  assert.ok(!existsSync(path.join(process.cwd(), ".data", "exporter", e.id)));
  assert.equal(await taBortExport(ny.id, "merch-mechanics"), false, "ett annat bolag kan inte ta bort den");
});

test("exportens router: allt bara för administratören, en design för personalen, aldrig ett annat bolags", async () => {
  const lista = await import("@/app/api/v1/craft/export/route");
  const en = await import("@/app/api/v1/craft/export/[id]/route");
  const del = await import("@/app/api/v1/craft/export/[id]/del/[nr]/route");
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const req = (metod: string, kaka: string, kropp?: unknown) => new Request("http://localhost/api/v1/craft/export", { method: metod, headers: { cookie: kaka, "content-type": "application/json" }, body: kropp ? JSON.stringify(kropp) : undefined });
  const ctx = (id: string, nr = "1") => ({ params: Promise.resolve({ id, nr }) });
  const [admin, designer, saljare, annan] = [await inloggadSom("admin"), await inloggadSom("designer"), await inloggadSom("saljare"), await inloggadSom("admin", "merch-mechanics")];
  assert.equal((await lista.POST(req("POST", "", {}))).status, 401);
  assert.equal((await lista.POST(req("POST", saljare, {}))).status, 401);
  assert.equal((await lista.POST(req("POST", designer, {}))).status, 403);
  assert.equal((await lista.POST(req("POST", annan, { designId: d.id }))).status, 404);
  const [allt, design] = [await lista.POST(req("POST", admin, {})), await lista.POST(req("POST", designer, { designId: d.id }))];
  assert.deepEqual([allt.status, design.status], [202, 202]);
  const [a, b] = [((await allt.json()) as { export: { id: string } }).export.id, ((await design.json()) as { export: { id: string } }).export.id];
  gjorda.push(a, b);
  await vantaExporter();
  const syns = async (kaka: string) => ((await (await lista.GET(req("GET", kaka))).json()) as { exporter: { id: string }[] }).exporter.map((e) => e.id).sort();
  assert.deepEqual([await syns(admin), await syns(designer), await syns(annan)], [[a, b].sort(), [b], []]);
  assert.deepEqual([(await del.GET(req("GET", admin), ctx(a))).status, (await del.GET(req("GET", designer), ctx(a))).status, (await del.GET(req("GET", designer), ctx(b))).status, (await del.GET(req("GET", annan), ctx(b))).status, (await del.GET(req("GET", saljare), ctx(b))).status], [200, 404, 200, 404, 401]);
  assert.equal((await en.DELETE(req("DELETE", designer), ctx(a))).status, 404);
  assert.equal((await en.DELETE(req("DELETE", annan), ctx(b))).status, 404);
  assert.equal((await en.DELETE(req("DELETE", admin), ctx(a))).status, 200);
});
