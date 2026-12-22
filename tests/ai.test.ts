import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { AI_FUNKTIONSLISTA } from "@/lib/ai/funktioner";
import { aiLage, aiPa, laddaAiLage, sattAiLage } from "@/lib/ai/lage";
import { arAiMarkt, markeraAi } from "@/lib/ai/markning";
import { hasOpenAIKey, openai } from "@/lib/openai";
import { query } from "@/lib/poc/db";
import { stang, testdatabas } from "./hjalp";

/** AI-omkopplaren och AI-märkningen (New Waves riktlinjer för AI). */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE ai_lage, ai_bolag");
  await laddaAiLage();
});
after(async () => {
  await query("TRUNCATE ai_lage, ai_bolag");
  await stang();
});

const vem = { userId: "test", companyId: "craft" };

test("omkopplaren: på från början, av stänger nyckeln och klienten, och händelsen loggas", async () => {
  const nyckel = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-test";
  try {
    assert.equal(aiPa(), true);
    assert.equal(hasOpenAIKey(), true);
    await sattAiLage(false, vem);
    assert.equal(aiPa(), false);
    assert.equal(hasOpenAIKey(), false);
    assert.throws(() => openai(), /avstängd/);
    // Den som ändrade har inget konto här: då visas inget namn, aldrig ett id.
    assert.deepEqual([(await aiLage()).pa, (await aiLage()).andradAv, Boolean((await aiLage()).andradAt)], [false, undefined, true]);
    const [h] = await query<{ action: string }>("SELECT action FROM audit_events WHERE target = 'ai' ORDER BY id DESC LIMIT 1");
    assert.equal(h.action, "ai_av");
    await sattAiLage(true, vem);
    assert.equal(hasOpenAIKey(), true);
    // Miljön går före databasen.
    process.env.AI = "av";
    assert.equal(hasOpenAIKey(), false);
    assert.equal((await aiLage()).iMiljon, true);
  } finally {
    delete process.env.AI;
    if (nyckel === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = nyckel;
  }
});

test("läget läses ur databasen (som när servern startar)", async () => {
  await query("INSERT INTO ai_lage (id, av) VALUES (1, true)");
  await laddaAiLage();
  assert.equal(aiPa(), false);
});

test("märkningen: AI-bilder och bilder med AI-foto bär IPTC:s källtyp i filen, i sitt format", async () => {
  const jpg = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#336699" } }).jpeg().toBuffer();
  const png = await sharp({ create: { width: 40, height: 30, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  assert.equal(await arAiMarkt(jpg), null);
  const a = await markeraAi(jpg);
  assert.equal(await arAiMarkt(a), "ai");
  assert.equal((await sharp(a).metadata()).format, "jpeg");
  const p = await markeraAi(png);
  assert.equal((await sharp(p).metadata()).format, "png");
  assert.equal((await sharp(p).metadata()).hasAlpha, true);
  assert.equal(await arAiMarkt(await markeraAi(jpg, "komposit")), "komposit");
});

test("omkopplare per funktion: standard på, AI_STANDARD=av stänger alla som inte valts, och valet sparas", async () => {
  const { sattAiFunktion, sattMarkning, aiLage: lage, markning } = await import("@/lib/ai/lage");
  assert.equal(aiPa("bilder"), true);
  await sattAiFunktion("bilder", false, vem);
  assert.equal(aiPa("bilder"), false);
  assert.equal(aiPa("texter"), true);
  assert.equal(aiPa(), true, "den gemensamma omkopplaren är fortfarande på");
  process.env.AI_STANDARD = "av";
  try {
    assert.equal(aiPa("texter"), false);
    await sattAiFunktion("texter", true, vem);
    assert.equal(aiPa("texter"), true);
    assert.deepEqual((await lage()).funktioner, { ...Object.fromEntries(AI_FUNKTIONSLISTA.map((f) => [f, false])), texter: true });
  } finally {
    delete process.env.AI_STANDARD;
  }
  const m = await sattMarkning({ text: "  Skapad med AI ", placering: "under" }, vem);
  assert.deepEqual(m, { text: "Skapad med AI", ikon: true, placering: "under" });
  assert.deepEqual(markning(), m);
});
