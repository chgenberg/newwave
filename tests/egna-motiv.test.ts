import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { bedom, type Kallor, type Tryckval, underlaget } from "@/lib/egna/motiv";
import { REGELFORSLAG } from "@/lib/egna/typer";

// Motivet anpassat efter tekniken, med ett ritat klubbmärke: 100 × 100 enheter blir 50 × 50 mm.

/** Ett märke med en stor stjärna i mitten och `antal` fina blad (0,4 mm breda, 3 mm långa) runt den. */
const market = (antal: number) => {
  const blad = Array.from({ length: antal }, (_, i) => `<rect x="${6 + (i % 10) * 9}" y="${i < 10 ? 8 : i < 20 ? 18 : 80}" width="0.8" height="6" fill="#0B3A7A"/>`).join("");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 100 100"><rect width="100" height="100" fill="#F2C500"/><rect x="25" y="32" width="50" height="38" fill="#0B3A7A"/>${blad}</svg>`);
};
const kallor = (antal: number): Kallor => ({
  klubbfarger: ["#0B3A7A", "#F2C500"],
  design: async () => null,
  marke: () => sharp(market(antal)).png().toBuffer(),
  texter: async () => [],
});
const val = (teknik: Tryckval["teknik"]): Tryckval => ({
  teknik,
  motiv: "marke",
  yta: { id: "yta-a", namn: "Fronten", vy: "fram", x: 0.2, y: 0.2, w: 0.5, h: 0.5, breddMm: 50, hojdMm: 50, teknik, motiv: "marke", form: "fri" },
  botten: "#FFFFFF",
  regel: REGELFORSLAG[teknik],
});

test("ett klubbmärke som förlorar sina detaljer i broderi stoppas med antalet, i stället för att broderas som ett annat märke", async () => {
  const b = await bedom(val("broderi"), kallor(24));
  assert.equal(b.stopp, "24 detaljer i klubbmärket är smalare än 1 mm och skulle försvinna i broderi.");
  assert.equal(b.forenklad, undefined);
});

test("några få borttagna detaljer stoppar inte, men sägs till om så att någon tittar på bilden", async () => {
  const b = await bedom(val("broderi"), kallor(4));
  assert.equal(b.stopp, undefined);
  assert.equal(b.forenklad, true);
  assert.deepEqual(b.anpassat, ["Detaljer under 1 mm borttagna"]);
  // Produktionsfilen säger samma sak, och bladen är borta ur den.
  const u = await underlaget(val("broderi"), kallor(4));
  assert.deepEqual(u.anpassat, b.anpassat);
  const { data, info } = await sharp(u.png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const p = (Math.round(info.height * 0.11) * info.width + Math.round(info.width * 0.064)) * 3;
  assert.ok(data[p] > 200 && data[p + 2] < 80, "bladet har fått bottnens färg");
});

test("samma märke går bra i en teknik med finare linjer, utan anmärkning", async () => {
  for (const teknik of ["vavt", "dtf"] as const) {
    const b = await bedom(val(teknik), kallor(24));
    assert.equal(b.stopp, undefined, teknik);
    assert.equal(b.forenklad, undefined, teknik);
    assert.ok(!b.anpassat.some((a) => a.startsWith("Detaljer")), teknik);
  }
});

test("ett märke som inte går att läsa stoppar med felet, i stället för att tyst bli ett annat", async () => {
  await assert.rejects(bedom(val("broderi"), { ...kallor(0), marke: async () => Promise.reject(new Error("databasen svarar inte")) }), /databasen svarar inte/);
});
