import "./hjalp";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { skapaKanal } from "@/lib/koppling/kanaler";
import { clubProductDrafts, pocClub } from "@/lib/poc/build";
import { SCARF_SKU, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { createOrder, findOrderForCustomer, PocError } from "@/lib/poc/orders";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import type { NewOrder } from "@/lib/poc/types";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** En upprepad order: namn och nummer på halsduken räknas med, och en butik läser bara sina egna ordrar. */

// PDF:erna ritas av playwright-core, som laddas med Nodes egen require: genom jiti går dess inre moduler inte att länka.
createRequire(import.meta.url)("playwright-core");
process.env.INTERSPORT_API_KEY = "butikens-nyckel-i-testet";
const KLUBB = "aik-friidrott";
const KUND = { name: "Kim", email: "kim@exempel.se" };

before(testdatabas);
const tom = () => query("TRUNCATE designs, club_products, orders, order_lines, production_jobs, order_events, hub_outbox, kanaler CASCADE");
beforeEach(async () => {
  // Den förra orderns efterarbete kan hålla samma tabeller i en annan ordning: då avbryter databasen en av dem.
  await tom().catch((e: { code?: string }) => (e.code === "40P01" ? tom() : Promise.reject(e)));
  await tomKonton();
});
after(async () => {
  // Orderns efterarbete (hubben, filerna) går i bakgrunden och ska hinna klart innan databasen stängs.
  await new Promise((r) => setTimeout(r, 1500));
  await stang();
});

async function halsduk(companyId = "craft") {
  const d = await insertDesign({ name: "Klassisk", source: { type: "ordmall", template: "kapsel" }, companyId });
  const utkast = await clubProductDrafts(d, [KLUBB], [SCARF_SKU]);
  const [p] = utkast.length ? await upsertClubProducts(utkast.map((u) => ({ ...u, status: "publicerad" as const }))) : [];
  return p ?? null;
}

test("samma ordernummer med ett annat namn ger ett tydligt fel, aldrig tyst den gamla ordern", async (t) => {
  if (!sellable(SCARF_SKU) || !(await pocClub(KLUBB))) return t.skip("halsduken eller klubben finns inte här");
  const p = await halsduk();
  if (!p) return t.skip("halsduken gick inte att göra för klubben");
  const order = (namn: string, nummer?: string, ref = "INT-1"): NewOrder => ({ clubId: KLUBB, externalRef: ref, customer: KUND, lines: [{ clubProductId: p.id, qty: 1, personlig: { namn, ...(nummer ? { nummer } : {}) } }] });

  const forsta = await createOrder(order("Ella", "7"));
  assert.equal(forsta.existing, false);
  // Samma namn igen, skrivet på ett annat sätt: samma order.
  const igen = await createOrder(order(" ELLA ", "7"));
  assert.deepEqual([igen.existing, igen.order.id], [true, forsta.order.id]);
  for (const andrad of [order("Alma", "7"), order("Ella", "8"), order("Ella")])
    await assert.rejects(createOrder(andrad), (e: PocError) => {
      assert.equal(e.status, 409);
      assert.match(e.message, /annat namn/);
      assert.match(e.issues?.[0].message ?? "", /Ordern har ELLA 7/);
      return true;
    });
  // Något annat än namnet är ändrat: det vanliga felet.
  await assert.rejects(createOrder({ ...order("Ella", "7"), customer: { ...KUND, name: "Robin" } }), (e: PocError) => e.status === 409 && /annat innehåll/.test(e.message));
  assert.equal((await query("SELECT 1 FROM orders")).length, 1);

  // En order från innan namnen räknades: avtrycket saknar namnet, men orderraden har det.
  const gammalt = createHash("sha256")
    .update(JSON.stringify([KLUBB, KUND.name, KUND.email, null, null, "ombud", [[p.id, null, 1]]]))
    .digest("hex");
  await query("UPDATE orders SET request_hash = $2 WHERE id = $1", [forsta.order.id, gammalt]);
  assert.equal((await createOrder(order("Ella", "7"))).existing, true);
  await assert.rejects(createOrder(order("Alma", "7")), (e: PocError) => e.status === 409 && /annat namn/.test(e.message));
  // Och utan namn: avtrycket är exakt detsamma som den gamla orderns, men halsduken har ett namn.
  const utan: NewOrder = { clubId: KLUBB, externalRef: "INT-1", customer: KUND, lines: [{ clubProductId: p.id, qty: 1 }] };
  await assert.rejects(createOrder(utan), (e: PocError) => e.status === 409 && /annat namn/.test(e.message) && /Ordern har ELLA 7, nu skickades inget namn/.test(e.issues?.[0].message ?? ""));
});

test("en butiks nyckel läser bara butikens egna ordrar, och personalen bara sitt bolags", async (t) => {
  if (!sellable(SCARF_SKU) || !(await pocClub(KLUBB))) return t.skip("halsduken eller klubben finns inte här");
  const p = await halsduk();
  if (!p) return t.skip("halsduken gick inte att göra för klubben");
  const { GET, POST } = await import("@/app/api/v1/orders/route");
  const { kanal, nyckel } = await skapaKanal("craft", "flode", { namn: "Klubbshoppen", designer: [p.designId] }, "Elin");
  const utan = await skapaKanal("craft", "flode", { namn: "Tom kanal" }, "Elin");
  const lagg = (key: string, ref: string) =>
    POST(new Request("http://localhost/api/v1/orders", { method: "POST", headers: { "x-api-key": key, "content-type": "application/json" }, body: JSON.stringify({ clubId: KLUBB, externalRef: ref, customer: KUND, lines: [{ clubProductId: p.id, qty: 1 }] }) }));
  const las = async (h: Record<string, string>) => {
    const { NextRequest } = await import("next/server");
    const r = await GET(new NextRequest("http://localhost/api/v1/orders", { headers: h }));
    return { status: r.status, kanaler: r.status === 200 ? ((await r.json()) as { orders: { channel: string }[] }).orders.map((o) => o.channel) : [] };
  };
  // Samma ordernummer i två butiker är två ordrar.
  assert.equal((await lagg("butikens-nyckel-i-testet", "A-1")).status, 201);
  assert.equal((await lagg(nyckel!, "A-1")).status, 201);
  assert.equal((await lagg(nyckel!, "A-1")).status, 200);
  assert.equal((await lagg("fel", "A-2")).status, 401);
  // En kanal utan kampanjen kan inte sälja produkten.
  assert.equal((await lagg(utan.nyckel!, "A-3")).status, 400);

  assert.deepEqual(await las({ "x-api-key": "butikens-nyckel-i-testet" }), { status: 200, kanaler: ["intersport"] });
  assert.deepEqual(await las({ "x-api-key": nyckel! }), { status: 200, kanaler: [kanal.id] });
  assert.deepEqual(await las({ "x-api-key": utan.nyckel! }), { status: 200, kanaler: [] });
  assert.equal((await las({ "x-api-key": "fel" })).status, 401);
  assert.equal((await las({ cookie: await inloggadSom("designer") })).kanaler.length, 2);
  assert.equal((await las({ cookie: await inloggadSom("admin", "merch-mechanics") })).kanaler.length, 0);

  // Butiken rättar ett namn: den avbryter sin egen order och lägger en ny. En annan butiks order når den inte.
  const { POST: avbryt } = await import("@/app/api/v1/orders/[id]/cancel/route");
  const egen = (await query<{ id: string }>("SELECT id FROM orders WHERE channel = $1", [kanal.id]))[0].id;
  const stoppa = (key: string) => avbryt(new Request(`http://localhost/api/v1/orders/${egen}/cancel`, { method: "POST", headers: { "x-api-key": key, "content-type": "application/json" }, body: JSON.stringify({ reason: "Fel namn" }) }), { params: Promise.resolve({ id: egen }) });
  assert.deepEqual([(await stoppa("fel")).status, (await stoppa(utan.nyckel!)).status, (await stoppa("butikens-nyckel-i-testet")).status], [401, 404, 404]);
  const svar = await stoppa(nyckel!);
  assert.equal(svar.status, 200);
  const { order: avbruten } = (await svar.json()) as { order: { status: string; events: { text: string }[] } };
  assert.equal(avbruten.status, "avbruten");
  assert.ok(avbruten.events.some((e) => e.text === "Ordern avbruten av butiken: Fel namn"));
  assert.equal((await query("SELECT 1 FROM orders WHERE status = 'avbruten'")).length, 1);

  const [o] = await query<{ number: string }>("SELECT number FROM orders WHERE channel = $1", [kanal.id]);
  assert.equal(await findOrderForCustomer(o.number, KUND.email), null, "den andra butiken hittar inte ordern");
  assert.match((await findOrderForCustomer(o.number, KUND.email, kanal.id)) ?? "", /\/order\//);
});
