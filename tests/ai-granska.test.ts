import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { PATCH as andra } from "@/app/api/v1/craft/innehall/[id]/route";
import { POST as godkannEtt } from "@/app/api/v1/craft/innehall/[id]/godkann/route";
import { POST as godkannKlump } from "@/app/api/v1/craft/innehall/godkann/route";
import { POST as gorOm } from "@/app/api/v1/craft/innehall/gor-om/route";
import { taEmotAnmalan } from "@/lib/ai/anmalan";
import { ANMALAN_PER_TIMME, anmalningar, glomAiBolag, klarAnmalan } from "@/lib/ai/bolag";
import { aiRader } from "@/lib/export";
import { forslagslank } from "@/lib/forslag/forslag";
import { aiBilderna, type ContentDraft, createDrafts, fotoNyckel, getDraft, setDraftStatus } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { delningslank } from "@/lib/poc/delning";
import { gammalt } from "@/lib/poc/gammalt";
import { aiBildFormat, godkannMaterial, godkantMaterial } from "@/lib/poc/material";
import { stamplar } from "@/lib/poc/stampel";
import { aiBild, kaka, stadaFiler, tomMaterial, utkast } from "./aihjalp";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Godkännande i klump, texter för hand, material som blivit gammalt och anmälningarna om AI (krav 8.2–8.4). */

process.env.KLUBBFOTON = "0";
/** En klubb som finns i registret: materialet görs om ur registrets uppgifter. */
const KLUBB = "asa-if";

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await tomMaterial();
  await query("DELETE FROM ai_lage");
  glomAiBolag();
});
after(async () => {
  await stadaFiler();
  await stang();
});

const req = (cookie: string, body: unknown, method = "POST") => new Request("http://localhost/x", { method, headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const klump = async (cookie: string, body: unknown) => {
  const r = await godkannKlump(req(cookie, body));
  return { s: r.status, j: (await r.json()) as { godkanda?: number; hoppade?: number } };
};
const omigen = async (cookie: string, body: unknown) => {
  const r = await gorOm(req(cookie, body));
  return { s: r.status, j: (await r.json()) as { gjorda?: number; aiBilder?: number } };
};
const patch = async (cookie: string, id: string, body: unknown) => {
  const r = await andra(req(cookie, body, "PATCH"), { params: Promise.resolve({ id }) });
  return { s: r.status, j: (await r.json()) as { draft?: ContentDraft; error?: string } };
};
const stampel = async (d: ContentDraft, format: Parameters<typeof godkannMaterial>[1]) => (await stamplar([d])).get(d.id)!.format.get(format)!;
const godkanda = async (d: ContentDraft) => [...((await godkantMaterial([d.id])).get(d.id)?.keys() ?? [])].sort();
const BREV = { subject: "Ämne", body: "Text i brevet" };

test("ett format för alla klubbar på en gång: AI-texter och AI-bilder följer inte med osedda", async () => {
  const a = await utkast();
  const b = await utkast({ designId: a.designId, ai: true });
  const annan = await utkast();
  await aiBild(a);
  const granskare = await kaka("granskare");
  assert.deepEqual(await klump(granskare, { designId: a.designId, alla: "saljblad" }), { s: 200, j: { godkanda: 2, hoppade: 0 } });
  assert.deepEqual(await klump(granskare, { designId: a.designId, alla: "story" }), { s: 200, j: { godkanda: 1, hoppade: 1 } }, "storyn med en AI-bild som ingen sett hoppas över");
  await godkannMaterial(a.id, aiBildFormat("miljo", a.products[0].id), "u1");
  assert.deepEqual(await klump(granskare, { designId: a.designId, alla: "story" }), { s: 200, j: { godkanda: 2, hoppade: 0 } }, "när AI-bilden är godkänd följer storyn med");
  assert.deepEqual(await klump(granskare, { designId: a.designId, alla: "texter" }), { s: 200, j: { godkanda: 1, hoppade: 1 } }, "texterna som är omskrivna med AI måste läsas");
  assert.deepEqual([await godkanda(a), await godkanda(b), await godkanda(annan)], [[aiBildFormat("miljo", a.products[0].id), "saljblad", "story", "texter"], ["saljblad", "story"], []]);
  assert.equal((await klump(granskare, { designId: a.designId, alla: aiBildFormat("miljo", a.products[0].id) })).s, 400, "AI-bilder går inte att godkänna utan att de visats");
  assert.equal((await klump(granskare, { designId: a.designId, alla: "film" })).j.godkanda, 0, "en film som inte är gjord godkänns inte");
});

test("flera på en gång: bara det som ser ut som när det visades", async () => {
  const a = await utkast();
  const b = await utkast({ designId: a.designId });
  const annan = await utkast();
  await aiBild(a);
  await aiBild(b);
  const [fa, fb] = [aiBildFormat("miljo", a.products[0].id), aiBildFormat("miljo", b.products[0].id)];
  const [sa, sb] = [await stampel(a, fa), await stampel(b, fb)];
  await aiBild(b, "miljo", "#224466");
  const granskare = await kaka("granskare");
  const val = [
    { id: a.id, format: fa, sett: sa },
    { id: b.id, format: fb, sett: sb },
    { id: annan.id, format: "story", sett: await stampel(annan, "story") },
  ];
  assert.deepEqual(await klump(granskare, { designId: a.designId, val }), { s: 200, j: { godkanda: 1, hoppade: 2 } }, "den nya bilden och en annan designs utkast hoppas över");
  assert.deepEqual([await godkanda(a), await godkanda(b), await godkanda(annan)], [[fa], [], []]);
  const ett = await godkannEtt(req(granskare, { format: fb, godkand: true, sett: sb }), { params: Promise.resolve({ id: b.id }) });
  assert.equal(ett.status, 409);
});

test("klumpen: fel roll och fel bolag nekas", async () => {
  const d = await utkast();
  const body = { designId: d.designId, alla: "story" };
  for (const roll of ["designer", "saljare", "klubb"] as const) assert.equal((await klump(await kaka(roll), body)).s, 401, roll);
  assert.equal((await klump("", body)).s, 401);
  assert.equal((await klump(await kaka("granskare", "merch-mechanics"), body)).s, 404);
  assert.equal((await klump(await kaka("granskare"), { designId: d.designId })).s, 400);
  assert.deepEqual(await godkanda(d), []);
});

test("texterna för hand: godkännandet faller bara för det som ändrats, och plattformens texter går att få tillbaka", async () => {
  const d = await utkast({ klubb: KLUBB });
  await godkannMaterial(d.id, "texter", "u1");
  await godkannMaterial(d.id, "story", "u1");
  const designer = await kaka("designer");
  const texts = { instagram: "Skrivet för hand", facebook: "Också för hand", newsletter: BREV };
  const r = await patch(designer, d.id, { texts });
  assert.equal(r.s, 200);
  assert.deepEqual([r.j.draft!.texts.instagram, r.j.draft!.forHand?.texter], ["Skrivet för hand", true]);
  assert.deepEqual(await godkanda(d), ["story"]);
  // Samma texter en gång till är ingen ändring.
  await godkannMaterial(d.id, "texter", "u1");
  await patch(designer, d.id, { texts });
  assert.deepEqual(await godkanda(d), ["story", "texter"]);
  const ater = await patch(designer, d.id, { aterstall: "texter" });
  assert.equal(ater.s, 200);
  assert.notEqual(ater.j.draft!.texts.instagram, "Skrivet för hand");
  assert.ok(!ater.j.draft!.forHand?.texter);
});

test("texterna för hand: tomma texter, skickat mejl, fel roll och fel bolag nekas", async () => {
  const d = await utkast();
  const designer = await kaka("designer");
  assert.equal((await patch(designer, d.id, { texts: { instagram: " ", facebook: "x", newsletter: BREV } })).s, 400);
  assert.equal((await patch(designer, d.id, {})).s, 400);
  assert.equal((await patch(await kaka("klubb"), d.id, { mail: BREV })).s, 401);
  assert.equal((await patch(await kaka("designer", "merch-mechanics"), d.id, { mail: BREV })).s, 404);
  assert.equal((await patch(designer, d.id, { mail: BREV })).s, 200);
  await setDraftStatus(d.id, "skickat", "craft");
  assert.equal((await patch(designer, d.id, { mail: { subject: "Ny", body: "Ny" } })).s, 409);
  assert.equal((await getDraft(d.id, "craft"))!.mail.subject, "Ämne");
});

test("materialet görs om: det skrivna står kvar, mottagaren uppdateras", async () => {
  const d = await utkast({ klubb: KLUBB });
  await patch(await kaka("designer"), d.id, { texts: { instagram: "För hand", facebook: "För hand", newsletter: BREV }, mail: { subject: "Eget ämne", body: "Eget mejl" } });
  await createDrafts(d.designId, [KLUBB], { origin: "https://exempel.se" });
  const ny = (await getDraft(d.id, "craft"))!;
  assert.deepEqual([ny.texts.instagram, ny.mail.subject, ny.mail.body], ["För hand", "Eget ämne", "Eget mejl"]);
  assert.notDeepEqual(ny.mail.to, d.mail.to, "mottagaren är den som står i registret nu");
});

test("nytt pris gör materialet gammalt, och Gör om ger det nya priset men behåller det skrivna", async () => {
  const d0 = await utkast({ klubb: KLUBB, pris: 299 });
  await createDrafts(d0.designId, [KLUBB], { origin: "https://exempel.se" });
  const d = (await getDraft(d0.id, "craft"))!;
  assert.deepEqual((await gammalt([d])).get(d.id)!.skal, []);
  const designer = await kaka("designer");
  await patch(designer, d.id, { texts: { instagram: "Tröjan för 299 kr", facebook: "299 kr", newsletter: BREV } });
  await query("UPDATE club_products SET price_sek = 349 WHERE id = $1", [d.products[0].id]);
  const nu = (await getDraft(d.id, "craft"))!;
  const g = (await gammalt([nu])).get(d.id)!;
  assert.deepEqual([g.skal, g.texter, g.gar], [["Priset är ändrat"], true, true]);
  assert.deepEqual(await omigen(designer, { designId: d.designId }), { s: 200, j: { gjorda: 1, aiBilder: 0 } });
  const behallen = (await getDraft(d.id, "craft"))!;
  assert.deepEqual([behallen.products[0].priceSek, behallen.texts.instagram], [349, "Tröjan för 299 kr"]);
  assert.deepEqual((await gammalt([behallen])).get(d.id)!.skal, []);
  assert.deepEqual((await omigen(designer, { designId: d.designId })).j, { gjorda: 0, aiBilder: 0 }, "det som inte är gammalt rörs inte");
  // Med nya texter skrivs de om från början.
  await query("UPDATE club_products SET price_sek = 399 WHERE id = $1", [d.products[0].id]);
  assert.equal((await omigen(designer, { designId: d.designId, nyaTexter: true })).j.gjorda, 1);
  const omskriven = (await getDraft(d.id, "craft"))!;
  assert.notEqual(omskriven.texts.instagram, "Tröjan för 299 kr");
  assert.ok(!omskriven.forHand?.texter);
});

test("ny produktbild: AI-bilden visar den gamla och tas bort när materialet görs om", async () => {
  const d0 = await utkast({ klubb: KLUBB });
  await createDrafts(d0.designId, [KLUBB], { origin: "https://exempel.se" });
  const d = (await getDraft(d0.id, "craft"))!;
  await aiBild(d);
  await query("UPDATE poc_scene_photos SET nyckel = $2 WHERE club_product_id = $1", [d.products[0].id, fotoNyckel("miljo", { ...d.products[0], clubId: KLUBB })]);
  assert.deepEqual((await gammalt([d])).get(d.id)!.aiBilder, []);
  await query("UPDATE club_products SET mockup_url = mockup_url || '?ny=1' WHERE id = $1", [d.products[0].id]);
  const g = (await gammalt([d])).get(d.id)!;
  assert.deepEqual([g.skal, g.aiBilder], [["Produktbilden är ändrad"], [{ kind: "miljo", clubProductId: d.products[0].id }]]);
  assert.deepEqual((await omigen(await kaka("designer"), { designId: d.designId, ids: [d.id] })).j, { gjorda: 1, aiBilder: 1 });
  assert.equal(((await aiBilderna([(await getDraft(d.id, "craft"))!])).get(d.id) ?? []).length, 0);
});

test("borttagna produkter sägs, och går inte att göra om", async () => {
  const d = await utkast({ klubb: KLUBB });
  await query("DELETE FROM club_products WHERE design_id = $1", [d.designId]);
  const g = (await gammalt([d])).get(d.id)!;
  assert.deepEqual([g.skal, g.gar], [["Produkterna är borttagna"], false]);
  assert.equal((await omigen(await kaka("designer"), { designId: d.designId })).j.gjorda, 0);
});

test("Gör om: fel roll och fel bolag nekas", async () => {
  const d = await utkast({ klubb: KLUBB });
  await query("UPDATE club_products SET price_sek = 349 WHERE design_id = $1", [d.designId]);
  assert.equal((await omigen(await kaka("klubb"), { designId: d.designId })).s, 401);
  assert.equal((await omigen("", { designId: d.designId })).s, 401);
  assert.equal((await omigen(await kaka("designer", "merch-mechanics"), { designId: d.designId })).s, 404);
  assert.equal((await omigen(await kaka("designer"), { designId: "../x" })).s, 400);
  assert.equal((await getDraft(d.id, "craft"))!.products[0].priceSek, 0);
});

test("anmälan om AI: hamnar hos bolaget bakom länken, och bara där", async () => {
  const d = await utkast();
  const nyckel = delningslank(d.id).token;
  assert.deepEqual(await taEmotAnmalan({ sida: "material", nyckel, meddelande: "Bilden saknar märkning", epost: "anna@exempel.se" }, null), { ok: "Tack! Vi tittar på det." });
  await query("INSERT INTO proposals (id, company_id, club_id, club_name, skapad_av, saljare, rubrik, produkter) VALUES ('fs-prov', 'merch-mechanics', $1, 'Provklubben', 'u1', 'Prov', 'Förslag', '{}') ON CONFLICT (id) DO NOTHING", [KLUBB]);
  assert.ok("ok" in (await taEmotAnmalan({ sida: "forslag", nyckel: forslagslank("fs-prov").token, meddelande: "Fel i förslaget" }, null)));
  const [craft, mm] = [await anmalningar("craft"), await anmalningar("merch-mechanics")];
  assert.deepEqual([craft.map((a) => a.meddelande), mm.map((a) => a.meddelande)], [["Bilden saknar märkning"], ["Fel i förslaget"]]);
  assert.deepEqual([craft[0].clubName, craft[0].epost, craft[0].klar], [d.clubName, "anna@exempel.se", false]);
  assert.equal(await klarAnmalan("merch-mechanics", craft[0].id, true, "u1"), false, "ett annat bolag kan inte markera den");
  assert.equal(await klarAnmalan("craft", craft[0].id, true, "u1"), true);
  assert.equal((await anmalningar("craft"))[0].klar, true);
});

test("anmälan om AI: fel länk, okänd sida, portalen utan inloggning och för många nekas", async () => {
  const d = await utkast();
  const nyckel = delningslank(d.id).token;
  const a = { sida: "material", nyckel, meddelande: "Fel på bilden" };
  assert.ok("fel" in (await taEmotAnmalan({ ...a, nyckel: `${nyckel}x` }, null)));
  assert.ok("fel" in (await taEmotAnmalan({ ...a, sida: "annat" }, null)));
  assert.ok("fel" in (await taEmotAnmalan({ ...a, meddelande: " " }, null)));
  assert.ok("fel" in (await taEmotAnmalan({ ...a, epost: "inte en adress" }, null)));
  assert.deepEqual(await taEmotAnmalan({ sida: "portal", meddelande: "Fel" }, null), { fel: "Logga in igen." });
  assert.equal((await anmalningar("craft")).length, 0);
  for (let i = 0; i < ANMALAN_PER_TIMME; i++) assert.ok("ok" in (await taEmotAnmalan(a, null)));
  assert.ok("fel" in (await taEmotAnmalan(a, null)));
});

test("exportens läs-mig: en mall som AI läst eller föreslagit kallas inte gjord utan AI", () => {
  const ai = { model: "prov", at: "2026-12-22T10:00:00Z" };
  assert.match(aiRader([]).join(" "), /Designen, tryckfilerna och produktbilderna är gjorda utan AI/);
  for (const [task, ord] of [["draw", /föreslagen av AI \(prov\)/], ["read", /läst av AI \(prov\)/]] as const) {
    const t = aiRader([], { task, ...ai }).join(" ");
    assert.match(t, ord);
    assert.doesNotMatch(t, /Designen, tryckfilerna/);
  }
});
