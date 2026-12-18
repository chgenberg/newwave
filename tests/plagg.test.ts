import "./hjalp";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { nwgData, nwgZoner } from "@/lib/nwg/bas";
import { aterstallPlagg, PlaggDataSchema, sparaPlagg } from "@/lib/nwg/plaggAdmin";
import { query } from "@/lib/poc/db";
import { stang, testdatabas } from "./hjalp";

/** Produkterna (krav 5.3): ytorna, hindren och måtten som administreras går före filen, och kan återställas. */

before(testdatabas);
after(async () => {
  await query("DELETE FROM nwg_plagg_admin");
  await stang();
});

test("det administrerade går före filen och kan återställas", async (t) => {
  const nr = "120160";
  const fore = nwgData(nr);
  if (!fore) return t.skip("plagget finns inte här");
  const d = PlaggDataSchema.parse({ namn: "Prov", breddCm: 50, hojdCm: 70, zoner: [{ id: "mitt", x: 0.3, y: 0.2, w: 0.4, h: 0.3, breddCm: 20, hojdCm: 21 }], hinder: [{ vad: "Ficka", x: 0.4, y: 0.6, w: 0.2, h: 0.1 }] });
  await sparaPlagg(nr, d, "test");
  assert.equal(nwgData(nr)?.breddCm, 50);
  assert.deepEqual(nwgZoner(nr).map((z) => [z.id, z.breddCm, z.vy]), [["mitt", 20, "fram"]]);
  await aterstallPlagg(nr);
  assert.equal(nwgData(nr)?.breddCm, fore.breddCm);
  assert.equal(PlaggDataSchema.safeParse({ ...d, zoner: [...d.zoner, d.zoner[0]] }).success, false, "en yta får bara finnas en gång");
});
