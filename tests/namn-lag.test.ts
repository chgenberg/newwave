import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { GET as ZIP } from "@/app/api/v1/b2b/ordrar/[id]/tryckfiler/route";
import { orderExcel } from "@/lib/b2b/excel";
import { tillFlodet } from "@/lib/b2b/flode";
import { textUrListfil } from "@/lib/b2b/listfil";
import { bekrafta, hamtaOrder, sammanstall, sortiment, sparaUtkast, sparaVillkor } from "@/lib/b2b/order";
import { lasLista, type NamnNummer } from "@/lib/namn/regler";
import { valbaraYtor } from "@/lib/namn/tryck";
import { sparaNamnval } from "@/lib/namn/val";
import { nwgBaser, nwgNr } from "@/lib/nwg/bas";
import { clubProductDrafts, godkandaUtkast, pocClub } from "@/lib/poc/build";
import { baseProduct, pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { purgeExpired } from "@/lib/poc/privacy";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Lagets namn och nummer i beställningarna (krav U1 2): listan, raderna, tryckfilerna och vem som når dem. */

createRequire(import.meta.url)("playwright-core");
process.env.NWG_GRANSKA = "0";
const KLUBB = "aik-friidrott";
const VAL: NamnNummer = { namn: { yta: "rygg-hel", typsnitt: "graduate", farg: "auto", hojdCm: 5 }, nummer: { yta: "rygg-hel", typsnitt: "graduate", farg: "auto", hojdCm: 16 } };
const LEVERANS = { namn: "AIK", adress: "Gatan 1", postnr: "111 22", ort: "Solna" };

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, b2b_orders, b2b_order_lines, b2b_prices, b2b_settings, design_events CASCADE");
  await tomKonton();
});
after(stang);

async function plagget() {
  if (!nwgBaser().length || !(await pocClub(KLUBB))) return null;
  const d = await insertDesign({ name: "Kapsel", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  for (const p of pocCatalog().filter((x) => x.kind === "plagg")) {
    const base = baseProduct(p);
    if (!base || !nwgBaser().some(({ bas }) => bas.id === base.id) || !valbaraYtor(nwgNr(base.id)).some((y) => y.id === "rygg-hel")) continue;
    const { ok } = godkandaUtkast(await clubProductDrafts(d, [KLUBB], [p.sku]));
    if (!ok.length) continue;
    const [q] = await upsertClubProducts([{ ...ok[0], status: "publicerad" }]);
    await sparaNamnval({ designId: d.id, sku: p.sku, val: VAL, bolag: "craft", vem: "test" });
    if ((await sortiment("craft", KLUBB)).find((x) => x.clubProductId === q.id)?.personlig) return { id: q.id, storlekar: p.sizes, designId: d.id, sku: p.sku };
    await query("DELETE FROM club_products WHERE id = $1", [q.id]);
  }
  return null;
}

test("en lista ur Excel och ur en CSV i Windows-1252 läses lika", async () => {
  const bok = new ExcelJS.Workbook();
  const ark = bok.addWorksheet("Laget");
  ark.addRows([["Namn", "Nr", "Storlek"], ["Åsa Öst", 7, "M"], ["Ek", 10, "L"]]);
  const xlsx = await textUrListfil("laget.xlsx", Buffer.from(await bok.xlsx.writeBuffer()));
  const csv = await textUrListfil("laget.csv", Buffer.from("Namn;Nr;Storlek\r\nÅsa Öst;7;M\r\nEk;10;L\r\n", "latin1"));
  assert.ok("text" in xlsx && "text" in csv);
  const lasta = [xlsx, csv].map((x) => lasLista((x as { text: string }).text, ["S", "M", "L"]).map(({ namn, nummer, size }) => [namn, nummer, size]));
  assert.deepEqual(lasta[0], [["Åsa Öst", "7", "M"], ["Ek", "10", "L"]]);
  assert.deepEqual(lasta[1], lasta[0]);
  assert.ok("fel" in (await textUrListfil("bild.png", Buffer.from([1, 2, 3]))));
});

test("beställningen: en rad per person, samma person slås ihop, ett ogiltigt namn stoppar också utkastet", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  await sparaVillkor("craft", { minQty: 4 });
  const [S, M] = p.storlekar;
  const rader = [{ clubProductId: p.id, size: S, qty: 1, namn: "Andersson", nummer: "10" }, { clubProductId: p.id, size: S, qty: 1, namn: " ANDERSSON", nummer: "10" }, { clubProductId: p.id, size: M, qty: 1, nummer: "7" }, { clubProductId: p.id, size: M, qty: 2 }];
  const s = await sammanstall("craft", KLUBB, rader);
  assert.deepEqual(s.rader.map((r) => [r.size, r.qty, r.personlig?.namn, r.personlig?.nummer]), [[S, 2, "ANDERSSON", "10"], [M, 1, "", "7"], [M, 2, undefined, undefined]]);
  assert.deepEqual([s.fel, s.perProdukt[0].antal], [[], 5], "minsta antal räknas över alla, med och utan namn");

  await assert.rejects(sparaUtkast({ companyId: "craft", clubId: KLUBB, kanal: "personal", anvandare: "u1", rader: [...rader, { clubProductId: p.id, size: M, qty: 1, namn: "Ωmega" }] }), /saknar Ω/);
  assert.equal((await query("SELECT 1 FROM b2b_orders")).length, 0);

  const { order } = await sparaUtkast({ companyId: "craft", clubId: KLUBB, kanal: "personal", anvandare: "u1", rader, leverans: LEVERANS });
  assert.equal(order.rader[0].personlig?.tryck?.[0].yta, "rygg-hel");
  const igen = await bekrafta(order.id, "craft", "u1", { direkt: true, godtaBrist: true });
  assert.equal(igen.status, "bekraftad");
  const o = (await hamtaOrder(order.id, "craft"))!;
  assert.deepEqual(o.rader.map((r) => [r.qty, r.personlig?.namn ?? null]), [[2, "ANDERSSON"], [1, ""], [2, null]]);

  // Underlaget till New Wave: bara raderna med namn får uppgiften, och filnamnen är zipens.
  const lines = tillFlodet(o).lines;
  assert.deepEqual(lines.map((l) => l.personalization?.name ?? null), ["ANDERSSON", null, null]);
  assert.equal("personalization" in lines[2], false);
  const bok = new ExcelJS.Workbook();
  await bok.xlsx.load((await orderExcel([o], { priser: true })) as unknown as ArrayBuffer);
  const rubriker = (bok.getWorksheet("Rader")!.getRow(1).values as string[]).filter(Boolean);
  assert.ok(rubriker.includes("Namn") && rubriker.includes("Nummer"));

  const zip = async (cookie: string) => ZIP(new Request(`http://localhost/api/v1/b2b/ordrar/${o.id}/tryckfiler`, { headers: { cookie } }), { params: Promise.resolve({ id: o.id }) });
  const svar = await zip(await inloggadSom("admin"));
  assert.equal(svar.status, 200);
  const filer = Object.keys((await JSZip.loadAsync(await svar.arrayBuffer())).files).sort();
  assert.deepEqual(filer, [...lines.flatMap((l) => l.personalization?.files ?? []), "namnlista.pdf"].sort());
  assert.equal(filer.length, 3);
  assert.equal((await zip("")).status, 401);
  assert.equal((await zip(await inloggadSom("klubb", "craft", [KLUBB]))).status, 403);
  assert.equal((await zip(await inloggadSom("admin", "merch-mechanics"))).status, 404);
});

test("lagets namn tas bort ur beställningen när tiden har gått ut, och bara då", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  const lagg = async (status: string, manader: number) => {
    const { order } = await sparaUtkast({ companyId: "craft", clubId: KLUBB, kanal: "personal", anvandare: "u1", rader: [{ clubProductId: p.id, size: p.storlekar[0], qty: 2, namn: "Ek", nummer: "7" }], leverans: LEVERANS });
    await query("UPDATE b2b_orders SET status = $2, updated_at = now() - make_interval(months => $3) WHERE id = $1", [order.id, status, manader]);
    return order.id;
  };
  const ordrar = { gammal: await lagg("levererad", 13), avbruten: await lagg("avbruten", 13), farsk: await lagg("levererad", 11), pagar: await lagg("pa_vag", 13), glomd: await lagg("utkast", 25) };
  assert.equal((await purgeExpired({ dryRun: true, months: 12 })).lagnamn, 3);
  assert.equal((await purgeExpired({ months: 12, bolag: "merch-mechanics" })).lagnamn, undefined, "bara det egna bolagets");
  assert.equal((await purgeExpired({ months: 12 })).lagnamn, 3);
  const kvar = async (id: string) => (await hamtaOrder(id, "craft"))!.rader.map((r) => [r.qty, r.personlig?.namn]);
  for (const k of ["gammal", "avbruten", "glomd"] as const) assert.deepEqual(await kvar(ordrar[k]), [[2, undefined]], k);
  for (const k of ["farsk", "pagar"] as const) assert.deepEqual(await kvar(ordrar[k]), [[2, "EK"]], k);
  assert.equal((await purgeExpired({ months: 12 })).lagnamn, undefined);
});

test("utan tillvalet är beställningen som förut: inget fält i sortimentet, och ett namn nekas", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  await sparaNamnval({ designId: p.designId, sku: p.sku, val: null, bolag: "craft", vem: "test" });
  assert.equal((await sortiment("craft", KLUBB))[0].personlig, undefined);
  const s = await sammanstall("craft", KLUBB, [{ clubProductId: p.id, size: p.storlekar[0], qty: 1, namn: "Ek" }]);
  assert.match(s.fel.join(" "), /inget namn eller nummer/);
  const { order } = await sparaUtkast({ companyId: "craft", clubId: KLUBB, kanal: "personal", anvandare: "u1", rader: [{ clubProductId: p.id, size: p.storlekar[0], qty: 3 }] });
  assert.equal("personlig" in order.rader[0], false);
  const bok = new ExcelJS.Workbook();
  await bok.xlsx.load((await orderExcel([order], { priser: true })) as unknown as ArrayBuffer);
  assert.ok(!(bok.getWorksheet("Rader")!.getRow(1).values as string[]).includes("Namn"));
});
