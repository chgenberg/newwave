import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { korFlodet, skickaOrder, tillFlodet } from "@/lib/b2b/flode";
import { beloppen, kr, nettoText } from "@/lib/b2b/belopp";
import { leveransFel } from "@/lib/b2b/leverans";
import { allaPriser, avbrytOrder, bekrafta, godkannOrder, hamtaOrder, listaOrdrar, prisFor, sammanstall, sattPris, sortiment, sparaUtkast, sparaVillkor, villkor } from "@/lib/b2b/order";
import { anvandarensTillatna, sattAnvandarensKlubbar, sattRoll, skapaAnvandare } from "@/lib/konto/repo";
import { catalogProduct } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Bulk- och B2B-beställningarna (krav 11 och 15): priset, minsta antal, sammanställningen, godkännandet och orderflödet. */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, b2b_orders, b2b_order_lines, b2b_prices, b2b_settings CASCADE");
  delete process.env.NWG_B2B_URL;
  delete process.env.NWG_B2B_KEY;
});
after(stang);

const STORLEKAR = "120160";
const LEVERANS = { namn: "AIK Friidrott", adress: "Solnavägen 1", postnr: "171 45", ort: "Solna" };

async function produkt(bolag: string, klubb: string, sku: string, pris: number, status: "publicerad" | "utkast" = "publicerad") {
  const d = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: bolag });
  const [p] = await upsertClubProducts([{ designId: d.id, clubId: klubb, sku, kind: "plagg", title: `Produkt ${sku}`, priceSek: pris, mockupUrl: "", spec: { club: { id: klubb, name: "AIK Friidrott" } }, status }]);
  return p;
}

test("priset: prislistan först, annars shoppens pris utan moms minus rabatten, annars inget", async () => {
  const v = await villkor("craft");
  assert.equal(v.rabatt, 0.35);
  assert.equal(v.minQty, 10);
  const lista = new Map([["A", { pris: 120, minQty: 25 }]]);
  assert.deepEqual(prisFor("A", 299, lista, v), { pris: 120, minQty: 25, kalla: "prislista" });
  assert.deepEqual(prisFor("B", 300, lista, v), { pris: 156, minQty: 10, kalla: "rabatt" }, "300 kr med moms är 240 kr utan, och 156 kr med 35 % rabatt");
  assert.deepEqual(prisFor("C", 0, lista, v), { pris: null, minQty: 10, kalla: "saknas" });
});

test("sortimentet: klubbens publicerade produkter i bolaget, med bolagets priser", async () => {
  await produkt("craft", "aik", "X1", 300);
  await produkt("craft", "aik", "X2", 300, "utkast");
  await produkt("craft", "bik", "X3", 300);
  await produkt("merch-mechanics", "aik", "X4", 300);
  await sattPris("craft", "X1", 150, 20);
  const s = await sortiment("craft", "aik");
  assert.deepEqual(s.map((r) => [r.sku, r.pris, r.minQty, r.kalla]), [["X1", 150, 20, "prislista"]]);
  assert.deepEqual(s[0].storlekar.map((x) => x.size), ["One size"]);
});

test("sammanställningen: ihopslagna rader, storlek, minsta antal, moms och okända produkter", async (t) => {
  const p = await produkt("craft", "aik", "X1", 300);
  await sparaVillkor("craft", { minQty: 12 });
  let s = await sammanstall("craft", "aik", [
    { clubProductId: p.id, qty: 5 },
    { clubProductId: p.id, qty: 5 },
    { clubProductId: "finns-inte", qty: 3 },
  ]);
  assert.equal(s.rader.length, 1);
  assert.equal(s.rader[0].qty, 10);
  assert.equal(s.rader[0].pris, 156);
  assert.equal(s.netto, 1560);
  assert.equal(s.moms, 390);
  assert.equal(s.brutto, 1950, "300 kr minus 35 %, gånger tio");
  assert.ok(s.fel.some((f) => /minst 12 st \(nu 10\)/.test(f)));
  assert.ok(s.fel.some((f) => /finns inte i klubbens sortiment/.test(f)));
  s = await sammanstall("craft", "aik", [{ clubProductId: p.id, qty: 12 }]);
  assert.deepEqual(s.fel, []);

  if (!catalogProduct(STORLEKAR)?.sizes.includes("M")) return t.skip("katalogen saknar plagget med storlekar");
  const g = await produkt("craft", "aik", STORLEKAR, 0);
  s = await sammanstall("craft", "aik", [{ clubProductId: g.id, qty: 4 }, { clubProductId: g.id, size: "M", qty: 6 }, { clubProductId: g.id, size: "Q", qty: 1 }]);
  assert.equal(s.rader.length, 1);
  assert.ok(s.fel.some((f) => /välj en storlek/.test(f)));
  assert.equal(s.prisSaknas, true);
  assert.ok(s.varningar.some((v) => /sätts av New Wave/.test(v)));
});

test("utkast, bekräftelse och godkännande: personalen direkt, klubben via godkännande", async () => {
  const p = await produkt("craft", "aik", "X1", 300);
  const { order } = await sparaUtkast({ companyId: "craft", clubId: "aik", kanal: "personal", anvandare: "u1", rader: [{ clubProductId: p.id, qty: 10 }] });
  assert.match(order.number, /^B-\d{6}$/);
  assert.equal(order.status, "utkast");
  await assert.rejects(bekrafta(order.id, "craft", "u1"), /leveransadressen/);
  await sparaUtkast({ id: order.id, companyId: "craft", clubId: "aik", kanal: "personal", anvandare: "u1", rader: [{ clubProductId: p.id, qty: 15 }], leverans: LEVERANS });
  assert.equal((await bekrafta(order.id, "craft", "u1")).status, "bekraftad");
  await assert.rejects(sparaUtkast({ id: order.id, companyId: "craft", clubId: "aik", kanal: "personal", anvandare: "u1", rader: [{ clubProductId: p.id, qty: 20 }] }), /redan bekräftad/);

  const k = (await sparaUtkast({ companyId: "craft", clubId: "aik", kanal: "klubb", anvandare: "k1", rader: [{ clubProductId: p.id, qty: 10 }], leverans: LEVERANS })).order;
  assert.equal((await bekrafta(k.id, "craft", "k1")).status, "att_godkanna");
  await godkannOrder(k.id, "craft", "u1");
  const godkand = await hamtaOrder(k.id, "craft");
  assert.equal(godkand?.status, "bekraftad");
  assert.equal(godkand?.godkandAv, "u1");
  // Under beloppsgränsen behövs inget godkännande.
  await sparaVillkor("craft", { godkannOver: 5000 });
  const liten = (await sparaUtkast({ companyId: "craft", clubId: "aik", kanal: "klubb", anvandare: "k1", rader: [{ clubProductId: p.id, qty: 10 }], leverans: LEVERANS })).order;
  assert.equal((await bekrafta(liten.id, "craft", "k1")).status, "bekraftad");
  await avbrytOrder(liten.id, "craft", "Fel storlekar");
  assert.equal((await hamtaOrder(liten.id, "craft"))?.status, "avbruten");
  await assert.rejects(avbrytOrder(liten.id, "craft"), /går inte att avbryta/);
});

test("bolagen och klubbspärren: ingen ser någon annans order", async () => {
  const p = await produkt("craft", "aik", "X1", 300);
  const { order } = await sparaUtkast({ companyId: "craft", clubId: "aik", kanal: "personal", anvandare: "u1", rader: [{ clubProductId: p.id, qty: 10 }] });
  assert.equal(await hamtaOrder(order.id, "merch-mechanics"), null);
  assert.equal(await hamtaOrder(order.id, "craft", ["bik"]), null);
  assert.equal((await hamtaOrder(order.id, "craft", ["aik"]))?.id, order.id);
  assert.equal((await listaOrdrar({ companyId: "craft", klubbar: ["bik"] })).length, 0);
  // En säljare når bara sina klubbar; administratören bolagets.
  const s = await skapaAnvandare({ email: "saljare@exempel.se", name: "Säljare" });
  await sattRoll(s.id, "craft", "saljare");
  await sattAnvandarensKlubbar(s.id, "craft", ["aik"]);
  assert.deepEqual(await anvandarensTillatna({ userId: s.id, companyId: "craft", roll: "saljare" }, ["aik", "bik"]), ["aik"]);
  assert.deepEqual(await anvandarensTillatna({ userId: s.id, companyId: "craft", roll: "admin" }, ["aik", "bik"]), ["aik", "bik"]);
  assert.deepEqual(await anvandarensTillatna({ userId: s.id, companyId: "merch-mechanics", roll: "partner" }, ["aik"]), []);
});

test("orderflödet: väntar utan koppling, skickas, nekas eller provas igen", async () => {
  const p = await produkt("craft", "aik", "X1", 300);
  const ny = async () => {
    const { order } = await sparaUtkast({ companyId: "craft", clubId: "aik", kanal: "personal", anvandare: "u1", rader: [{ clubProductId: p.id, qty: 10 }], leverans: LEVERANS });
    await bekrafta(order.id, "craft", "u1");
    return order;
  };
  const a = await ny();
  assert.equal((await skickaOrder(a.id, "craft")).status, "vantar");
  process.env.NWG_B2B_URL = "https://nw.example/orders";
  process.env.NWG_B2B_KEY = "nyckel";
  let sett: { url: string; init: RequestInit } | null = null;
  const ok = (async (url: string, init: RequestInit) => {
    sett = { url, init };
    return new Response(JSON.stringify({ reference: "NW-555" }), { status: 201 });
  }) as unknown as typeof fetch;
  assert.equal((await skickaOrder(a.id, "craft", ok)).status, "skickad");
  const skickad = await hamtaOrder(a.id, "craft");
  assert.equal(skickad?.externRef, "NW-555");
  assert.equal((sett!.init.headers as Record<string, string>)["Idempotency-Key"], a.number);
  assert.deepEqual(JSON.parse(String(sett!.init.body)), JSON.parse(JSON.stringify(tillFlodet(skickad!))));

  const b = await ny();
  const nej = (async () => new Response("Okänd artikel", { status: 422 })) as unknown as typeof fetch;
  assert.equal((await skickaOrder(b.id, "craft", nej)).status, "avvikelse");
  assert.match((await hamtaOrder(b.id, "craft"))?.avvikelse ?? "", /422/);

  const c = await ny();
  const nere = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
  assert.deepEqual(await korFlodet(nere), { skickade: 0, avvikelser: 0, vantar: 1 });
  assert.equal((await hamtaOrder(c.id, "craft"))?.status, "bekraftad");
});

test("leveransuppgifterna: ogiltiga stoppas vid bekräftelsen, och utkastet står kvar", async () => {
  assert.deepEqual(leveransFel(LEVERANS), {});
  assert.deepEqual(leveransFel({ ...LEVERANS, telefon: "+46 (0)8-123 45 67", epost: "kansli@aik.se", kontakt: "Åsa" }), {});
  const samma = Object.fromEntries(["namn", "adress", "postnr", "ort", "kontakt", "telefon", "epost"].map((k) => [k, "58562"]));
  assert.deepEqual(Object.keys(leveransFel(samma)).sort(), ["adress", "epost", "kontakt", "namn", "ort", "telefon"]);
  assert.ok(leveransFel({ ...LEVERANS, postnr: "1714" }).postnr);
  assert.deepEqual(Object.keys(leveransFel({})), ["namn", "adress", "postnr", "ort"]);

  const p = await produkt("craft", "aik", "X1", 300);
  const { order } = await sparaUtkast({ companyId: "craft", clubId: "aik", kanal: "personal", anvandare: "a", rader: [{ clubProductId: p.id, qty: 10 }], leverans: samma });
  await assert.rejects(bekrafta(order.id, "craft", "a"), /E-postadressen stämmer inte/);
  assert.equal((await hamtaOrder(order.id, "craft"))?.status, "utkast");
});

test("en summa där pris saknas visas aldrig som 0 kr, och prislistan ger priset", async () => {
  assert.deepEqual(beloppen(1000, 250, false), { netto: kr(1000), moms: kr(250), totalt: kr(1250) });
  assert.deepEqual(beloppen(0, 0, true), { netto: "–", moms: "–", totalt: "Sätts av New Wave" });
  assert.equal(beloppen(1000, 250, true).totalt, "Sätts av New Wave");
  assert.equal(nettoText(0, true), "Pris saknas");
  const p = await produkt("craft", "aik", "X1", 0);
  assert.equal((await sammanstall("craft", "aik", [{ clubProductId: p.id, qty: 10 }])).prisSaknas, true);
  await sattPris("craft", "X1", 129.5, 5);
  assert.deepEqual(await allaPriser("craft"), { X1: { pris: 129.5, minQty: 5 } });
  assert.deepEqual(await allaPriser("merch-mechanics"), {});
  const s = await sammanstall("craft", "aik", [{ clubProductId: p.id, qty: 10 }]);
  assert.deepEqual([s.prisSaknas, s.netto], [false, 1295]);
});
