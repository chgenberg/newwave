import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { kvitteraLarm, larma, larmKlart, oppnaLarm } from "@/lib/koppling/larm";
import { clubProductDrafts, pocClub } from "@/lib/poc/build";
import { SCARF_SKU, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { byggFilernaIgen, createOrder, ensureJobFiles, trasigaFiler } from "@/lib/poc/orders";
import { getOrderView, insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Larmen i appen: en produktionsfil som inte gick att bygga syns och går att bygga om, och larmen följer bolaget. */

createRequire(import.meta.url)("playwright-core");
const KLUBB = "aik-friidrott";

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, orders, order_lines, production_jobs, order_events, hub_outbox, larm CASCADE");
  await tomKonton();
});
after(async () => {
  await new Promise((r) => setTimeout(r, 1500));
  await stang();
});

test("samma larm räknas upp, stängs när felet gått över och kvitteras bara av det egna bolaget", async () => {
  await larma("fil:1", "Filen gick inte att bygga", { companyId: "craft", lank: "/newwave/craft/ordrar/IS-1" });
  await larma("fil:1", "Filen gick inte att bygga", { companyId: "craft" });
  await larma("fil:2", "Merchs fil", { companyId: "merch-mechanics" });
  const { larm, antal } = await oppnaLarm("craft");
  assert.deepEqual([antal, larm[0].antal, larm[0].lank], [1, 2, "/newwave/craft/ordrar/IS-1"]);
  const { DELETE } = await import("@/app/api/v1/craft/larm/[id]/route");
  const kvittera = async (kaka: string) => (await DELETE(new Request(`http://localhost/api/v1/craft/larm/${larm[0].id}`, { method: "DELETE", headers: { cookie: kaka } }), { params: Promise.resolve({ id: larm[0].id }) })).status;
  assert.equal(await kvittera(""), 401);
  // Inloggad men utan rätten: 403, som i övriga API:er.
  assert.equal(await kvittera(await inloggadSom("klubb")), 403);
  assert.equal(await kvittera(await inloggadSom("lasare")), 403);
  assert.equal(await kvittera(await inloggadSom("admin", "merch-mechanics")), 404);
  assert.equal(await kvittera(await inloggadSom("designer")), 200);
  assert.equal((await oppnaLarm("craft")).antal, 0);
  await larmKlart("fil:2");
  assert.equal((await oppnaLarm("merch-mechanics")).antal, 0);
});

test("en produktionsfil som inte går att bygga ger ett larm, och filerna går att bygga igen", async (t) => {
  if (!sellable(SCARF_SKU) || !(await pocClub(KLUBB))) return t.skip("halsduken eller klubben finns inte här");
  const d = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const [p] = await upsertClubProducts((await clubProductDrafts(d, [KLUBB], [SCARF_SKU])).map((u) => ({ ...u, status: "publicerad" as const })));
  const { order } = await createOrder({ clubId: KLUBB, customer: { name: "Kim", email: "kim@exempel.se" }, lines: [{ clubProductId: p.id, qty: 1 }] });
  // Jobbet skapas när hubben (simulerad) har bekräftat ordern, och filerna byggs strax efter.
  const jobben = async () => (await getOrderView(order.id, "craft"))!.jobs;
  for (let i = 0; i < 300 && !(await jobben())[0]?.files.length; i++) await new Promise((r) => setTimeout(r, 200));
  const jobb = (await jobben())[0].id;
  // Produktens specifikation blir trasig efter ordern.
  const [{ spec }] = await query<{ spec: Record<string, unknown> }>("SELECT spec FROM club_products WHERE id = $1", [p.id]);
  await query("UPDATE club_products SET spec = $2 WHERE id = $1", [p.id, JSON.stringify({ ...spec, idea: null })]);
  await query("UPDATE production_jobs SET files = '[]' WHERE id = $1", [jobb]);
  await query("DELETE FROM larm");
  await ensureJobFiles(jobb);
  const { larm } = await oppnaLarm("craft");
  assert.equal(larm.length, 1);
  assert.match(larm[0].text, new RegExp(`^En produktionsfil i order ${order.number} gick inte att bygga`));
  assert.equal(larm[0].lank, `/newwave/craft/ordrar/${order.number}`);
  assert.equal((await trasigaFiler([jobb])).length, 1);
  assert.ok((await getOrderView(order.id, "craft"))!.events.some((e) => /gick inte att bygga/.test(e.text)), "det står i orderns tidslinje");

  const { POST } = await import("@/app/api/v1/orders/[id]/filer/route");
  const igen = async (kaka: string) => POST(new Request(`http://localhost/api/v1/orders/${order.id}/filer`, { method: "POST", headers: { cookie: kaka } }), { params: Promise.resolve({ id: order.id }) });
  assert.equal((await igen("")).status, 401);
  assert.equal((await igen(await inloggadSom("saljare"))).status, 403);
  assert.equal((await igen(await inloggadSom("admin", "merch-mechanics"))).status, 404);
  const kaka = await inloggadSom("admin");
  assert.equal(((await (await igen(kaka)).json()) as { trasiga: unknown[] }).trasiga.length, 1);
  // Kvitterat men inte lagat: larmet är borta ur listan, men filerna räknas fortfarande som trasiga och går att bygga om.
  assert.equal(await kvitteraLarm((await oppnaLarm("craft")).larm[0].id, "craft", "Elin"), true);
  assert.equal((await oppnaLarm("craft")).antal, 0);
  assert.equal((await trasigaFiler([jobb])).length, 1);
  await query("UPDATE club_products SET spec = $2 WHERE id = $1", [p.id, JSON.stringify(spec)]);
  assert.deepEqual(await byggFilernaIgen(order.id, "craft"), []);
  assert.equal((await oppnaLarm("craft")).antal, 0, "larmet stängs när filerna gick att bygga");
  assert.equal((await trasigaFiler([jobb])).length, 0);
  assert.ok((await getOrderView(order.id, "craft"))!.jobs[0].files.length > 0);
});

test("saknas stickordern i stickpaketet, för att webbläsaren inte startade, larmar det och filerna görs om", async (t) => {
  if (!sellable(SCARF_SKU) || !(await pocClub(KLUBB))) return t.skip("halsduken eller klubben finns inte här");
  const fore = process.env.CHROMIUM_PATH;
  const d = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const [p] = await upsertClubProducts((await clubProductDrafts(d, [KLUBB], [SCARF_SKU])).map((u) => ({ ...u, status: "publicerad" as const })));
  const namnen = async (id: string) => (await getOrderView(id, "craft"))!.jobs[0]?.files.map((f) => f.name) ?? [];
  process.env.CHROMIUM_PATH = "/finns/inte";
  let order: { id: string; number: string };
  try {
    ({ order } = await createOrder({ clubId: KLUBB, customer: { name: "Kim", email: "kim@exempel.se" }, lines: [{ clubProductId: p.id, qty: 1 }] }));
    for (let i = 0; i < 300 && !(await namnen(order.id)).length; i++) await new Promise((r) => setTimeout(r, 200));
  } finally {
    if (fore === undefined) delete process.env.CHROMIUM_PATH;
    else process.env.CHROMIUM_PATH = fore;
  }
  // Stickfilen och resten finns: stickeriet kan börja, men den som sköter ordern får veta vad som saknas.
  const utan = await namnen(order.id);
  assert.ok(utan.some((n) => n.endsWith("-240x1210.bmp")) && !utan.some((n) => n.endsWith("stickorder.pdf")), utan.join(", "));
  assert.match((await oppnaLarm("craft")).larm[0]?.text ?? "", /Stickordern \(PDF\) saknas/);
  assert.deepEqual(await byggFilernaIgen(order.id, "craft"), []);
  assert.ok((await namnen(order.id)).some((n) => n.endsWith("stickorder.pdf")));
  assert.equal((await oppnaLarm("craft")).antal, 0);
});
