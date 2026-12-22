import assert from "node:assert/strict";
import { test } from "node:test";
import { synligaBolag } from "@/lib/oversikt/atkomst";
import { svenskMidnatt } from "@/lib/oversikt/datum";
import { adress, filterFraga, filterText, filtretsPeriod, filterUr, klubblista, lasFilter } from "@/lib/oversikt/filter";
import { sammaPeriodIfjol } from "@/lib/oversikt/period";

/** Översiktens filter i adressen, och vilka bolag man får se (krav U2 13.2). */

test("filtret går till adressen och tillbaka", () => {
  const q = { fran: "2026-11-01", till: "2026-11-30", klubb: "aik,bik", kategori: "kepsar", artikel: "3410010", kalla: "bestallning", bolag: "merch-mechanics" };
  const f = lasFilter(q);
  assert.deepEqual(f, { period: "egen", fran: "2026-11-01", till: "2026-11-30", klubbar: ["aik", "bik"], kategori: "kepsar", artikel: "3410010", kalla: "bestallning", bolag: "merch-mechanics" });
  assert.deepEqual(filterUr(filterFraga(f)), f);
  assert.equal(adress("/o", filterFraga(lasFilter({}))), "/o", "förvalen står inte i adressen");
  assert.equal(String(filterFraga(lasFilter({ period: "90" }), { klubb: "aik" })), "period=90&klubb=aik");
});

test("en vald period ersätter egna datum, och tvärtom", () => {
  const egen = lasFilter({ fran: "2026-11-01", till: "2026-11-30", period: "7" });
  assert.equal(egen.period, "egen");
  assert.equal(String(filterFraga(egen, { period: "7" })), "period=7");
  assert.equal(String(filterFraga(egen, { period: "30" })), "");
});

test("det som inte går att läsa i adressen gäller inte", () => {
  assert.deepEqual(lasFilter({ period: "evigt", fran: "2026-02-31", till: "2026-03-01", klubb: "'; DROP TABLE x,AIK,aik", kategori: "allt", kalla: "x", bolag: "../a", artikel: ["a", "b"] }), { period: "30", klubbar: ["aik"] });
  assert.equal(klubblista(Array.from({ length: 80 }, (_, i) => `k${i}`).join(",")).length, 50);
});

test("egna datum gäller hela dagar i svensk tid, åt båda hållen", () => {
  const vantat = { fran: svenskMidnatt("2026-03-28"), till: svenskMidnatt("2026-03-31") };
  assert.deepEqual(filtretsPeriod(lasFilter({ fran: "2026-03-28", till: "2026-03-30" })), vantat);
  assert.deepEqual(filtretsPeriod(lasFilter({ fran: "2026-03-30", till: "2026-03-28" })), vantat);
  assert.deepEqual(sammaPeriodIfjol(vantat), { fran: svenskMidnatt("2025-03-28"), till: svenskMidnatt("2025-03-31") });
});

test("filtret i ord", () => {
  assert.equal(filterText(lasFilter({ fran: "2026-11-01", till: "2026-11-30", klubb: "aik", kalla: "inlast" }), { klubbar: new Map([["aik", "AIK"]]), bolag: "Craft" }).replace(/\s/g, " "), "Craft · 1 nov. – 30 nov. 2026 · AIK · Inläst");
});

test("bolagen: bara där personen är medlem, får se rapporter och inte är spärrad till sina klubbar", () => {
  const m = (companyId: string, role: "admin" | "lasare" | "saljare" | "klubb", behorigheter: string[]) => ({ companyId, companyName: companyId, role, behorigheter }) as Parameters<typeof synligaBolag>[0][number];
  assert.deepEqual(synligaBolag([m("craft", "admin", ["rapporter", "priser"]), m("a", "lasare", ["rapporter"]), m("b", "saljare", ["rapporter", "priser"]), m("c", "klubb", ["priser"]), m("d", "admin", ["design"])]), [
    { id: "craft", namn: "craft", belopp: true },
    { id: "a", namn: "a", belopp: false },
  ]);
});
