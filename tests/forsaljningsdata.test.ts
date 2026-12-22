import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { angraInlasning, lasInAnrop, lasInFil, paraOm, ratta, sparadKoppling } from "@/lib/forsaljning/inlasning";
import { skapaKalla } from "@/lib/forsaljning/kallor";
import { inlasningar, ohopparat } from "@/lib/forsaljning/lista";
import { datastatus } from "@/lib/forsaljning/status";
import { arAvbruten, decimaltecken, gissaKolumner, hittaRubriker, klubbNyckel, manadForst, type Saljrad, tolkaDag, tolkaTabell, tolkaTal } from "@/lib/forsaljning/tolka";
import { dashboard, svenskMidnatt } from "@/lib/oversikt/dashboard";
import { artikelnamn, harSiffror, sokArtikel, sokRapportKlubb } from "@/lib/oversikt/sok";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { lasCsv } from "@/lib/register/tabell";
import { stang, testdatabas } from "./hjalp";

/** Den inlästa försäljningen (krav U2 13.3, 13.6): tolkningen, ihopparningen, att inget räknas två gånger, och ångra. */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, orders, order_lines, b2b_orders, b2b_order_lines, production_jobs, order_events, hub_outbox, salj_rader, salj_inlasningar, salj_kallor, salj_par, club_registry CASCADE");
  await query("INSERT INTO club_registry (club_id, reg_name, reg_sport, company_id) VALUES ('aik', 'AIK', 'Fotboll', NULL), ('bik', 'Bollnäs IK', 'Bandy', NULL), ('solna-1', 'Solna IF', 'Fotboll', NULL), ('solna-2', 'Solna IF', 'Friidrott', NULL), ('mm-egen', 'Merchklubben', 'Golf', 'merch-mechanics')");
});
after(stang);

const AR = { fran: svenskMidnatt("2026-01-01"), till: svenskMidnatt("2027-01-01") };
const siffror = async (bolag = "craft") => {
  const d = await dashboard({ bolag, period: AR });
  return [d.nu.ordrar, d.nu.antal, d.nu.forsaljning];
};
let n = 0;
const rad = (r: Partial<Saljrad> = {}): Saljrad => ({ radnr: ++n, dag: "2026-03-02", ordernr: "S-1", klubb: "AIK", artikel: "3410010", titel: "T-shirt", storlek: "M", farg: null, antal: 2, belopp: 200, avbruten: false, ...r });
const fil = (rader: Saljrad[], prov = false, bolag = "craft") => lasInFil(bolag, { namn: "historik.csv", av: null }, rader, [], prov);

async function produkt(bolag: string, klubb: string, sku: string, namn: string) {
  const d = await insertDesign({ name: `D${++n}`, source: { type: "ordmall", template: "kapsel" }, companyId: bolag });
  const [p] = await upsertClubProducts([{ designId: d.id, clubId: klubb, sku, kind: "plagg", title: namn, priceSek: 299, mockupUrl: "", spec: { club: { id: klubb, name: klubb.toUpperCase() }, product: { name: namn } }, status: "publicerad" }]);
  return p;
}

test("siffror och datum tolkas kolumn för kolumn", () => {
  assert.equal(decimaltecken(["1 200,50", "99"]), ",");
  assert.equal(decimaltecken(["1,200.50", "1,300"]), ".");
  assert.equal(decimaltecken(["1.234", "12,5"]), ",");
  assert.deepEqual([decimaltecken(["1.234"]), decimaltecken(["199.992"], true), decimaltecken(["1.234,50", "2.000"], true)], [",", ".", ","], "i en Excelfil är punkten alltid decimaltecknet, om inget annat syns");
  assert.equal(tolkaTal("1.234", ","), 1234);
  assert.equal(tolkaTal("1 234,50 kr", ","), 1234.5);
  assert.equal(tolkaTal("(99,00)", ","), -99);
  assert.equal(tolkaTal("−5", ","), -5);
  assert.equal(tolkaTal("0.125", "."), 0.125);
  assert.equal(tolkaTal("fem", ","), null);
  assert.equal(manadForst(["03/04/2026", "12/31/2026"]), true);
  assert.equal(manadForst(["03/04/2026", "31/12/2026"]), false);
  assert.equal(tolkaDag("03/04/2026"), "2026-04-03");
  assert.equal(tolkaDag("03/04/2026", true), "2026-03-04");
  assert.equal(tolkaDag("20261224"), "2026-12-24");
  assert.equal(tolkaDag("46014"), "2025-12-23");
  assert.equal(tolkaDag("24 dec 2026"), "2026-12-24");
  assert.equal(tolkaDag("2026-02-30"), null);
  // En tid med tidszon räknas till den svenska dagen.
  assert.equal(tolkaDag("2026-06-30T22:30:00Z"), "2026-07-01");
  assert.equal(tolkaDag("2026-06-30 23:59:59"), "2026-06-30");
  assert.ok(arAvbruten("Cancelled") && arAvbruten("Avbruten") && arAvbruten("refunded") && !arAvbruten("partially_refunded") && !arAvbruten("paid"));
  assert.equal(klubbNyckel("  Bollnäs  I.K. "), klubbNyckel("BOLLNÄS I K"));
});

test("kolumnerna gissas ur rubrikerna, men aldrig kunden", () => {
  const g = gissaKolumner(["Orderdatum", "Kund", "Klubb", "Artikelnr", "Benämning", "Antal", "Pris inkl. moms", "Order nr"]);
  assert.deepEqual(g.kolumner, { datum: 0, klubb: 2, artikel: 3, antal: 5, belopp: 6, ordernr: 7, namn: 4 });
  assert.deepEqual(g.belopp, { per: "styck", moms: true });
  assert.equal(gissaKolumner(["Datum", "Kund"]).kolumner.klubb, undefined);
  assert.equal(hittaRubriker([["Försäljning 2026"], [], ["Datum", "Klubb", "Antal"]]), 2);
  const csv = lasCsv("Försäljning 2026\n\nDatum,Klubb,Antal\n2026-01-02,AIK,3\n");
  assert.deepEqual(csv[hittaRubriker(csv)], ["Datum", "Klubb", "Antal"], "en titelrad överst avgör inte vilket tecken som skiljer kolumnerna");
});

test("raderna ur en fil: moms, styckpris, returer, och felen med sin rad", () => {
  const t = tolkaTabell(
    [
      ["Datum", "Klubb", "Artikel", "Antal", "Pris", "Valuta"],
      ["2026-03-01", "AIK", "3410010", "2", "125,00", "SEK"],
      ["2026-03-01", "AIK", "3410010", "-1", "125,00", ""],
      ["", "", "", "3", "375,00", ""],
      ["i går", "AIK", "3410010", "1", "125", ""],
      ["2027-01-01", "AIK", "3410010", "1", "125", ""],
      ["2026-03-01", "", "3410010", "1", "125", ""],
      ["2026-03-01", "AIK", "3410010", "1,5", "125", ""],
      ["2026-03-01", "AIK", "3410010", "1", "12", "EUR"],
    ],
    0,
    { datum: 0, klubb: 1, artikel: 2, antal: 3, belopp: 4, valuta: 5 },
    { per: "styck", moms: true },
    "2026-12-22",
  );
  assert.deepEqual(t.rader.map((r) => [r.radnr, r.antal, r.belopp]), [[2, 2, 200], [3, -1, -100]]);
  assert.deepEqual(t.fel.map((f) => f.rad), [5, 6, 7, 8, 9]);
  assert.match(t.fel[4].text, /EUR/);
});

test("samma fil två gånger räknas en gång, en rättad fil ersätter, och ångra ger tillbaka det gamla", async () => {
  const [a, b] = [rad(), rad({ storlek: "L", antal: 1, belopp: 100 })];
  const forsta = await fil([a, b]);
  assert.deepEqual([forsta.resultat.nya, forsta.resultat.oforandrade], [2, 0]);
  assert.deepEqual(await siffror(), [1, 3, 300]);
  const igen = await fil([a, b]);
  assert.deepEqual([igen.resultat.nya, igen.resultat.oforandrade], [0, 2]);
  assert.deepEqual(await siffror(), [1, 3, 300]);
  const rattad = await fil([{ ...a, belopp: 250 }, b]);
  assert.deepEqual([rattad.resultat.nya, rattad.resultat.uppdaterade, rattad.resultat.oforandrade], [0, 1, 1]);
  assert.deepEqual(await siffror(), [1, 3, 350]);
  assert.equal(await angraInlasning("craft", rattad.id!, null), true);
  assert.deepEqual(await siffror(), [1, 3, 300]);
  // Också när den första ångras, och sist den andra.
  assert.equal(await angraInlasning("craft", forsta.id!, null), true);
  assert.deepEqual(await siffror(), [1, 3, 300]);
  assert.equal(await angraInlasning("craft", igen.id!, null), true);
  assert.deepEqual(await siffror(), [0, 0, 0]);
  assert.equal(await angraInlasning("craft", igen.id!, null), false);
});

test("två likadana rader i samma fil är två rader, och samma ordernummer hos en annan klubb är en annan order", async () => {
  const lika = rad();
  await fil([lika, { ...lika, radnr: lika.radnr + 1 }, rad({ klubb: "Bollnäs IK" })]);
  assert.deepEqual(await siffror(), [2, 6, 600]);
  await fil([lika, { ...lika, radnr: lika.radnr + 1 }]);
  assert.deepEqual(await siffror(), [2, 6, 600]);
});

test("utan ordernummer är en klubbs rader samma dag en order, och samma rad räknas ändå en gång", async () => {
  const rader = [rad({ ordernr: null }), rad({ ordernr: null, artikel: "3440010", titel: "Hoodie", belopp: 500 }), rad({ ordernr: null, dag: "2026-03-03" })];
  await fil(rader);
  await fil(rader);
  assert.deepEqual(await siffror(), [2, 6, 900]);
});

test("provläsningen säger vad som skulle hända och sparar ingenting", async () => {
  const p = await fil([rad({ artikel: "X-1" }), rad({ artikel: "X-1", klubb: "Okända FF" })], true);
  assert.equal(p.id, null);
  assert.deepEqual([p.resultat.nya, p.resultat.utanKlubb, p.resultat.utanArtikel], [2, 1, 2]);
  assert.equal((await query("SELECT 1 FROM salj_rader")).length + (await query("SELECT 1 FROM salj_inlasningar")).length, 0);
});

test("en rad vars order redan finns i Next Wave räknas inte: shoppens ordrar och beställningarna", async () => {
  const p = await produkt("craft", "aik", "3410010", "T-shirt");
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id, created_at) VALUES ('o1', 'IS-1', 'aik', '{}', 250, 'mottagen', 't', 'craft', '2026-03-02T10:00:00Z')");
  await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, qty, unit_sek) VALUES ('l1', 'o1', 0, $1, '3410010', 'plagg', 'T-shirt', 2, 125)", [p.id]);
  const { resultat } = await fil([rad({ ordernr: "IS-1" }), rad({ ordernr: "IS-1", klubb: "Bollnäs IK" })]);
  assert.equal(resultat.redan, 1);
  const d = await dashboard({ bolag: "craft", period: AR });
  assert.deepEqual([d.nu.ordrar, d.nu.antal, d.perKalla.shop.antal, d.perKalla.inlast.antal], [2, 4, 2, 2]);
  // Avbryts ordern i Next Wave är den avbruten, också om den står i filen: den får inte komma tillbaka som inläst.
  await query("UPDATE orders SET status = 'avbruten' WHERE id = 'o1'");
  const e = await dashboard({ bolag: "craft", period: AR });
  assert.deepEqual([e.perKalla.shop.antal, e.perKalla.inlast.antal], [0, 2]);
});

test("beställningens nummer, eget eller New Waves, hindrar att den räknas en gång till, också nekad eller avbruten", async () => {
  const p = await produkt("craft", "aik", "3410010", "T-shirt");
  const lage = async (status: string, extern: string | null) => {
    await query("INSERT INTO b2b_orders (id, number, company_id, club_id, club_name, kanal, skapad_av, status, netto, bekraftad_at, created_at, extern_ref) VALUES ('b1', 'B-7', 'craft', 'aik', 'AIK', 'personal', 'u', $1, 0, '2026-03-02', '2026-03-02', $2) ON CONFLICT (id) DO UPDATE SET status = $1, extern_ref = $2", [status, extern]);
    return siffror();
  };
  await fil([rad({ ordernr: "B-7" })]);
  await lage("bekraftad", null);
  await query("INSERT INTO b2b_order_lines (id, order_id, pos, club_product_id, sku, title, qty, unit_price) VALUES ('b1-0', 'b1', 0, $1, '3410010', 'T-shirt', 2, 100)", [p.id]);
  for (const status of ["bekraftad", "levererad"]) assert.deepEqual(await lage(status, null), [1, 2, 200], status);
  for (const status of ["nekad", "avbruten"]) assert.deepEqual(await lage(status, null), [0, 0, 0], status);
  await fil([rad({ ordernr: "NW-99" })]);
  assert.deepEqual(await lage("bekraftad", "NW-99"), [1, 2, 200], "samma order under New Waves nummer");
});

test("en avbruten order i en senare fil tar bort den ur siffrorna", async () => {
  await fil([rad()]);
  await fil([rad({ avbruten: true })]);
  assert.deepEqual(await siffror(), [0, 0, 0]);
  // Den räknas aldrig: då finns inget att para ihop, och den drar inte ned andelen.
  await fil([rad({ ordernr: "S-9", klubb: "Okända klubben", artikel: "OKÄND-9", avbruten: true })]);
  const o = await ohopparat("craft");
  assert.deepEqual([o.klubbar, o.artiklar, o.rader.length], [0, 0, 0]);
  assert.deepEqual((await datastatus("craft")).rader, 0);
});

test("klubben: exakt namn eller id, aldrig en gissning, och den med sortiment när två heter lika", async () => {
  await fil([rad({ klubb: "aik" }), rad({ klubb: "Solna IF" }), rad({ klubb: "Bollnas" })]);
  let o = await ohopparat("craft");
  assert.deepEqual(o.rader.filter((r) => r.typ === "klubb").map((r) => r.text).sort(), ["Bollnas", "Solna IF"]);
  assert.equal(o.rader.find((r) => r.text === "Bollnas")!.forslag[0].id, "bik");
  await produkt("craft", "solna-2", "TEE", "T-shirt");
  assert.equal(await paraOm("craft"), 1);
  o = await ohopparat("craft");
  assert.deepEqual(o.rader.filter((r) => r.typ === "klubb").map((r) => r.text), ["Bollnas"]);
  // En klubb som är ett annat bolags egen går inte att para ihop med.
  await assert.rejects(ratta("craft", "klubb", klubbNyckel("Bollnas"), "par", "mm-egen", null), /finns inte i bolaget/);
});

test("att rätta en klubb räknar om nycklarna: raden som fanns under rätt namn räknas inte två gånger", async () => {
  await fil([rad()]);
  await fil([rad({ klubb: "Allmänna Idrottsklubben" })]);
  assert.deepEqual(await siffror(), [1, 2, 200]);
  assert.equal(await ratta("craft", "klubb", klubbNyckel("Allmänna Idrottsklubben"), "par", "aik", null), 1);
  assert.deepEqual(await siffror(), [1, 2, 200]);
  // Valet gäller nästa fil också, och går att ta bort.
  await fil([rad({ ordernr: "S-2", klubb: "ALLMÄNNA idrottsklubben" })]);
  assert.deepEqual(await siffror(), [2, 4, 400]);
  await ratta("craft", "klubb", klubbNyckel("Allmänna Idrottsklubben"), null, null, null);
  assert.deepEqual(await siffror(), [1, 2, 200]);
});

test("filtret väljer bland det som räknas, och artikeln heter som i Next Wave", async () => {
  await produkt("merch-mechanics", "aik", "9000", "Annat bolags tröja");
  await produkt("craft", "aik", "3410010", "Basic T-shirt");
  await fil([rad({ artikel: "3410010-100-4", titel: "0 Tee vit stl M" }), rad({ artikel: "Frakt", titel: "Frakt" }), rad({ artikel: "MUGG-1", titel: "Mugg", ordernr: "S-2", klubb: "Bollnäs IK", avbruten: true })]);
  await ratta("craft", "artikel", "frakt", "hoppa", null, null);
  assert.deepEqual(await sokArtikel("craft", ""), [{ id: "3410010", namn: "Basic T-shirt" }]);
  assert.equal(await artikelnamn("craft", "3410010"), "Basic T-shirt");
  assert.deepEqual((await sokRapportKlubb("craft", "")).map((k) => k.id), ["aik"]);
  assert.deepEqual([await harSiffror("craft", "aik"), await harSiffror("craft", "bik"), await harSiffror("tomt", "aik")], [true, false, false]);
});

test("artikeln: numret, storlekens nummer och namnet; frakt hoppas över och ett eget namn behålls", async () => {
  await produkt("craft", "aik", "3410010", "Basic T-shirt");
  await fil([rad(), rad({ artikel: "3410010-100-4", storlek: "L" }), rad({ artikel: "basic t-shirt", storlek: "XL" }), rad({ artikel: "Frakt", titel: "Frakt", antal: 1, belopp: 49 }), rad({ artikel: "MUGG-1", titel: "Mugg", antal: 1, belopp: 80 })]);
  let d = await dashboard({ bolag: "craft", period: AR });
  assert.deepEqual(d.produkter.map((p) => [p.sku, p.titel, p.antal]), [["3410010", "Basic T-shirt", 6], ["Frakt", "Frakt", 1], ["MUGG-1", "Mugg", 1]]);
  assert.deepEqual((await datastatus("craft")).utanArtikel, 2);
  await ratta("craft", "artikel", "frakt", "hoppa", null, null);
  await ratta("craft", "artikel", "mugg-1", "egen", null, null);
  d = await dashboard({ bolag: "craft", period: AR });
  assert.deepEqual([d.nu.antal, d.nu.forsaljning], [7, 680]);
  const s = await datastatus("craft");
  assert.deepEqual([s.rader, s.parade, s.utanArtikel, s.utanKlubb], [5, 5, 0, 0]);
});

test("ett anslutet system: omsända rader sparas inte igen, ändrade ersätter, och dygnet är en inläsning", async () => {
  const { kalla } = await skapaKalla("craft", "Webbshoppen", null);
  const k = { id: kalla.id, companyId: "craft", namn: kalla.namn };
  const [a, b] = [rad({ radnr: 1 }), rad({ radnr: 2, storlek: "L" })];
  assert.equal((await lasInAnrop(k, [a, b])).nya, 2);
  assert.equal((await lasInAnrop(k, [a, b])).oforandrade, 2);
  assert.equal((await query("SELECT 1 FROM salj_rader")).length, 2);
  assert.equal((await lasInAnrop(k, [{ ...a, antal: 3, belopp: 300 }, b], [{ rad: 3, text: "saknar klubb", ordernr: "S-9" }])).uppdaterade, 1);
  assert.deepEqual(await siffror(), [1, 5, 500]);
  const [i, ...fler] = await query<{ id: string; resultat: { rader: number; avvisade: number } }>("SELECT id, resultat FROM salj_inlasningar");
  assert.equal(fler.length, 0);
  assert.deepEqual([i.resultat.rader, i.resultat.avvisade], [6, 1]);
  assert.deepEqual((await inlasningar("craft"))[0].fel, [{ rad: 3, text: "order S-9, saknar klubb" }], "det som avvisades står på dygnets inläsning");
  // Efter att dygnet ångrats börjar en ny inläsning.
  await angraInlasning("craft", i.id, null);
  await lasInAnrop(k, [a]);
  assert.deepEqual(await siffror(), [1, 2, 200]);
});

test("ett anslutet system skickar hela ordern: det som inte längre står i den räknas inte, och ångra ger tillbaka det", async () => {
  const { kalla } = await skapaKalla("craft", "Webbshoppen", null);
  const k = { id: kalla.id, companyId: "craft", namn: kalla.namn };
  const [m, l] = [rad({ radnr: 1 }), rad({ radnr: 2, storlek: "L", antal: 1, belopp: 100 })];
  await fil([rad({ ordernr: "S-1", klubb: "Bollnäs IK", antal: 7, belopp: 700 })]);
  await lasInAnrop(k, [m, l, rad({ radnr: 3, ordernr: "S-2", antal: 5, belopp: 500 })]);
  assert.deepEqual(await siffror(), [3, 15, 1500]);
  // Kunden byter L mot XL: bara XL räknas. Den andra ordern och den andra klubbens order med samma nummer rörs inte.
  const byte = await lasInAnrop(k, [m, { ...l, storlek: "XL" }]);
  assert.deepEqual([byte.nya, byte.oforandrade, byte.borttagna], [1, 1, 1]);
  assert.deepEqual(await siffror(), [3, 15, 1500]);
  assert.equal((await lasInAnrop(k, [m, { ...l, storlek: "XL" }])).borttagna, 0, "samma order igen ändrar inget");
  // En ny dag på hela ordern flyttar den, i stället för att räkna den två gånger.
  assert.equal((await lasInAnrop(k, [{ ...m, dag: "2026-03-05" }, { ...l, storlek: "XL", dag: "2026-03-05" }])).borttagna, 2);
  assert.deepEqual(await siffror(), [3, 15, 1500]);
  // Avvisas en av orderns rader står de gamla kvar; annars skulle ett fel hos avsändaren ta bort försäljning.
  assert.equal((await lasInAnrop(k, [{ ...m, dag: "2026-03-05" }], [{ rad: 2, text: "beloppet är inget tal", ordernr: "S-1" }])).borttagna, 0);
  assert.equal((await lasInAnrop(k, [{ ...m, dag: "2026-03-05" }], [{ rad: 2, text: "raden går inte att läsa", ordernr: null }])).borttagna, 0);
  assert.deepEqual(await siffror(), [3, 15, 1500]);
  // Rättas en klubb räknas nycklarna om, och det borttagna är fortfarande borttaget.
  await ratta("craft", "klubb", klubbNyckel("AIK"), "par", "solna-1", null);
  assert.deepEqual(await siffror(), [3, 15, 1500]);
  // Ett annat system med samma ordernummer tar inte bort det första systemets rader.
  const annat = await skapaKalla("craft", "Ordersystemet", null);
  assert.equal((await lasInAnrop({ id: annat.kalla.id, companyId: "craft", namn: "y" }, [rad({ radnr: 1, storlek: "S", antal: 1, belopp: 100 })])).borttagna, 0);
  assert.deepEqual(await siffror(), [3, 16, 1600]);
});

test("ångras dygnet då en rad togs bort ur ordern räknas den igen", async () => {
  const { kalla } = await skapaKalla("craft", "Webbshoppen", null);
  const k = { id: kalla.id, companyId: "craft", namn: kalla.namn };
  const [m, l] = [rad({ radnr: 1 }), rad({ radnr: 2, storlek: "L" })];
  await lasInAnrop(k, [m, l]);
  await query("UPDATE salj_inlasningar SET dag = dag - 1");
  assert.equal((await lasInAnrop(k, [m])).borttagna, 1);
  assert.deepEqual(await siffror(), [1, 2, 200]);
  const [idag] = await query<{ id: string }>("SELECT id FROM salj_inlasningar ORDER BY dag DESC LIMIT 1");
  await angraInlasning("craft", idag.id, null);
  assert.deepEqual(await siffror(), [1, 4, 400]);
});

test("en klubb som valts bort är avgjord: dess artiklar står inte kvar att para ihop, och raderna räknas som ihopparade", async () => {
  await fil([rad({ klubb: "Företaget AB", artikel: "OKÄND-1", titel: "Penna" })]);
  assert.deepEqual([(await ohopparat("craft")).klubbar, (await ohopparat("craft")).artiklar, (await datastatus("craft")).parade], [1, 1, 0]);
  await ratta("craft", "klubb", klubbNyckel("Företaget AB"), "hoppa", null, null);
  const o = await ohopparat("craft");
  assert.deepEqual([o.klubbar, o.artiklar], [0, 0]);
  const s = await datastatus("craft");
  assert.deepEqual([s.rader, s.parade, s.utanKlubb, s.utanArtikel], [1, 1, 0, 0]);
});

test("filen och systemet kan lämna samma order utan att den räknas två gånger", async () => {
  const { kalla } = await skapaKalla("craft", "Webbshoppen", null);
  await lasInAnrop({ id: kalla.id, companyId: "craft", namn: "x" }, [rad()]);
  const f = await fil([rad()]);
  assert.deepEqual(await siffror(), [1, 2, 200]);
  await angraInlasning("craft", f.id!, null);
  assert.deepEqual(await siffror(), [1, 2, 200]);
});

test("bolagen: varken rader, val eller koppling delas", async () => {
  await lasInFil("craft", { namn: "a.csv", rubriker: ["Datum", "Klubb"], kolumner: { datum: 0 }, belopp: { per: "rad", moms: false }, av: null }, [rad({ klubb: "Gnagarna" })], [], false);
  await fil([rad({ klubb: "Gnagarna" })], false, "merch-mechanics");
  await ratta("craft", "klubb", "gnagarna", "par", "aik", null);
  assert.deepEqual(await siffror("craft"), [1, 2, 200]);
  assert.deepEqual(await siffror("merch-mechanics"), [0, 0, 0]);
  assert.ok(await sparadKoppling("craft", ["datum", "KLUBB"]));
  assert.equal(await sparadKoppling("merch-mechanics", ["Datum", "Klubb"]), null);
  const [i] = await query<{ id: string }>("SELECT id FROM salj_inlasningar WHERE company_id = 'craft'");
  assert.equal(await angraInlasning("merch-mechanics", i.id, null), false);
});
