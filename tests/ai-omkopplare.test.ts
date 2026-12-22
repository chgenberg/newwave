import "./hjalp";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { AI_FUNKTIONSLISTA, AI_REGISTER, type AiFunktion } from "@/lib/ai/funktioner";
import { aiLage, aiPa, laddaAiLage, sattAiFunktion, sattAiGodkand, sattAiLage } from "@/lib/ai/lage";
import { medAi } from "@/lib/ai/logg";
import { type AiKlient, AiAvstangd, hasOpenAIKey, openai, sattAiKlient } from "@/lib/openai";
import { query } from "@/lib/poc/db";
import { stang, testdatabas } from "./hjalp";

/** Varje anrop till en AI-modell hör till en funktion med en egen omkopplare, per bolag, och går genom samma vakt. */

const ROT = path.join(import.meta.dirname, "..");
const nyckel = process.env.OPENAI_API_KEY;

before(async () => {
  await testdatabas();
  process.env.OPENAI_API_KEY = "sk-test";
});
beforeEach(async () => {
  await query("TRUNCATE ai_lage, ai_bolag, ai_anvandning");
  await laddaAiLage();
});
after(async () => {
  sattAiKlient(null);
  if (nyckel === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = nyckel;
  await query("TRUNCATE ai_lage, ai_bolag, ai_anvandning");
  await stang();
});

// ── Koden ───────────────────────────────────────────────────────────────────

function* kodfiler(mapp: string): Generator<string> {
  for (const f of readdirSync(path.join(ROT, mapp), { withFileTypes: true })) {
    const rel = `${mapp}/${f.name}`;
    if (f.isDirectory()) {
      if (f.name !== "node_modules") yield* kodfiler(rel);
    } else if (/\.(ts|tsx|mjs)$/.test(f.name)) yield rel;
  }
}
const alla = ["app", "lib", "components", "scripts"].flatMap((m) => [...kodfiler(m)]);
/** Koden utan kommentarer; radnumren står kvar. */
const utanKommentarer = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, (k) => k.replace(/[^\n]/g, " ")).replace(/(^|\s)\/\/.*$/gm, "$1");
const kod = new Map(alla.map((f) => [f, utanKommentarer(readFileSync(path.join(ROT, f), "utf8"))]));

/** Halsduksagentens egna filer (rörs inte): deras anrop saknar namn och räknas som funktionen `halsduk`. */
const HALSDUK = /^(?:lib\/(?:scarf|halsduk)[^/]*\.ts|lib\/halsduk\/|app\/api\/v1\/(?:scarf|halsduk)\/|app\/halsduk\/|components\/Scarf|components\/halsduk\/|scripts\/(?:scarf|halsduk))/;
/** Får skapa en egen klient. Med skälet: ingen sida eller adress i tjänsten når dem. */
const EGEN_KLIENT: Record<string, string> = {
  "lib/openai.ts": "Vakten själv.",
  "scripts/demo-assets.mjs": "Körs för hand av leverantören en gång, för demosidans egna bilder. Inga uppgifter från plattformen.",
  "scripts/sportshop-assets.mjs": "Körs för hand av leverantören en gång, för demobutikens egna bilder. Inga uppgifter från plattformen.",
  "scripts/club-logos-vector.ts": "Körs för hand av leverantören för att rita om klubbmärken; den läser ingen databas och har därför ingen omkopplare eller logg.",
};

test("bara vakten i lib/openai.ts skapar en klient till modelleverantören", () => {
  const egna = [...kod].filter(([, s]) => /new OpenAI\s*\(|api\.openai\.com|@anthropic-ai|@google\/gen|generativelanguage\.googleapis|api\.mistral\.ai|api\.replicate\.com|fal\.run|api\.tripo3d/.test(s)).map(([f]) => f);
  assert.deepEqual(egna.filter((f) => !EGEN_KLIENT[f]), [], "använd openai(\"funktionen\") ur lib/openai.ts, så att omkopplaren och loggen gäller");
});

/** Argumenten i ett anrop, från parentesen till dess slut. */
function argument(s: string, i: number): string {
  let djup = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "(") djup++;
    else if (s[j] === ")" && --djup === 0) return s.slice(i + 1, j);
  }
  return s.slice(i + 1);
}

test("varje anrop till en modell säger vilken funktion det hör till, och funktionen finns i registret", () => {
  const VAG = /(?<![.\w])(openai|hasOpenAIKey|generateJson(?:<[^(]*>)?|generateTransparentPng|generatePhoto|editWithMask|editWithReference|visionJson(?:<[^(]*>)?)\(/g;
  const namnlosa: string[] = [];
  const okanda: string[] = [];
  const anvanda = new Set<string>();
  for (const [fil, s] of kod) {
    if (fil === "lib/openai.ts") continue;
    for (const m of s.matchAll(VAG)) {
      const start = m.index + m[0].length - 1;
      if (/function\s+$/.test(s.slice(Math.max(0, m.index - 12), m.index))) continue;
      const arg = argument(s, start);
      const strangar = [...arg.matchAll(/"([a-z]+)"/g)].map((x) => x[1]);
      const namn = strangar.find((x) => x in AI_REGISTER) ?? (/\bai\s*:\s*\w|\bai\b\s*,|\(ai\)|^ai$/.test(arg) ? "vidare" : undefined);
      if (namn && namn !== "vidare") anvanda.add(namn);
      if (namn || HALSDUK.test(fil)) continue;
      const rad = s.slice(0, m.index).split("\n").length;
      (strangar.length && /^\s*"/.test(arg) ? okanda : namnlosa).push(`${fil}:${rad} ${m[1]}`);
    }
  }
  assert.deepEqual(okanda, [], "funktionen saknas i lib/ai/funktioner.ts");
  assert.deepEqual(namnlosa, [], "anropet saknar funktionens namn");
  // Halsduksagentens anrop går utan namn; alla andra i registret ska användas någonstans.
  assert.deepEqual(AI_FUNKTIONSLISTA.filter((f) => f !== "halsduk" && !anvanda.has(f)), [], "funktionen i registret används inte");
});

// ── Omkopplarna ─────────────────────────────────────────────────────────────

const vem = { userId: "test", companyId: "craft" };
let anrop = 0;
/** En låtsad leverantör: räknar anropen, går aldrig ut på nätet. */
const latsas = {
  responses: { create: async () => (anrop++, { output_text: "{}" }) },
  images: { generate: async () => (anrop++, { data: [{ b64_json: "" }] }), edit: async () => (anrop++, { data: [{ b64_json: "" }] }) },
  moderations: { create: async () => (anrop++, { results: [] }) },
} as unknown as AiKlient;

test("är funktionen av går inget anrop ut, för varje funktion i registret", async () => {
  sattAiKlient(latsas);
  for (const f of AI_FUNKTIONSLISTA) {
    anrop = 0;
    await openai(f).responses.create({ model: "prov", input: "x" });
    assert.equal(anrop, 1, `${f} är på från början`);
    const klient = openai(f);
    await sattAiFunktion(f, false, vem);
    assert.equal(hasOpenAIKey(f), false, f);
    assert.throws(() => openai(f), AiAvstangd);
    // Klienten som redan hämtats släpper inte heller igenom något.
    await assert.rejects(async () => klient.responses.create({ model: "prov", input: "x" }), AiAvstangd);
    assert.equal(anrop, 1, `${f}: inget anrop när den är av`);
    for (const annan of AI_FUNKTIONSLISTA.filter((x) => x !== f)) if (AI_FUNKTIONSLISTA.indexOf(annan) > AI_FUNKTIONSLISTA.indexOf(f)) assert.equal(hasOpenAIKey(annan), true, `${annan} påverkas inte av ${f}`);
  }
});

test("omkopplarna gäller bolaget: det ena bolagets val ändrar inte det andras", async () => {
  const mm = { userId: "test", companyId: "merch-mechanics" };
  await sattAiFunktion("bilder", false, mm);
  assert.equal(hasOpenAIKey("bilder", "merch-mechanics"), false);
  assert.equal(hasOpenAIKey("bilder", "craft"), true);
  assert.equal(hasOpenAIKey("bilder"), true, "utan bolag gäller Crafts");
  // I arbetet för ett bolag gäller det bolagets läge, också långt inne i koden.
  await medAi({ companyId: "merch-mechanics" }, async () => {
    assert.equal(hasOpenAIKey("bilder"), false);
    assert.equal(hasOpenAIKey("texter"), true);
  });
  await sattAiLage(false, mm);
  assert.deepEqual([aiPa("texter", "merch-mechanics"), aiPa("texter", "craft")], [false, true]);
  assert.deepEqual([(await aiLage("merch-mechanics")).pa, (await aiLage("craft")).pa], [false, true]);
});

test("det gemensamma läget som redan står i databasen gäller tills bolaget väljer själv", async () => {
  await query(`INSERT INTO ai_lage (id, av, funktioner) VALUES (1, false, '{"texter": false}')`);
  await laddaAiLage();
  assert.deepEqual([aiPa("texter", "craft"), aiPa("texter", "merch-mechanics"), aiPa("bilder", "craft")], [false, false, true]);
  await sattAiFunktion("texter", true, vem);
  assert.deepEqual([aiPa("texter", "craft"), aiPa("texter", "merch-mechanics")], [true, false]);
  const [rad] = await query<{ funktioner: unknown }>("SELECT funktioner FROM ai_lage WHERE id = 1");
  assert.deepEqual(rad.funktioner, { texter: false }, "den gemensamma raden skrivs inte om");
  // Allt av gemensamt: ett bolag som inte valt är av.
  await query("UPDATE ai_lage SET av = true WHERE id = 1");
  await laddaAiLage();
  assert.equal(aiPa("bilder", "merch-mechanics"), false);
});

test("vem som godkänt funktionen skrivs in per bolag och loggas", async () => {
  const f: AiFunktion = "bilder";
  await sattAiGodkand(f, { av: " Elin Exempel ", risk: "begransad", villkor: " Bara publika uppgifter " }, vem);
  assert.equal((await aiLage("craft")).godkanda[f]?.av, "Elin Exempel");
  assert.deepEqual([(await aiLage("craft")).godkanda[f]?.risk, (await aiLage("craft")).godkanda[f]?.villkor], ["begransad", "Bara publika uppgifter"]);
  assert.equal((await aiLage("merch-mechanics")).godkanda[f], undefined);
  const [h] = await query<{ action: string; detail: { godkandAv: string } }>("SELECT action, detail FROM audit_events WHERE target = 'ai' ORDER BY id DESC LIMIT 1");
  assert.deepEqual([h.action, h.detail.godkandAv], ["ai_godkand", "Elin Exempel"]);
  // En okänd riskklass sparas inte.
  await sattAiGodkand(f, { av: "Elin Exempel", risk: "påhittad" }, vem);
  assert.equal((await aiLage("craft")).godkanda[f]?.risk, undefined);
  await sattAiGodkand(f, { av: "" }, vem);
  assert.equal((await aiLage("craft")).godkanda[f], undefined);
});

test("granskningen i ett bolag ersätts aldrig av måtten från ett bolag där bildgranskaren är av", async (t) => {
  const plaggen = (await import("@/lib/nwg/sortiment")).sortiment()?.plagg ?? [];
  if (!plaggen.length) return t.skip("New Waves sortiment är inte hämtat på den här datorn");
  const { nwgFarg, nwgZoner } = await import("@/lib/nwg/bas");
  const { granskningarFinns, granskningsnyckel } = await import("@/lib/nwg/granska");
  const { nwgValjZon } = await import("@/lib/nwg/val");
  const forut = process.env.NWG_GRANSKA;
  delete process.env.NWG_GRANSKA;
  await granskningarFinns();
  await query("TRUNCATE nwg_granskningar");
  try {
    await sattAiFunktion("granskning", false, { userId: "test", companyId: "merch-mechanics" });
    // Ett plagg med en yta som måtten släpper igenom.
    let provat = false;
    for (const plagg of plaggen) {
      const farg = plagg.farger[0] && nwgFarg(plagg.nr, plagg.farger[0].hex);
      if (!farg) continue;
      const utan = await medAi({ companyId: "merch-mechanics" }, () => nwgValjZon(plagg.nr, farg.hex));
      if (utan?.besked !== "mått") continue;
      // Bildgranskaren har stoppat samma yta: det gäller i Craft, där den är på.
      for (const zon of nwgZoner(plagg.nr)) await query("INSERT INTO nwg_granskningar (nyckel, nr, fargkod, zon, godkand, motivering, modell) VALUES ($1, $2, $3, $4, false, 'Snöret hänger över', 'prov') ON CONFLICT DO NOTHING", [granskningsnyckel(plagg.nr, farg.kod, zon), plagg.nr, farg.kod, zon.id]);
      assert.equal((await medAi({ companyId: "craft" }, () => nwgValjZon(plagg.nr, farg.hex)))?.besked, "stoppad");
      provat = true;
      break;
    }
    assert.ok(provat, "inget plagg att pröva med");
  } finally {
    if (forut !== undefined) process.env.NWG_GRANSKA = forut;
    await query("TRUNCATE nwg_granskningar");
  }
});
