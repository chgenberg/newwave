import assert from "node:assert/strict";
import { test } from "node:test";
import { perKollektion, sok } from "@/components/newwave/mall/grupper";

/** Sökningen och grupperingen i de långa produktlistorna. */

const rader = [
  { designId: "b", designName: "Hjälmen", title: "Linghems Hoodie" },
  { designId: "a", designName: "Retro", title: "Linghems Tröja" },
  { designId: "b", designName: "Hjälmen", title: "Linghems Tröja" },
];

test("sökningen: alla ord, oavsett versaler, prickar och ordning", () => {
  const t = (q: string) => sok(rader, q, (r) => [r.title, r.designName, null]).length;
  assert.equal(t(""), 3);
  assert.equal(t("troja"), 2);
  assert.equal(t("HJALMEN tröja"), 1);
  assert.equal(t("jacka"), 0);
});

test("en grupp per kollektion, i den ordning de kommer; två med samma namn hålls isär", () => {
  assert.deepEqual(perKollektion(rader).map((g) => [g.namn, g.rader.length]), [["Hjälmen", 2], ["Retro", 1]]);
  assert.equal(perKollektion([...rader, { designId: "c", designName: "Retro", title: "x" }]).length, 3);
});
