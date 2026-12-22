import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import ExcelJS from "exceljs";
import { GET as enOrder } from "@/app/api/v1/b2b/ordrar/[id]/excel/route";
import { GET as allaOrdrar } from "@/app/api/v1/b2b/ordrar/excel/route";
import { POST as besked } from "@/app/api/v1/b2b/status/route";
import { vantarMottagare } from "@/lib/b2b/besked";
import { skickaOrder, tillFlodet } from "@/lib/b2b/flode";
import { orderHandelser } from "@/lib/b2b/handelser";
import { type Insyn, insynFor } from "@/lib/b2b/insyn";
import { antalPerLage, avbrytOrder, bekrafta, BristFel, farAndra, godkannOrder, hamtaOrder, listaOrdrar, nekaOrder, type OrderRad, skickaIgen, sortiment, sparaUtkast, sparaVillkor, utanPriser, villkor } from "@/lib/b2b/order";
import { uppdateraStatus } from "@/lib/b2b/status";
import { KAKA, kontoNyckel } from "@/lib/konto/kaka";
import { sattKund, sparaKund } from "@/lib/konto/kund";
import { sattAnvandarensKlubbar, sattRatt, sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";
import { catalogProduct } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { applyStock } from "@/lib/poc/hub/stock";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Ordern från utkast till levererad: plagget och trycket, lagret per färg, rättning och omsändning, statusbeskeden, insynen och Excel. */

const NYCKEL = "statusnyckel-for-testet";

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, b2b_orders, b2b_order_lines, b2b_prices, b2b_settings, b2b_price_lists, kunder CASCADE");
  await applyStock([]);
  await query("DO $$ BEGIN IF to_regclass('stock_levels') IS NOT NULL THEN TRUNCATE stock_levels, stock_skus; END IF; IF to_regclass('stock_reservations') IS NOT NULL THEN TRUNCATE stock_reservations; END IF; END $$");
  delete process.env.NWG_B2B_URL;
  delete process.env.NWG_B2B_KEY;
  process.env.NWG_B2B_STATUS_KEY = NYCKEL;
});
after(async () => {
  delete process.env.NWG_B2B_STATUS_KEY;
  await stang();
});

const LEVERANS = { namn: "AIK Friidrott", adress: "Solnavägen 1", postnr: "171 45", ort: "Solna" };

async function plagg(p: { klubb?: string; bolag?: string; sku?: string; farg?: { hex: string; name?: string }; namn?: string } = {}) {
  const { klubb = "aik", bolag = "craft", sku = "craft-hoodie", farg = { hex: "#111111", name: "Svart" }, namn = "Retroskript" } = p;
  const d = await insertDesign({ name: namn, source: { type: "ordmall", template: "kapsel" }, companyId: bolag });
  const bas = sku === "craft-hoodie" ? "p004" : `nwg-${sku}`;
  const spec = { v: 1, kind: "plagg", club: { id: klubb, name: "AIK Friidrott", colors: ["#111111"], logo: "" }, product: { sku, name: "Hoodie", baseId: bas, garment: farg.hex }, color: farg, print: { zone: "brost", method: "screentryck", sizeCm: 22 }, design: { id: d.id, name: namn, type: "ordmall", variant: { main: "AIK", sub: "SOLNA" } } };
  const [r] = await upsertClubProducts([{ designId: d.id, clubId: klubb, sku, kind: "plagg", title: `${namn} ${farg.name ?? ""}`.trim(), priceSek: 500, mockupUrl: "", spec, status: "publicerad" }]);
  return r;
}
const utkast = (rader: OrderRad[], o: Partial<Parameters<typeof sparaUtkast>[0]> = {}) => sparaUtkast({ companyId: "craft", clubId: "aik", kanal: "personal", anvandare: "u1", rader, leverans: LEVERANS, ...o }).then((r) => r.order);

async function person(roll: Roll, epost: string, klubbar: string[] = [], bolag = "craft") {
  const u = await skapaAnvandare({ email: epost });
  await sattRoll(u.id, bolag, roll);
  if (klubbar.length) await sattAnvandarensKlubbar(u.id, bolag, klubbar);
  const s = await skapaSession(u.id, "lank", bolag);
  return { id: u.id, cookie: `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}` };
}

test("raden bär plaggets färg och trycket, och de följer med till orderflödet", async () => {
  const p = await plagg();
  const o = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }]);
  const r = o.rader[0];
  assert.deepEqual(r.plagg.farg, { namn: "Svart", hex: "#111111" });
  assert.deepEqual([r.plagg.tryck?.design, r.plagg.tryck?.texter, r.plagg.tryck?.metod, r.plagg.tryck?.storlekCm], ["Retroskript", "AIK · SOLNA", "Screentryck", 22]);
  await bekrafta(o.id, "craft", "u1");
  // Ordern ändras inte av att produkten ändras efteråt.
  await query("UPDATE club_products SET spec = jsonb_set(spec, '{color}', '{\"hex\":\"#FFFFFF\",\"name\":\"Vit\"}') WHERE id = $1", [p.id]);
  const rad = tillFlodet((await hamtaOrder(o.id, "craft"))!).lines[0];
  assert.deepEqual(rad.color, { code: null, name: "Svart", hex: "#111111" });
  assert.equal(rad.print?.design, "Retroskript");
  assert.equal(rad.print?.texts, "AIK · SOLNA");
  assert.equal(rad.size, "M");
  assert.equal(rad.clubProductId, p.id);
});

test("New Waves artikelnummer med färg och storlek står på raden", async (t) => {
  const { nwgPlagg } = await import("@/lib/nwg/sortiment");
  const n = nwgPlagg("3410010");
  if (!n || !catalogProduct("3410010")) return t.skip("New Waves sortiment är inte hämtat på den här datorn");
  const farg = n.farger.find((f) => f.hex && Object.keys(n.skuer).some((s) => s.startsWith(`${f.kod}-`)))!;
  const storlek = n.storlekar.find((s) => n.skuer[`${farg.kod}-${s.kod}`] !== undefined)!;
  const p = await plagg({ sku: "3410010", farg: { hex: farg.hex! } });
  const o = await utkast([{ clubProductId: p.id, size: catalogProduct("3410010")!.sizes.find((s) => s.toLowerCase() === storlek.namn.toLowerCase()) ?? storlek.namn, qty: 10 }]);
  assert.equal(o.rader[0].plagg.nw?.nr, "3410010");
  assert.equal(o.rader[0].plagg.nw?.sku, `3410010-${o.rader[0].plagg.farg?.kod}-${storlek.kod}`);
  assert.equal(tillFlodet(o).lines[0].product.sku, o.rader[0].plagg.nw?.sku);
});

test("lagret räknas per färg, och en brist ska godtas innan ordern bekräftas", async () => {
  const svart = await plagg();
  const svart2 = await plagg({ namn: "Bågen" });
  const vit = await plagg({ farg: { hex: "#FFFFFF", name: "Vit" } });
  await applyStock([
    { sku: "craft-hoodie", size: "M", color: "#111111", available: 15, incoming: 100, eta: "2027-02-01" },
    { sku: "craft-hoodie", size: "M", color: "#FFFFFF", available: 200 },
  ]);
  const s = await sortiment("craft", "aik");
  const finns = (id: string) => s.find((r) => r.clubProductId === id)?.storlekar.find((x) => x.size === "M")?.available;
  assert.equal(finns(svart.id), 15);
  assert.equal(finns(vit.id), 200);

  // Två tryck på samma svarta plagg delar på lagret: 10 + 10 räcker inte när det finns 15.
  const o = await utkast([{ clubProductId: svart.id, size: "M", qty: 10 }, { clubProductId: svart2.id, size: "M", qty: 10 }, { clubProductId: vit.id, size: "M", qty: 50 }]);
  await assert.rejects(bekrafta(o.id, "craft", "u1"), (e: unknown) => {
    assert.ok(e instanceof BristFel);
    assert.deepEqual(e.brister, [{ clubProductId: svart2.id, title: "Bågen Svart", size: "M", antal: 10, finns: 5, eta: "2027-02-01" }]);
    return true;
  });
  assert.equal((await hamtaOrder(o.id, "craft"))?.status, "utkast", "ordern står kvar som utkast");
  assert.equal((await bekrafta(o.id, "craft", "u1", { godtaBrist: true })).status, "bekraftad");
  const klar = (await hamtaOrder(o.id, "craft"))!;
  assert.deepEqual(klar.rader.map((r) => r.saknas), [0, 5, 0]);
  assert.equal(tillFlodet(klar).lines[1].backorderQty, 5);
  assert.ok((await orderHandelser(o.id)).some((h) => h.text === "Restnotering godtagen"));
});

test("lagret räknas av när ordern är bekräftad, så att nästa order ser det som är kvar", async () => {
  const p = await plagg();
  await applyStock([{ sku: "craft-hoodie", size: "M", color: "#111111", available: 15 }]);
  const kvar = async () => (await sortiment("craft", "aik"))[0].storlekar.find((x) => x.size === "M")?.available;
  const rader = [{ clubProductId: p.id, size: "M", qty: 10 }];
  const [a, b] = [await utkast(rader), await utkast(rader, { kanal: "klubb" })];
  assert.equal(await kvar(), 15, "ett utkast räknar inte av");
  await bekrafta(a.id, "craft", "u1");
  assert.equal(await kvar(), 5);
  await assert.rejects(bekrafta(b.id, "craft", "u1"), BristFel, "den andra ordern får veta att det inte räcker");
  assert.equal((await bekrafta(b.id, "craft", "u1", { godtaBrist: true })).status, "att_godkanna");
  assert.equal(await kvar(), 5, "en order som väntar på godkännande räknar inte av");
  // Avbryts den första kommer plaggen tillbaka, och den andra tar dem när den godkänns.
  await avbrytOrder(a.id, "craft", "Ändrade sig", "u1");
  assert.equal(await kvar(), 15);
  await godkannOrder(b.id, "craft", "u1");
  assert.equal(await kvar(), 5);
  // Säger orderflödet nej lämnas de tillbaka; skickas ordern igen räknas de av en gång.
  process.env.NWG_B2B_URL = "https://nw.example/orders";
  process.env.NWG_B2B_KEY = "nyckel";
  const svara = (status: number) => (async () => new Response("", { status })) as unknown as typeof fetch;
  await skickaOrder(b.id, "craft", svara(422));
  assert.equal(await kvar(), 15);
  await skickaIgen(b.id, "craft", "u1");
  assert.equal(await kvar(), 5);
  await skickaOrder(b.id, "craft", svara(201));
  assert.equal(await kvar(), 5);
  await uppdateraStatus({ id: b.id, companyId: "craft", status: "avbruten", kalla: "person", av: "u1" });
  assert.equal(await kvar(), 15);
});

test("en nekad order rättas av beställaren och skickas om", async () => {
  const p = await plagg();
  const klubb = await person("klubb", "klubb@exempel.se", ["aik"]);
  const insyn: Insyn = { klubbar: ["aik"], userId: klubb.id, kundId: null, roll: "klubb" };
  const o = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }], { kanal: "klubb", anvandare: klubb.id, insyn });
  assert.equal((await bekrafta(o.id, "craft", klubb.id, { insyn })).status, "att_godkanna");
  assert.deepEqual(await antalPerLage("craft"), { att_godkanna: 1 });
  await assert.rejects(nekaOrder(o.id, "craft", "u1", "  "), /vad som ska rättas/);
  await assert.rejects(nekaOrder(o.id, "merch-mechanics", "u1", "Fel bolag"), /väntar inte/);
  await nekaOrder(o.id, "craft", "u1", "Välj storlek L i stället.");
  const nekad = (await hamtaOrder(o.id, "craft", insyn))!;
  assert.deepEqual([nekad.status, nekad.avvikelse, farAndra(nekad, insyn)], ["nekad", "Välj storlek L i stället.", true]);
  await utkast([{ clubProductId: p.id, size: "L", qty: 12 }], { id: o.id, anvandare: klubb.id, insyn });
  assert.equal((await bekrafta(o.id, "craft", klubb.id, { insyn })).status, "att_godkanna");
  const om = (await hamtaOrder(o.id, "craft"))!;
  assert.deepEqual([om.avvikelse, om.revision, om.number === o.number], [undefined, 1, true], "orderflödet har inte sett ordern, så den är fortfarande den första");
  await godkannOrder(o.id, "craft", "u1");
  assert.deepEqual((await orderHandelser(o.id)).map((h) => h.status), ["skapad", "att_godkanna", "nekad", "att_godkanna", "bekraftad"]);
  await assert.rejects(utkast([{ clubProductId: p.id, size: "L", qty: 14 }], { id: o.id, anvandare: klubb.id, insyn }), /redan bekräftad/);
});

test("en order som orderflödet nekat får ett nytt revisionsnummer när den skickas igen", async () => {
  const p = await plagg();
  const o = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }]);
  await bekrafta(o.id, "craft", "u1");
  process.env.NWG_B2B_URL = "https://nw.example/orders";
  process.env.NWG_B2B_KEY = "nyckel";
  const nycklar: string[] = [];
  const svara = (status: number, body: string) => (async (_u: string, init: RequestInit) => {
    nycklar.push((init.headers as Record<string, string>)["Idempotency-Key"]);
    return new Response(body, { status });
  }) as unknown as typeof fetch;
  assert.equal((await skickaOrder(o.id, "craft", svara(422, "Okänd artikel"))).status, "avvikelse");
  await skickaIgen(o.id, "craft", "u1");
  assert.equal((await skickaOrder(o.id, "craft", svara(503, ""))).status, "vantar");
  assert.equal((await skickaOrder(o.id, "craft", svara(201, '{"reference":"NW-1"}'))).status, "skickad");
  assert.deepEqual(nycklar, [o.number, `${o.number}-r2`, `${o.number}-r2`]);

  // Ändras raderna i stället räknas revisionen upp vid bekräftelsen.
  const b = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }]);
  await bekrafta(b.id, "craft", "u1");
  await skickaOrder(b.id, "craft", svara(400, "Fel storlek"));
  await utkast([{ clubProductId: p.id, size: "L", qty: 10 }], { id: b.id });
  await bekrafta(b.id, "craft", "u1");
  assert.equal((await hamtaOrder(b.id, "craft"))?.revision, 2);
});

const skickaBesked = (body: unknown, headers: Record<string, string> = { "x-api-key": NYCKEL }) => besked(new Request("http://localhost/api/v1/b2b/status", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }));

test("New Waves besked: fel nyckel nekas, spårningen sparas, dubbletter och gamla besked flyttar inget", async () => {
  const p = await plagg();
  const o = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }]);
  await bekrafta(o.id, "craft", "u1");
  assert.equal((await skickaBesked({ order: o.number, status: "shipped" }, {})).status, 401);
  assert.equal((await skickaBesked({ order: o.number, status: "shipped" }, { "x-api-key": "fel" })).status, 401);
  assert.equal((await skickaBesked({ order: o.number, status: "okänt" })).status, 400);
  assert.equal((await skickaBesked({ order: "B-999999999", status: "shipped" })).status, 404);

  const pavag = { order: o.number, status: "shipped", eventId: "e1", reference: "NW-7", occurredAt: "2026-12-01T08:00:00Z", tracking: { carrier: "PostNord", number: "123", url: "https://sparning.example/123" } };
  assert.deepEqual(await (await skickaBesked(pavag, { Authorization: `Bearer ${NYCKEL}` })).json(), { order: o.number, status: "shipped", changed: true });
  assert.deepEqual(await (await skickaBesked(pavag)).json(), { order: o.number, status: "shipped", changed: false, duplicate: true });
  // Ett äldre besked som kommer sent flyttar inte ordern bakåt.
  assert.equal((await (await skickaBesked({ order: o.number, status: "in_production", eventId: "e0" })).json()).status, "shipped");
  let nu = (await hamtaOrder(o.id, "craft"))!;
  assert.deepEqual([nu.status, nu.externRef, nu.sparning], ["pa_vag", "NW-7", { transportor: "PostNord", nummer: "123", lank: "https://sparning.example/123" }]);
  assert.equal((await skickaBesked({ order: o.number, status: "delivered" })).status, 200);
  assert.equal((await skickaBesked({ order: o.number, status: "cancelled" })).status, 409, "en levererad order avbryts inte av ett besked");
  // En länk som inte är en webbadress visas aldrig.
  await skickaBesked({ order: o.number, status: "delivered", tracking: { url: "javascript:alert(1)" } });
  nu = (await hamtaOrder(o.id, "craft"))!;
  assert.deepEqual([nu.status, nu.sparning.lank], ["levererad", "https://sparning.example/123"]);

  delete process.env.NWG_B2B_STATUS_KEY;
  assert.equal((await skickaBesked(pavag)).status, 401, "utan nyckel på servern är vägen stängd");
});

test("ett sent besked om nej eller avbrott stoppar inte en order som gått vidare, och det loggas", async () => {
  const p = await plagg();
  const o = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }]);
  await bekrafta(o.id, "craft", "u1");
  const sand = async (status: string, occurredAt: string) => ((await (await skickaBesked({ order: o.number, status, occurredAt, eventId: `${status}-${occurredAt}` })).json()) as { status: string; changed: boolean });
  await sand("in_production", "2026-12-02T10:00:00Z");
  assert.deepEqual(await sand("rejected", "2026-12-01T10:00:00Z"), { order: o.number, status: "in_production", changed: false });
  assert.deepEqual(await sand("cancelled", "2026-12-01T11:00:00Z"), { order: o.number, status: "in_production", changed: false });
  assert.equal((await orderHandelser(o.id)).filter((h) => ["avvikelse", "avbruten"].includes(h.status)).length, 2);
  // Ett nytt nej gäller, och hävs inte av ett äldre besked om produktion.
  assert.equal((await sand("rejected", "2026-12-03T10:00:00Z")).changed, true);
  assert.deepEqual(await sand("shipped", "2026-12-02T12:00:00Z"), { order: o.number, status: "rejected", changed: false });
  assert.equal((await sand("shipped", "2026-12-04T10:00:00Z")).status, "shipped");
});

test("den som inte ser priser får en order utan dem", async () => {
  const p = await plagg();
  const o = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }]);
  assert.ok(o.netto > 0);
  assert.doesNotMatch(JSON.stringify(utanPriser(o)), new RegExp(`"(?:pris|netto)":[1-9]`));
  assert.equal(utanPriser(o).rader[0].qty, 10);
});

test("personalen sätter läget för hand, åt båda håll, och bara i sitt bolag", async () => {
  const p = await plagg();
  const o = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }]);
  const satt = (status: Parameters<typeof uppdateraStatus>[0]["status"], companyId = "craft") => uppdateraStatus({ id: o.id, companyId, status, kalla: "person", av: "u1" });
  await assert.rejects(satt("skickad"), /går inte att ändra/, "ett utkast har inget läge att sätta");
  await bekrafta(o.id, "craft", "u1");
  await assert.rejects(satt("skickad", "merch-mechanics"), /finns inte/);
  assert.equal((await satt("levererad")).status, "levererad");
  assert.equal((await satt("pa_vag")).status, "pa_vag");
  assert.ok((await hamtaOrder(o.id, "craft"))?.skickadAt);
});

test("två partners med samma klubb ser inte varandras ordrar, men kollegan i samma företag gör det", async () => {
  const p = await plagg();
  const [a, b, kollega, klubben, salj] = await Promise.all([person("partner", "a@exempel.se", ["aik"]), person("partner", "b@exempel.se", ["aik"]), person("partner", "kollega@exempel.se"), person("klubb", "klubben@exempel.se", ["aik"]), person("saljare", "salj@exempel.se", ["aik"])]);
  const kund = (await sparaKund({ companyId: "craft", typ: "partner", namn: "Partner A AB", klubbar: ["aik"], av: "u1" }))!;
  await sattKund(a.id, "craft", kund.id);
  await sattKund(kollega.id, "craft", kund.id);
  const syn = async (u: { id: string }, roll: Roll) => (await insynFor({ userId: u.id, companyId: "craft", roll }))!;
  const ia = await syn(a, "partner");
  assert.deepEqual([ia.kundId, ia.klubbar], [kund.id, ["aik"]]);
  const o = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }], { kanal: "partner", anvandare: a.id, insyn: ia, kundId: ia.kundId });
  const ser = async (i: Insyn) => [(await listaOrdrar({ companyId: "craft", klubbar: i })).length, Boolean(await hamtaOrder(o.id, "craft", i))];
  assert.deepEqual(await ser(ia), [1, true]);
  assert.deepEqual(await ser(await syn(kollega, "partner")), [1, true]);
  assert.deepEqual(await ser(await syn(b, "partner")), [0, false], "den andra partnern");
  assert.deepEqual(await ser(await syn(klubben, "klubb")), [0, false], "klubben ser inte partnerns priser");
  assert.deepEqual(await ser(await syn(salj, "saljare")), [1, true], "säljaren ser allt för sina klubbar");
  await assert.rejects(utkast([{ clubProductId: p.id, size: "M", qty: 99 }], { id: o.id, insyn: await syn(b, "partner"), anvandare: b.id }), /finns inte/);
  await assert.rejects(bekrafta(o.id, "craft", b.id, { insyn: await syn(b, "partner") }), /finns inte/);
  // Ett företag som inte har klubben, eller hör till ett annat bolag, kan inte stå på ordern.
  const annat = (await sparaKund({ companyId: "craft", typ: "partner", namn: "Utan klubben", klubbar: ["bik"], av: "u1" }))!;
  await assert.rejects(utkast([{ clubProductId: p.id, size: "M", qty: 10 }], { kundId: annat.id }), /har inte klubben/);
});

test("Excel: rätt ordrar per roll, och inga priser för den som inte får se dem", async () => {
  const p = await plagg();
  const [admin, partner, annan, lasare, mm] = await Promise.all([person("admin", "admin@exempel.se"), person("partner", "p1@exempel.se", ["aik"]), person("partner", "p2@exempel.se", ["aik"]), person("lasare", "las@exempel.se"), person("admin", "mm@exempel.se", [], "merch-mechanics")]);
  const o = await utkast([{ clubProductId: p.id, size: "M", qty: 10 }], { kanal: "partner", anvandare: partner.id });
  const hamta = (u: { cookie: string } | null) => allaOrdrar(new Request("http://localhost/api/v1/b2b/ordrar/excel", { headers: u ? { cookie: u.cookie } : {} }));
  const en = (u: { cookie: string }) => enOrder(new Request("http://localhost/x", { headers: { cookie: u.cookie } }), { params: Promise.resolve({ id: o.id }) });
  const las = async (r: Response) => {
    const bok = new ExcelJS.Workbook();
    await bok.xlsx.load((await r.arrayBuffer()) as ArrayBuffer);
    const rad = (n: string, i: number) => (bok.getWorksheet(n)!.getRow(i).values as unknown[]).slice(1);
    return { ordrar: bok.getWorksheet("Ordrar")!.rowCount - 1, kolumner: [...rad("Ordrar", 1), ...rad("Rader", 1)], rad: rad("Rader", 2) };
  };
  assert.equal((await hamta(null)).status, 401);
  assert.equal((await hamta(lasare)).status, 401, "läsaren har inget med beställningarna att göra");
  const alla = await las(await hamta(admin));
  assert.equal(alla.ordrar, 1);
  assert.ok(alla.rad.includes("Svart") && alla.rad.includes("Retroskript") && alla.rad.includes(260), "färgen, trycket och priset");
  assert.equal((await las(await hamta(annan))).ordrar, 0);
  assert.equal((await las(await hamta(mm))).ordrar, 0);
  assert.equal((await en(partner)).status, 200);
  assert.equal((await en(annan)).status, 404);
  assert.equal((await en(mm)).status, 404);
  await sattRatt(partner.id, "craft", "priser", false, admin.id);
  const utan = await las(await hamta(partner));
  assert.equal(utan.ordrar, 1);
  assert.ok(!utan.kolumner.some((k) => /pris|summa|netto|moms|totalt/i.test(String(k))), utan.kolumner.join(", "));
});

test("beskedet om en väntande order går till dem som får godkänna i bolaget, och till adresserna i villkoren", async () => {
  await Promise.all([person("admin", "admin@exempel.se"), person("granskare", "granskare@exempel.se"), person("designer", "designer@exempel.se"), person("klubb", "klubb@exempel.se", ["aik"]), person("admin", "annat-bolag@exempel.se", [], "merch-mechanics")]);
  assert.deepEqual((await vantarMottagare("craft", "order@exempel.se, inte-en-adress")).sort(), ["admin@exempel.se", "granskare@exempel.se", "order@exempel.se"]);
});

test("villkoren gäller bolaget som ändrade dem", async () => {
  const standard = (await villkor("merch-mechanics")).villkor;
  await sparaVillkor("craft", { villkor: "Fraktfritt över 50 st.", beskedEpost: "order@exempel.se" });
  assert.equal((await villkor("craft")).villkor, "Fraktfritt över 50 st.");
  assert.equal((await villkor("merch-mechanics")).villkor, standard);
  assert.equal((await villkor("merch-mechanics")).beskedEpost, "");
});
