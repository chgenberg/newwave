import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { type ContentDraft, draftImage, MEDIA_FORMAT, MEDIA_KINDS } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { aterkallaMaterial, delningslank, godkannMaterial, godkantMaterial, lasDelning } from "@/lib/poc/material";
import { stang, testdatabas } from "./hjalp";

/** Klubbmaterialets format (krav 8.2) och godkännandet och delningen (krav 8.4). */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE poc_material_godkant");
});
after(stang);

const utkast: ContentDraft = {
  id: "cd-prov",
  designId: "ds-prov",
  designName: "Retroskript",
  clubId: "prov-klubben-som-inte-finns",
  clubName: "Provklubben IF",
  season: null,
  shopUrl: "https://example.com/klubb/provklubben",
  products: [
    { id: "cp-1", sku: "S1", title: "T-shirt", name: "T-shirt", priceSek: 299, mockupUrl: "" },
    { id: "cp-2", sku: "S2", title: "Hoodie", name: "Hoodie", priceSek: 549, mockupUrl: "" },
  ],
  texts: { instagram: "", facebook: "", newsletter: { subject: "", body: "" } },
  mail: { to: [], subject: "", body: "" },
  status: "utkast",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

test("varje bildformat ritas i sina mått", async () => {
  const MATT: Record<string, [number, number]> = { story: [1080, 1920], inlagg: [1080, 1350], kvadrat: [1080, 1080], banner: [1920, 640], affisch: [2480, 3508], saljblad: [2480, 3508] };
  assert.deepEqual(MEDIA_KINDS.sort(), Object.keys(MATT).sort());
  for (const kind of MEDIA_KINDS) {
    const jpg = await draftImage(utkast, kind, { origin: "http://127.0.0.1:9", cookie: "" });
    const meta = await sharp(jpg).metadata();
    assert.equal(meta.format, "jpeg", kind);
    assert.deepEqual([meta.width, meta.height], MATT[kind], `${kind} (${MEDIA_FORMAT[kind].matt})`);
  }
});

test("godkännandet per format: godkänn, läs och återkalla", async () => {
  await godkannMaterial("cd-1", "story", "u1");
  await godkannMaterial("cd-1", "saljblad", "u1");
  await godkannMaterial("cd-2", "nyhetsbrev", "u2");
  await godkannMaterial("cd-1", "story", "u2");
  const g = await godkantMaterial(["cd-1", "cd-2", "cd-3"]);
  assert.deepEqual([...(g.get("cd-1")?.keys() ?? [])].sort(), ["saljblad", "story"]);
  assert.deepEqual([...(g.get("cd-2")?.keys() ?? [])], ["nyhetsbrev"]);
  assert.equal(g.has("cd-3"), false);
  await aterkallaMaterial("cd-1", "story");
  assert.deepEqual([...((await godkantMaterial(["cd-1"])).get("cd-1")?.keys() ?? [])], ["saljblad"]);
});

test("delningslänken: rätt utkast, gäller i 30 dagar, går inte att ändra", () => {
  const nu = Date.now();
  const { token, url } = delningslank("cd-42", nu);
  assert.ok(url.endsWith(`/material/${token}`));
  assert.equal(lasDelning(token, nu), "cd-42");
  assert.equal(lasDelning(token, nu + 29 * 86_400_000), "cd-42");
  assert.equal(lasDelning(token, nu + 31 * 86_400_000), null);
  const [kropp, sig] = token.split(".");
  const annan = Buffer.from(JSON.stringify({ d: { m: "cd-43" }, u: nu + 1e9 })).toString("base64url");
  assert.equal(lasDelning(`${annan}.${sig}`, nu), null);
  // Ett annat första tecken än det som står där: signaturen börjar ibland på x.
  assert.equal(lasDelning(`${kropp}.${sig[0] === "x" ? "y" : "x"}${sig.slice(1)}`, nu), null);
  assert.equal(lasDelning("skräp", nu), null);
});
