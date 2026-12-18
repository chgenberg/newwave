import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { bolagetsHandelser, designHandelser, logga, somCsv } from "@/lib/handelser/logg";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { stang, testdatabas } from "./hjalp";

/** Händelseloggen per design och kollektion (leverantörssvaret 5.6): person, AI, produkterna och nedladdningen. */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE design_events, designs, club_products CASCADE");
});
after(stang);

test("designens händelser: personen, AI-uppgiften, produkternas händelser och bolagets gräns", async () => {
  const d = await insertDesign({ name: "Hjälmen", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const annan = await insertDesign({ name: "Annan", source: { type: "ordmall", template: "kapsel" }, companyId: "merch-mechanics" });
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ('cp-1', $1, 'aik', 'X', 'plagg', 'AIK T-shirt', 0, '{}', 'publicerad')", [d.id]);
  await logga({ handelse: "skapad", vem: { id: "u1", namn: "Anna" }, companyId: "craft", designId: d.id, detalj: { namn: "Hjälmen" } });
  await logga({ handelse: "ai_bild", clubProductId: "cp-1", ai: { funktion: "AI-bild i miljö", modell: "bild-1" } });
  await logga({ handelse: "skapad", companyId: "merch-mechanics", designId: annan.id });
  const rader = await designHandelser(d.id, "craft");
  assert.deepEqual(rader.map((r) => r.handelse), ["skapad", "ai_bild"]);
  assert.equal(rader[0].vem, "Anna");
  assert.equal(rader[1].designId, d.id, "designen och klubben hämtas ur produkten");
  assert.equal(rader[1].clubId, "aik");
  assert.equal(rader[1].vem, "Next Wave");
  assert.deepEqual(rader[1].ai, { funktion: "AI-bild i miljö", modell: "bild-1" });
  assert.equal((await designHandelser(d.id, "merch-mechanics")).filter((r) => r.handelse === "ai_bild").length, 0, "ett annat bolag ser inte produktens händelser");
  assert.equal((await bolagetsHandelser("merch-mechanics")).length, 1);
  const csv = somCsv(rader);
  assert.ok(csv.startsWith("\uFEFFtid;handelse;text;vem"));
  assert.match(csv, /ai_bild;AI-bild gjord;Next Wave;/);
});

test("ett fel i loggningen stoppar inte det som loggas", async () => {
  await logga({ handelse: "skapad", designId: "x".repeat(10), detalj: { cirkel: undefined } });
  await assert.doesNotReject(logga({ handelse: "skapad", clubProductId: "finns-inte" }));
});
