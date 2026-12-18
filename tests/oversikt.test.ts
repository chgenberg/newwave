import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { nwgSchemaKlar } from "@/lib/nwg/stil";
import { kategori, kategoriSql } from "@/lib/oversikt/kategori";
import { shopOversikt } from "@/lib/oversikt/shoppar";
import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";
import { stang, testdatabas } from "./hjalp";

/** Översikten över klubbarnas shoppar (krav 9): läget per produkt, kategorierna, filtren och bolagen. */

before(async () => {
  await testdatabas();
  await nwgSchemaKlar();
});
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, nwg_styles CASCADE");
});
after(stang);

const plagg = (namn: string, baseId = "nwg-1234") => ({ v: 1, kind: "plagg", club: { id: "x", name: "Testklubben", colors: [], logo: "" }, product: { sku: "S", baseId, name: namn, garment: "#fff" } });

async function produkt(designId: string, clubId: string, sku: string, namn: string, status: "utkast" | "publicerad" | "borttagen", opts: { kind?: "plagg" | "halsduk"; baseId?: string; klubbnamn?: string } = {}) {
  const spec = opts.kind === "halsduk" ? { v: 1, kind: "halsduk", club: { id: clubId, name: opts.klubbnamn ?? clubId, colors: [], logo: "" } } : { ...plagg(namn, opts.baseId), club: { id: clubId, name: opts.klubbnamn ?? clubId, colors: [], logo: "" } };
  const [p] = await upsertClubProducts([{ designId, clubId, sku, kind: opts.kind ?? "plagg", title: namn, priceSek: 299, mockupUrl: "", spec, status }]);
  return p;
}

async function stil(clubProductId: string, clubId: string, designId: string, f: { status?: string; sent?: boolean; aktiv?: boolean; andrad?: boolean; nwFel?: string; problem?: string[] }) {
  await query(
    `INSERT INTO nwg_styles (club_product_id, referens, produktnummer, club_id, design_id, status, problem, fingeravtryck, sent_at, sent_finger, aktiv, nw_fel)
     VALUES ($1, 'ref', '1234', $2, $3, $4, $5, 'f1', $6, $7, $8, $9)`,
    [clubProductId, clubId, designId, f.status ?? "förberedd", JSON.stringify(f.problem ?? []), f.sent ? new Date() : null, f.sent ? (f.andrad ? "f0" : "f1") : null, f.sent ? (f.aktiv ?? true) : null, f.nwFel ?? null],
  );
}

test("kategorin ur namnet: samma svar i TypeScript och i SQL", async () => {
  const fall: [string, string, string][] = [
    ["halsduk", "Stickad klubbhalsduk", "halsdukar"],
    ["plagg", "Basic T-shirt", "textil"],
    ["plagg", "College Hoodie", "textil"],
    ["plagg", "Keps Classic", "kepsar"],
    ["plagg", "Beanie Rib", "mossor"],
    ["plagg", "Sportflaska 750 ml", "hardvaror"],
    ["plagg", "Tygkasse", "textil"],
    ["plagg", "Joggingbyxor", "textil"],
    ["plagg", "Okänd sak", "ovrigt"],
  ];
  for (const [kind, namn, svar] of fall) {
    assert.equal(kategori(kind, namn), svar, namn);
    const [r] = await query<{ k: string }>(`SELECT ${kategoriSql("$1::text", "$2::text")} AS k`, [kind, namn]);
    assert.equal(r.k, svar, `SQL: ${namn}`);
  }
});

test("läget per produkt: utkast, godkänd, publicerad, avpublicerad och kräver åtgärd", async () => {
  const d = await insertDesign({ name: "Design", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const utkast = await produkt(d.id, "aik", "A1", "T-shirt", "utkast");
  const godkand = await produkt(d.id, "aik", "A2", "Hoodie", "publicerad");
  const uppladdad = await produkt(d.id, "aik", "A3", "Keps", "publicerad");
  const avstangd = await produkt(d.id, "aik", "A4", "Beanie", "publicerad");
  const borttagen = await produkt(d.id, "aik", "A5", "T-shirt lång", "borttagen");
  const nekad = await produkt(d.id, "aik", "A6", "Tygkasse", "publicerad");
  const andrad = await produkt(d.id, "aik", "A7", "Polo", "publicerad");
  const halsduk = await produkt(d.id, "aik", "H1", "Stickad klubbhalsduk", "publicerad", { kind: "halsduk" });
  await stil(godkand.id, "aik", d.id, {});
  await stil(uppladdad.id, "aik", d.id, { sent: true });
  await stil(avstangd.id, "aik", d.id, { sent: true, aktiv: false });
  await stil(nekad.id, "aik", d.id, { status: "fel", nwFel: "Trycket är för stort" });
  await stil(andrad.id, "aik", d.id, { sent: true, andrad: true });

  const o = await shopOversikt({ bolag: "craft", limit: 100 });
  const lage = Object.fromEntries(o.rader.map((r) => [r.clubProductId, r.lage]));
  assert.equal(lage[utkast.id], "utkast");
  assert.equal(lage[godkand.id], "godkänd");
  assert.equal(lage[uppladdad.id], "publicerad");
  assert.equal(lage[avstangd.id], "avpublicerad");
  assert.equal(lage[borttagen.id], "avpublicerad");
  assert.equal(lage[nekad.id], "åtgärd");
  assert.equal(lage[andrad.id], "åtgärd");
  assert.equal(lage[halsduk.id], "publicerad");
  assert.deepEqual(o.perLage, { utkast: 1, godkänd: 1, publicerad: 2, avpublicerad: 2, åtgärd: 2 });
  // Det som kräver åtgärd står först, med skälet.
  assert.equal(o.rader[0].lage, "åtgärd");
  assert.ok(o.rader.find((r) => r.clubProductId === nekad.id)?.skal.includes("Trycket är för stort"));
  assert.ok(o.rader.find((r) => r.clubProductId === andrad.id)?.skal.includes("Ändrad sedan uppladdningen"));
  assert.equal(o.klubbarMedShop, 1);
  assert.ok(o.rader.find((r) => r.clubProductId === uppladdad.id)?.synkadAt);
});

test("filtren: klubb, kategori, läge och sökning; summorna följer de andra filtren", async () => {
  const d = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await produkt(d.id, "aik", "A1", "T-shirt", "publicerad", { baseId: "egen-1", klubbnamn: "AIK" });
  await produkt(d.id, "aik", "A2", "Keps", "utkast", { klubbnamn: "AIK" });
  await produkt(d.id, "hammarby", "B1", "T-shirt", "publicerad", { baseId: "egen-1", klubbnamn: "Hammarby IF" });
  await produkt(d.id, "hammarby", "B2", "Stickad klubbhalsduk", "publicerad", { kind: "halsduk", klubbnamn: "Hammarby IF" });

  assert.equal((await shopOversikt({ bolag: "craft", clubId: "aik" })).totalt, 2);
  const kepsar = await shopOversikt({ bolag: "craft", kategori: "kepsar" });
  assert.deepEqual(kepsar.rader.map((r) => r.sku), ["A2"]);
  // Lägessummorna räknas med kategorin, kategorisummorna utan den.
  assert.equal(kepsar.perLage.utkast, 1);
  assert.equal(kepsar.perLage.publicerad, 0);
  assert.equal(kepsar.perKategori.textil, 2);
  assert.equal(kepsar.perKategori.halsdukar, 1);
  assert.deepEqual((await shopOversikt({ bolag: "craft", lage: "utkast" })).rader.map((r) => r.sku), ["A2"]);
  assert.equal((await shopOversikt({ bolag: "craft", q: "hammarby" })).totalt, 2);
  assert.equal((await shopOversikt({ bolag: "craft", q: "retro" })).totalt, 4);
  assert.equal((await shopOversikt({ bolag: "craft" })).klubbarMedShop, 2);
  // Sidindelningen: totalen är hela urvalets.
  const sida = await shopOversikt({ bolag: "craft", limit: 1, offset: 1 });
  assert.equal(sida.rader.length, 1);
  assert.equal(sida.totalt, 4);
});

test("bolagen ser bara sina shoppar", async () => {
  const c = await insertDesign({ name: "Craft", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  const m = await insertDesign({ name: "MM", source: { type: "ordmall", template: "kapsel" }, companyId: "merch-mechanics" });
  await produkt(c.id, "aik", "C1", "T-shirt", "publicerad");
  await produkt(m.id, "aik", "M1", "T-shirt", "publicerad");
  assert.deepEqual((await shopOversikt({ bolag: "craft" })).rader.map((r) => r.sku), ["C1"]);
  assert.deepEqual((await shopOversikt({ bolag: "merch-mechanics" })).rader.map((r) => r.sku), ["M1"]);
  assert.equal((await shopOversikt({ bolag: null })).totalt, 2);
});
