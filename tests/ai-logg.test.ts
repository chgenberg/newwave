import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { laddaAiLage, sattAiFunktion } from "@/lib/ai/lage";
import { medAi, underlagsnyckel } from "@/lib/ai/logg";
import { aiSparat } from "@/lib/ai/sammanhang";
import { logga } from "@/lib/handelser/logg";
import { designAi } from "@/lib/historik/designAi";
import { revisionsnamn, revisionsunderlag } from "@/lib/historik/export";
import { lasPeriod } from "@/lib/historik/period";
import { aiAnvandning, historik, lasMarkor } from "@/lib/historik/rader";
import { granskningarFinns } from "@/lib/nwg/granska";
import { type AiKlient, openai, sattAiKlient } from "@/lib/openai";
import { garmentPhoto, rewriteDraft, scenePhoto } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { fotonKravs } from "@/lib/poc/fotoko";
import { insertDesign } from "@/lib/poc/store";
import { aiBild, kaka, stadaFiler, tomMaterial, utkast } from "./aihjalp";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Loggen över AI-användningen, översikten per design, historik-API:et och revisionsunderlaget. */

const miljo = { nyckel: process.env.OPENAI_API_KEY, foton: process.env.KLUBBFOTON };
let bild = "";
let felar = false;
let anrop = 0;
const svara = async (s: unknown) => {
  anrop++;
  if (felar) throw Object.assign(new Error("Hemlig prompt: skriv om Provklubben"), { status: 500, code: "server_error" });
  return s;
};
const texter = JSON.stringify({ instagram: "Ny text", facebook: "Ny text https://exempel.se/klubb/prov", newsletterSubject: "Nytt", newsletterBody: "Hej https://exempel.se/klubb/prov" });
const latsas = {
  responses: { create: () => svara({ output_text: texter, usage: { input_tokens: 10, output_tokens: 10 } }) },
  images: { generate: () => svara({ data: [{ b64_json: bild }] }), edit: () => svara({ data: [{ b64_json: bild }], usage: { input_tokens: 10, output_tokens: 10 } }) },
  moderations: { create: () => svara({ results: [] }) },
} as unknown as AiKlient;

before(async () => {
  await testdatabas();
  process.env.OPENAI_API_KEY = "sk-test";
  bild = (await sharp({ create: { width: 64, height: 96, channels: 3, background: "#446688" } }).jpeg().toBuffer()).toString("base64");
  sattAiKlient(latsas);
});
beforeEach(async () => {
  await tomKonton();
  await tomMaterial();
  await granskningarFinns();
  await query("TRUNCATE ai_lage, ai_bolag, ai_anvandning, poc_model_calls, historik_nycklar, nwg_granskningar");
  await laddaAiLage();
  felar = false;
  anrop = 0;
});
after(async () => {
  sattAiKlient(null);
  if (miljo.nyckel === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = miljo.nyckel;
  if (miljo.foton === undefined) delete process.env.KLUBBFOTON;
  else process.env.KLUBBFOTON = miljo.foton;
  await query("TRUNCATE ai_lage, ai_bolag, ai_anvandning, poc_model_calls, historik_nycklar, nwg_granskningar");
  await stadaFiler();
  await stang();
});

const anna = { id: "usr-anna", namn: "Anna Exempel" };
const KLUBB = "aik-friidrott";
/** Wordmarken i grunddatan (data/) som AI läst har egna härledda rader. */
const utanGrunddata = (r: { wordmark: string | null }) => r.wordmark === null;
const loggen = () => query<{ funktion: string; modell: string; utfall: string; antal: number; vem: string; company_id: string; design_id: string | null; club_id: string | null; club_product_id: string | null; ref: string | null; godkand_namn: string | null; detalj: Record<string, unknown> }>("SELECT * FROM ai_anvandning ORDER BY id");

test("varje anrop loggas: funktion, modell, vem, bolag och utfall – aldrig prompten eller felets text", async () => {
  await medAi({ companyId: "merch-mechanics", vem: anna, clubId: KLUBB }, () => openai("texter").responses.create({ model: "prov-1", input: "Hemlig prompt" }));
  felar = true;
  await assert.rejects(() => medAi({ companyId: "craft", vem: anna }, () => openai("lasning").responses.create({ model: "prov-2", input: "Hemlig prompt" })));
  const r = await loggen();
  assert.deepEqual(
    r.map((x) => [x.funktion, x.modell, x.utfall, x.vem, x.company_id, x.club_id]),
    [
      ["texter", "prov-1", "klart", "Anna Exempel", "merch-mechanics", KLUBB],
      ["lasning", "prov-2", "fel", "Anna Exempel", "craft", null],
    ],
  );
  assert.ok(!JSON.stringify(r).includes("Hemlig"), "varken prompten eller felets text sparas");
});

test("sparade resultat som används igen räknas ihop till en rad, och bara i ett sammanhang", async () => {
  aiSparat("granskning", "prov");
  await medAi({ companyId: "craft", vem: anna }, async () => {
    for (let i = 0; i < 7; i++) aiSparat("granskning", "prov");
  });
  await medAi({ companyId: "craft", vem: anna }, async () => aiSparat("granskning", "prov"), { sparat: false });
  const r = await loggen();
  assert.deepEqual(r.map((x) => [x.funktion, x.utfall, x.antal]), [["granskning", "sparat", 7]]);
});

test("AI-bilden: loggas på designen, klubben och produkten, och godkännandet skrivs in när en person godkänner", async () => {
  const d = await utkast({ klubb: KLUBB });
  const p = d.products[0].id;
  const mockup = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#DDDDDD" } }).png().toBuffer();
  await scenePhoto(p, { mockup, vem: anna });
  await garmentPhoto(p, { mockup });
  const r = await loggen();
  assert.deepEqual(r.map((x) => [x.funktion, x.utfall, x.vem, x.design_id, x.club_id, x.club_product_id]), [
    ["bilder", "klart", "Anna Exempel", d.designId, KLUBB, p],
    ["bilder", "klart", "Next Wave", d.designId, KLUBB, p],
  ]);
  const { stamplar } = await import("@/lib/poc/stampel");
  const { POST } = await import("@/app/api/v1/craft/innehall/godkann/route");
  const sett = (await stamplar([d])).get(d.id)!.format.get(`aibild:miljo:${p}`)!;
  const granskare = await kaka("granskare");
  const svar = await POST(new Request("http://localhost/api", { method: "POST", headers: { cookie: granskare }, body: JSON.stringify({ designId: d.designId, val: [{ id: d.id, format: `aibild:miljo:${p}`, sett }] }) }));
  assert.deepEqual([svar.status, (await svar.json()).godkanda], [200, 1]);
  assert.equal((await loggen())[0].godkand_namn, "Prov granskare");
  // Översikten säger ja, till vad, och hur många som godkänts.
  const ai = await designAi(d.designId, "craft");
  assert.equal(ai?.anvand, true);
  assert.deepEqual(ai?.till.map((t) => [t.text, t.antal]), [["AI-bilder", 2]]);
  assert.equal(await designAi(d.designId, "merch-mechanics"), null, "ett annat bolag får inget");
});

test("texterna: omskrivningen står i båda loggarna med personen, och kostnaden lämnar aldrig servern", async () => {
  const d = await utkast({ klubb: KLUBB });
  const { POST } = await import("@/app/api/v1/craft/innehall/[id]/ai/route");
  const designer = await kaka("designer");
  const svar = await POST(new Request("http://localhost/api", { method: "POST", headers: { cookie: designer } }), { params: Promise.resolve({ id: d.id }) });
  const kropp = await svar.json();
  assert.equal(svar.status, 200);
  assert.equal(kropp.draft.ai.costSek, 0);
  const [r] = await loggen();
  assert.deepEqual([r.funktion, r.vem, r.ref, r.design_id], ["texter", "Prov designer", d.id, d.designId]);
  const h = await historik("craft", {});
  assert.deepEqual(h.rader.filter((x) => x.typ === "design").map((x) => [x.handelse, x.vem]), [["ai_text", "Prov designer"]]);
  const [gammal] = await query<{ i_ai_loggen: boolean }>("SELECT i_ai_loggen FROM poc_model_calls WHERE what = 'text'");
  assert.equal(gammal.i_ai_loggen, true, "räknas inte två gånger");
  assert.equal((await aiAnvandning("craft")).rader.filter(utanGrunddata).length, 1);
});

test("är AI-bilderna av hos bolaget görs inga, och mejlen väntar inte på dem – ett annat bolag påverkas inte", async () => {
  delete process.env.KLUBBFOTON;
  await sattAiFunktion("bilder", false, { userId: "test", companyId: "merch-mechanics" });
  const mm = await utkast({ klubb: KLUBB, bolag: "merch-mechanics" });
  const mockup = Buffer.from(bild, "base64");
  await assert.rejects(() => scenePhoto(mm.products[0].id, { mockup }), /inte påslagna/);
  assert.equal(anrop, 0);
  assert.deepEqual([fotonKravs("merch-mechanics"), fotonKravs("craft")], [false, true]);
});

test("det AI gjorde före loggen visas som härlett, utan att något skrivs om", async () => {
  const d = await utkast({ klubb: KLUBB, ai: true });
  const p = d.products[0].id;
  await aiBild(d);
  await query("INSERT INTO poc_model_calls (what, model, ref, ok, at) VALUES ('miljobild', 'gammal-bild', $1, true, '2026-11-20T10:00:00Z'), ('text', 'gammal-text', $2, true, '2026-11-20T11:00:00Z')", [p, d.id]);
  await query(`INSERT INTO design_events (at, design_id, club_id, club_product_id, company_id, handelse, vem_id, vem, ai) VALUES ('2026-11-20T10:00:01Z', $1, $2, $3, 'craft', 'ai_bild', 'usr-anna', 'Anna Exempel', '{"funktion": "AI-bild i miljö", "modell": "gammal-bild"}')`, [d.designId, KLUBB, p]);
  await query("INSERT INTO design_events (at, company_id, handelse, vem, ai, detalj) VALUES ('2026-11-19T10:00:00Z', 'craft', 'ai_lasning', 'Anna Exempel', '{\"funktion\": \"Designläsning\", \"modell\": \"gammal-text\"}', '{\"fil\": \"prov.svg\"}')");
  await query("INSERT INTO poc_material_godkant (draft_id, format, approved_by, approved_at) VALUES ($1, $2, 'usr-okand', '2026-11-21T10:00:00Z')", [d.id, `aibild:miljo:${p}`]);
  const { rader } = await aiAnvandning("craft");
  assert.deepEqual(
    rader.filter(utanGrunddata).map((r) => [r.funktion, r.vem, r.design, r.klubb, Boolean(r.godkandAt), r.harledd]),
    [
      ["lasning", "Anna Exempel", null, null, false, true],
      ["bilder", "Anna Exempel", d.designId, KLUBB, true, true],
      ["texter", "Okänd", d.designId, KLUBB, false, true],
    ],
  );
  assert.equal((await aiAnvandning("merch-mechanics")).rader.length, 0);
  assert.deepEqual((await designAi(d.designId, "craft"))?.till.map((t) => [t.text, t.harledd]).sort(), [["AI-bilder", true], ["Texterna omskrivna", true]]);
  assert.equal((await query("SELECT 1 FROM ai_anvandning")).length, 0, "inget skrivs");
});

test("wordmarket: förslaget och skissen av samma referensbild hör till designen som är gjord med det", async () => {
  const under = underlagsnyckel(Buffer.from("referens"));
  const { saveTemplate } = await import("@/lib/newwave/wordmark/store");
  const { TEMPLATES } = await import("@/lib/newwave/wordmark/templates");
  const at = new Date().toISOString();
  const t = await saveTemplate({ ...TEMPLATES[0], id: `prov-ai-${Date.now().toString(36)}`, name: "Prov AI", source: "agent", made: { ai: { task: "draw", model: "prov-text", at } } }, "agent");
  try {
    await medAi({ companyId: "craft", vem: anna, ref: at, detalj: { slag: "förslag", underlag: [under] } }, () => openai("wordmark").responses.create({ model: "prov-text", input: "x" }));
    await medAi({ companyId: "craft", vem: anna, detalj: { slag: "skiss", underlag: [under] } }, () => openai("wordmark").images.edit({ model: "prov-bild", image: [], prompt: "x" }));
    const d = await insertDesign({ name: "Med AI-wordmark", source: { type: "ordmall", template: t.id }, companyId: "craft" });
    const utan = await insertDesign({ name: "Utan AI", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
    assert.deepEqual((await designAi(d.id, "craft"))?.till.map((x) => x.text), ["Wordmark föreslaget", "Wordmark skissat"]);
    assert.deepEqual(await designAi(utan.id, "craft"), { anvand: false, till: [], rader: [] });
  } finally {
    const { raderaWordmarks } = await import("@/lib/newwave/wordmark/store");
    await raderaWordmarks("craft", [t.id]);
  }
});

/** Sparar wordmarks med uppgiften om hur AI hjälpte till, och tar bort dem efteråt. */
async function medWordmarks<T>(uppgifter: { task: "read" | "draw"; at: string }[], arbete: (ids: string[]) => Promise<T>): Promise<T> {
  const { raderaWordmarks, saveTemplate } = await import("@/lib/newwave/wordmark/store");
  const { TEMPLATES } = await import("@/lib/newwave/wordmark/templates");
  const ids: string[] = [];
  try {
    for (const [i, u] of uppgifter.entries()) ids.push((await saveTemplate({ ...TEMPLATES[0], id: `prov-${i}-${Date.now().toString(36)}`, name: `Prov ${i}`, source: "agent", made: { ai: { ...u, model: "prov-text" } } }, "agent")).id);
    return await arbete(ids);
  } finally {
    await raderaWordmarks("craft", ids);
  }
}
const medMallen = (mall: string) => insertDesign({ name: `Med ${mall}`, source: { type: "ordmall", template: mall }, companyId: "craft" });

test("ett förslag som gav flera wordmarks: varje design säger att AI använts, och raden räknas en gång", async () => {
  const at = new Date().toISOString();
  await medWordmarks([{ task: "draw", at }, { task: "draw", at }, { task: "draw", at }], async (ids) => {
    await medAi({ companyId: "craft", vem: anna, ref: at, detalj: { slag: "förslag" } }, () => openai("wordmark").responses.create({ model: "prov-text", input: "x" }));
    for (const id of ids) assert.deepEqual((await designAi((await medMallen(id)).id, "craft"))?.till.map((t) => [t.text, t.antal, t.harledd]), [["Wordmark föreslaget", 1, false]], id);
    const egna = (await aiAnvandning("craft")).rader.filter((r) => r.wordmark && ids.includes(r.wordmark));
    assert.equal(egna.length, 1);
  });
});

test("äldre wordmarks: förslaget och läsningen härleds, en rad per tillfälle, och står kvar när filen öppnas igen", async () => {
  const [forslag, last, iHandelsen] = ["2026-11-10T10:00:00.000Z", "2026-11-11T10:00:00.000Z", "2026-11-12T10:00:00.000Z"];
  await query("INSERT INTO design_events (at, company_id, handelse, vem, ai) VALUES ('2026-11-12T10:00:01Z', 'craft', 'ai_lasning', 'Anna Exempel', '{\"funktion\": \"Designläsning\", \"modell\": \"gammal-text\"}')");
  await medWordmarks([{ task: "draw", at: forslag }, { task: "draw", at: forslag }, { task: "read", at: last }, { task: "read", at: iHandelsen }], async (ids) => {
    const [a, b, c, d] = await Promise.all(ids.map((id) => medMallen(id)));
    const rader = async () => (await aiAnvandning("craft", { ordning: "aldst" })).rader.filter((r) => r.at.startsWith("2026-11-1")).map((r) => [r.at.slice(0, 10), r.funktion, r.vem, r.harledd]);
    const vantade = [["2026-11-10", "wordmark", "Okänd", true], ["2026-11-11", "lasning", "Okänd", true], ["2026-11-12", "lasning", "Anna Exempel", true]];
    assert.deepEqual(await rader(), vantade);
    const till = async (x: { id: string }) => (await designAi(x.id, "craft"))?.till.map((t) => [t.text, t.antal]);
    assert.deepEqual([await till(a), await till(b), await till(c), await till(d)], [[["Wordmark föreslaget", 1]], [["Wordmark föreslaget", 1]], [["Designfilen läst", 1]], [["Designfilen läst", 1]]]);
    // Filen öppnas ur minnet nu: en rad till, och den äldre finns kvar.
    await medAi({ companyId: "craft", vem: anna, ref: last }, async () => aiSparat("lasning", "prov-text"));
    assert.deepEqual(await rader(), vantade);
    assert.deepEqual(await till(c), [["Designfilen läst", 2]]);
  });
});

test("en rättad fil som öppnas ur minnet ger ingen påhittad rad", async () => {
  await medAi({ companyId: "craft", vem: anna }, () => openai("texter").responses.create({ model: "prov", input: "x" }));
  const rattad = new Date(Date.now() + 1000).toISOString();
  await medWordmarks([{ task: "read", at: rattad }], async ([id]) => {
    await medAi({ companyId: "craft", vem: anna, ref: rattad }, async () => aiSparat("lasning", "prov-text"));
    assert.deepEqual((await aiAnvandning("craft")).rader.filter((r) => r.wordmark === id).map((r) => [r.utfall, r.harledd]), [["sparat", false]]);
  });
});

test("en ny version med ett annat wordmark: AI-användningen räknas från båda", async () => {
  const at = "2026-11-13T10:00:00.000Z";
  await medWordmarks([{ task: "draw", at }], async ([id]) => {
    const forsta = await medMallen("kapsel");
    assert.equal((await designAi(forsta.id, "craft"))?.anvand, false);
    const { nyVersion } = await import("@/lib/poc/versioner");
    assert.ok(await nyVersion(forsta.id, "craft", { source: { type: "ordmall", template: id } }));
    assert.deepEqual((await designAi(forsta.id, "craft"))?.till.map((t) => t.text), ["Wordmark föreslaget"]);
  });
});

// ── Historiken ──────────────────────────────────────────────────────────────

test("perioden: datum är svensk tid, till och med hela dagen", () => {
  const p = lasPeriod(new URLSearchParams("fran=2027-07-01&till=2027-07-31"));
  assert.deepEqual("fel" in p ? p : [p.fran?.toISOString(), p.till?.toISOString()], ["2027-06-30T22:00:00.000Z", "2027-07-31T22:00:00.000Z"]);
  assert.ok("fel" in lasPeriod(new URLSearchParams("fran=igår")));
  assert.ok("fel" in lasPeriod(new URLSearchParams("fran=2027-02-30")));
  assert.ok("fel" in lasPeriod(new URLSearchParams("fran=2027-02-02&till=2027-02-01")));
  assert.equal(lasMarkor("skräp"), null);
});

const flera = async (n: number, bolag = "craft") => {
  // Många i samma mikrosekund: markören får varken hoppa över eller upprepa.
  await query("INSERT INTO design_events (at, company_id, handelse, vem) SELECT timestamptz '2027-01-10T08:00:00Z' + (i / 7) * interval '1 millisecond', $2, 'publicerad', 'Prov' FROM generate_series(1, $1::int) i", [n, bolag]);
};

test("historik-API:et: nyckeln visas en gång, sidorna täcker allt utan dubbletter, och bara det egna bolaget", async () => {
  const { skapaHistoriknyckel, aterkallaHistoriknyckel, historiknycklar } = await import("@/lib/historik/nycklar");
  const { GET } = await import("@/app/api/v1/historik/handelser/route");
  const { GET: GET_AI } = await import("@/app/api/v1/historik/ai/route");
  await flera(57);
  await flera(3, "merch-mechanics");
  await query("INSERT INTO design_events (at, company_id, handelse, vem) VALUES ('2026-01-01T08:00:00Z', 'craft', 'skapad', 'Prov')");
  const k = await skapaHistoriknyckel("craft", "Datalagret", "usr-anna");
  assert.ok("nyckel" in k && k.nyckel.startsWith("nwh_"));
  if (!("nyckel" in k)) return;
  const [rad] = await query("SELECT * FROM historik_nycklar");
  assert.ok(!JSON.stringify(rad).includes(k.nyckel), "bara hashen sparas");
  const hamta = (q: string, h: Record<string, string> = { authorization: `Bearer ${k.nyckel}` }) => GET(new Request(`http://localhost/api/v1/historik/handelser${q}`, { headers: h }));
  // Klockan i testet: raderna ligger i framtiden för servern om den går före 2027.
  await query("UPDATE design_events SET at = at - interval '1 year'");
  const alla: string[] = [];
  let efter = "";
  for (let i = 0; i < 20; i++) {
    const s = await (await hamta(`?fran=2026-01-10&max=10${efter && `&efter=${efter}`}`)).json();
    alla.push(...s.rader.map((r: { id: string }) => r.id));
    efter = s.nasta;
    if (!s.fler) break;
  }
  assert.equal(alla.length, 57);
  assert.equal(new Set(alla).size, 57);
  // Sista markören fortsätter att gälla: inget nytt, samma markör tillbaka.
  assert.deepEqual(await (await hamta(`?fran=2026-01-10&efter=${efter}`)).json(), { rader: [], fler: false, nasta: efter });
  assert.equal((await hamta("?efter=skrap")).status, 400);
  assert.equal((await hamta("?max=5000")).status, 400);
  assert.equal((await hamta("", { "x-api-key": k.nyckel })).status, 200);
  assert.equal((await hamta("", { authorization: "Bearer nwh_fel" })).status, 401);
  assert.equal((await hamta("", {})).status, 401);
  // En inloggad administratör utan nyckel når det inte: adressen är öppen förbi lösenordet och kräver alltid nyckeln.
  assert.equal((await hamta("", { cookie: await kaka("admin") })).status, 401);
  await medAi({ companyId: "craft", vem: anna }, () => openai("texter").responses.create({ model: "prov", input: "x" }));
  await medAi({ companyId: "merch-mechanics", vem: anna }, () => openai("texter").responses.create({ model: "prov", input: "x" }));
  await query("UPDATE ai_anvandning SET at = at - interval '1 minute'");
  const ai = await (await GET_AI(new Request("http://localhost/api/v1/historik/ai", { headers: { authorization: `Bearer ${k.nyckel}` } }))).json();
  assert.deepEqual(ai.rader.filter(utanGrunddata).map((r: { funktion: string; vem: { namn: string }; leverantor: string }) => [r.funktion, r.vem.namn, r.leverantor]), [["texter", "Anna Exempel", "OpenAI"]]);
  // Fel bolag kan inte återkalla nyckeln, rätt bolag kan, och då slutar den gälla direkt.
  assert.equal(await aterkallaHistoriknyckel("merch-mechanics", k.id, "usr-x"), false);
  assert.equal((await historiknycklar("craft")).length, 1);
  assert.equal(await aterkallaHistoriknyckel("craft", k.id, "usr-anna"), true);
  assert.equal((await hamta("")).status, 401);
  assert.deepEqual((await query<{ action: string }>("SELECT action FROM audit_events ORDER BY id")).map((a) => a.action), ["historik_nyckel", "historik_nyckel_bort"]);
});

test("vem som ändrade texten och markerade som skickat står i loggen, och ett annat bolag kan inte göra det", async () => {
  const { PATCH } = await import("@/app/api/v1/craft/innehall/[id]/route");
  const d = await utkast({ klubb: KLUBB });
  const andra = async (cookie: string, body: unknown) => (await PATCH(new Request(`http://localhost/api/v1/craft/innehall/${d.id}`, { method: "PATCH", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: d.id }) })).status;
  const designer = await kaka("designer");
  assert.equal(await andra(designer, { mail: { subject: "Ny rubrik", body: "Hej! Vi har gjort färdigt material." } }), 200);
  assert.equal(await andra(designer, { status: "skickat" }), 200);
  assert.equal(await andra(designer, { status: "utkast" }), 200);
  assert.equal(await andra(await kaka("lasare"), { status: "skickat" }), 403);
  assert.equal(await andra(await kaka("admin", "merch-mechanics"), { status: "skickat" }), 404);
  const { rader } = await historik("craft", { ordning: "aldst" });
  assert.deepEqual(rader.filter((r) => r.typ === "design").map((r) => [r.handelse, r.vem, r.design !== null, r.klubb !== null]), [["texter_andrade", "Prov designer", true, true], ["markt_skickat", "Prov designer", true, true], ["markt_utkast", "Prov designer", true, true]]);
  assert.ok(!JSON.stringify(rader).includes("Ny rubrik"), "texten själv står aldrig i loggen");
});

const las = async (svar: Response) => {
  const zip = await JSZip.loadAsync(Buffer.from(await svar.arrayBuffer()));
  return Object.fromEntries(await Promise.all(Object.keys(zip.files).map(async (n) => [n, await zip.file(n)!.async("string")] as const)));
};

test("revisionsunderlaget: allt i perioden utan tak, roller och omkopplare, och filen räknar raderna", async () => {
  await query("INSERT INTO design_events (at, company_id, handelse, vem, detalj) SELECT timestamptz '2026-10-01T08:00:00Z' + i * interval '1 second', 'craft', 'publicerad', 'Prov', '{\"namn\": \"=1+1\"}' FROM generate_series(1, 12345) i");
  await logga({ handelse: "publicerad", vem: { id: null, namn: "Annat bolag" }, companyId: "merch-mechanics" });
  const { GET } = await import("@/app/api/v1/craft/revision/route");
  const admin = await kaka("admin");
  await sattAiFunktion("bilder", false, { userId: "usr-anna", companyId: "craft" });
  await medAi({ companyId: "craft", vem: { id: null, namn: "=HYPERLINK(\"x\")" } }, () => openai("texter").responses.create({ model: "prov", input: "x" }));
  const svar = await GET(new Request("http://localhost/api/v1/craft/revision?fran=2026-09-01", { headers: { cookie: admin } }));
  assert.equal(svar.status, 200);
  assert.match(svar.headers.get("content-disposition") ?? "", /revision-craft-2026-09-01-/);
  const f = await las(svar);
  assert.deepEqual(Object.keys(f).sort(), ["ai-anvandning.csv", "ai-funktioner.csv", "anvandare.csv", "handelser.csv", "las-mig.txt", "omkopplare-historik.csv", "roller-historik.csv"]);
  const rader = f["handelser.csv"].trim().split("\r\n").length - 1;
  assert.ok(rader >= 12345 + 1, `alla rader är med (${rader})`);
  assert.ok(f["las-mig.txt"].includes(`handelser.csv: ${rader} rader`));
  assert.ok(!f["handelser.csv"].includes("Annat bolag"));
  assert.match(f["omkopplare-historik.csv"], /stängde av AI/);
  assert.match(f["ai-anvandning.csv"], /"'=HYPERLINK\(""x""\)"/, "en cell läses aldrig som en formel");
  assert.match(f["anvandare.csv"], /Administratör/);
  assert.match(f["ai-funktioner.csv"], /bilder;AI-bilder av plaggen;nej/);
  // Bara administratören; designern och den utan inloggning nekas.
  assert.equal((await GET(new Request("http://localhost/api/v1/craft/revision", { headers: { cookie: await kaka("designer") } }))).status, 403);
  assert.equal((await GET(new Request("http://localhost/api/v1/craft/revision"))).status, 401);
  // Ett annat bolags administratör får sitt eget.
  const mm = await las(await GET(new Request("http://localhost/api/v1/craft/revision", { headers: { cookie: await kaka("admin", "merch-mechanics") } })));
  assert.match(mm["handelser.csv"], /Annat bolag/);
  assert.ok(!mm["handelser.csv"].includes("2026-10-01"));
});

test("revisionsfilens namn har periodens första och sista dag, svensk tid", () => {
  const namn = (fran: string | null, till: string | null, nu: string) => {
    const p = lasPeriod(new URLSearchParams({ ...(fran ? { fran } : {}), ...(till ? { till } : {}) }));
    assert.ok(!("fel" in p));
    return revisionsnamn({ bolag: "craft", vem: "Prov", ...p }, new Date(nu));
  };
  assert.equal(namn("2026-09-01", "2026-09-30", "2026-12-22T10:00:00Z"), "revision-craft-2026-09-01-2026-09-30.zip");
  assert.equal(namn("2026-12-01", "2026-12-31", "2026-12-31T23:30:00Z"), "revision-craft-2026-12-01-2026-12-31.zip", "perioden är slut, svensk tid");
  assert.equal(namn("2026-12-01", "2026-12-31", "2026-12-22T10:00:00Z"), "revision-craft-2026-12-01-2026-12-22.zip", "en period som pågår slutar i dag");
  assert.equal(namn(null, null, "2026-12-21T23:30:00Z"), "revision-craft-start-2026-12-22.zip");
});

test("ett fel mitt i revisionsunderlaget avbryter nedladdningen, och en avbruten nedladdning fäller inget", async () => {
  await query("INSERT INTO design_events (at, company_id, handelse, vem) SELECT timestamptz '2026-10-01T08:00:00Z' + i * interval '1 second', 'craft', 'publicerad', 'Prov' FROM generate_series(1, 6000) i");
  // Tabellen försvinner när filen har börjat skrivas: nästa omgång går inte att läsa.
  const strom = await revisionsunderlag({ bolag: "craft", vem: "Prov" });
  await query("ALTER TABLE ai_anvandning RENAME TO ai_anvandning_borta");
  try {
    await assert.rejects(async () => {
      for await (const del of strom as unknown as AsyncIterable<Uint8Array>) assert.ok(del.length);
    }, /ai_anvandning/);
  } finally {
    await query("ALTER TABLE ai_anvandning_borta RENAME TO ai_anvandning");
  }
  const lasare = (await revisionsunderlag({ bolag: "craft", vem: "Prov" })).getReader();
  assert.ok((await lasare.read()).value?.length);
  await lasare.cancel();
  assert.equal((await query("SELECT 1 AS ok")).length, 1);
});
