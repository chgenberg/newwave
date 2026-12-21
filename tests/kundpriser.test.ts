import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { gallandeLista, kundprislistor, sparaKundprislista, taBortKundprislista } from "@/lib/b2b/kundpris";
import { bekrafta, hamtaOrder, sattPris, sortiment, sparaUtkast } from "@/lib/b2b/order";
import { sparaKund, taBortKund } from "@/lib/konto/kund";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Kundernas prislistor (krav 11.2, 14.4) ovanpå bolagets: vem som får vilket pris. */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, b2b_orders, b2b_order_lines, b2b_prices, b2b_settings, b2b_price_lists, kunder CASCADE");
});
after(stang);

async function produkt(sku: string, pris = 500) {
  const d = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  return (await upsertClubProducts([{ designId: d.id, clubId: "aik", sku, kind: "plagg", title: sku, priceSek: pris, mockupUrl: "", spec: { club: { id: "aik", name: "AIK" } }, status: "publicerad" }]))[0];
}
const kund = async (namn: string, typ: "partner" | "klubb" = "partner", companyId = "craft") => (await sparaKund({ companyId, typ, namn, klubbar: ["aik"], av: "u1" }))!.id;
const lista = (namn: string, mottagare: { typ: "kund" | "klubb"; id: string }[], o: { rabatt?: number; priser?: { sku: string; pris: number; minQty: number }[]; id?: string; companyId?: string } = {}) =>
  sparaKundprislista({ id: o.id, companyId: o.companyId ?? "craft", namn, rabatt: o.rabatt ?? 0, priser: o.priser ?? [], mottagare, av: "u1" });
const priser = async (f: Parameters<typeof sortiment>[2] = {}) => Object.fromEntries((await sortiment("craft", "aik", f)).map((r) => [r.sku, [r.pris, r.minQty, r.kalla]]));

test("listans egna pris, annars listans rabatt på bolagets pris; andra kunder har bolagets", async () => {
  await produkt("A");
  await produkt("B");
  await produkt("C", 0);
  await sattPris("craft", "A", 200, 10);
  const [a, b] = [await kund("A AB"), await kund("B AB")];
  await lista("A-priser", [{ typ: "kund", id: a }], { rabatt: 0.1, priser: [{ sku: "B", pris: 111.5, minQty: 25 }] });
  assert.deepEqual(await priser({ kundId: a, partner: true }), { A: [180, 10, "kundpris"], B: [111.5, 25, "kundpris"], C: [null, 10, "saknas"] });
  const egna = { A: [200, 10, "prislista"], B: [260, 10, "rabatt"], C: [null, 10, "saknas"] };
  assert.deepEqual(await priser({ kundId: b, partner: true }), egna, "den andra partnern");
  assert.deepEqual(await priser(), egna, "klubben");
});

test("klubbens lista gäller klubben och säljaren, men aldrig en partner; företagets lista går före", async () => {
  await produkt("A");
  await sattPris("craft", "A", 200, 10);
  const [partner, forening] = [await kund("Partner"), await kund("AIK", "klubb")];
  await lista("Klubbpriser", [{ typ: "klubb", id: "aik" }], { rabatt: 0.25 });
  assert.equal((await priser()).A[0], 150);
  assert.equal((await priser({ kundId: forening })).A[0], 150);
  assert.equal((await priser({ partner: true })).A[0], 200, "en partner utan företag");
  assert.equal((await priser({ kundId: partner })).A[0], 200, "säljaren lägger ordern åt en partner");
  await lista("Föreningens", [{ typ: "kund", id: forening }], { rabatt: 0.5 });
  assert.equal((await priser({ kundId: forening })).A[0], 100);
});

test("en mottagare har högst en lista, och bolagen ser inte varandras listor", async () => {
  const a = await kund("A AB");
  const l1 = await lista("Ett", [{ typ: "kund", id: a }]);
  const l2 = await lista("Två", [{ typ: "kund", id: a }, { typ: "klubb", id: "aik" }]);
  const nu = await kundprislistor("craft");
  assert.deepEqual(nu.map((l) => [l.namn, l.mottagare.length]), [["Ett", 0], ["Två", 2]]);
  assert.equal((await gallandeLista("craft", "aik", { kundId: a }))?.id, l2);
  assert.deepEqual(await kundprislistor("merch-mechanics"), []);
  await assert.rejects(lista("Kapad", [], { id: l1, companyId: "merch-mechanics" }), /finns inte/);
  // En kund i ett annat bolag tas inte med som mottagare.
  const annat = await kund("MM-kund", "partner", "merch-mechanics");
  await lista("Tre", [{ typ: "kund", id: annat }]);
  assert.equal((await kundprislistor("craft")).find((l) => l.namn === "Tre")?.mottagare.length, 0);
  await taBortKundprislista(l2, "merch-mechanics");
  assert.equal((await kundprislistor("craft")).length, 3, "ett annat bolag kan inte ta bort listan");
  await taBortKundprislista(l2, "craft");
  assert.equal(await gallandeLista("craft", "aik", { kundId: a }), null);
});

test("ogiltiga listor avvisas", async () => {
  await assert.rejects(lista(" ", []), /namn/);
  await assert.rejects(lista("X", [], { rabatt: 1 }), /0–99/);
  await assert.rejects(lista("X", [], { priser: [{ sku: "A", pris: 0, minQty: 1 }] }), /priserna/);
});

test("ordern sparas med kundens pris, och ändras inte när listan ändras eller kunden tas bort", async () => {
  const p = await produkt("A");
  const a = await kund("A AB");
  const id = await lista("A-priser", [{ typ: "kund", id: a }], { priser: [{ sku: "A", pris: 123.45, minQty: 5 }] });
  const { order } = await sparaUtkast({ companyId: "craft", clubId: "aik", kanal: "partner", anvandare: "p1", kundId: a, rader: [{ clubProductId: p.id, qty: 5 }], leverans: { namn: "Partner AB", adress: "Gatan 1", postnr: "111 22", ort: "Stockholm" } });
  assert.equal(order.netto, 617.25);
  await bekrafta(order.id, "craft", "p1");
  await taBortKundprislista(id, "craft");
  assert.equal((await hamtaOrder(order.id, "craft"))?.rader[0].pris, 123.45);
  assert.equal((await hamtaOrder(order.id, "craft"))?.kund, "A AB");
  await taBortKund(a, "craft");
  assert.equal((await hamtaOrder(order.id, "craft"))?.netto, 617.25);
});
