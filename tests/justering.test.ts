import assert from "node:assert/strict";
import { test } from "node:test";
import { nwgBaser, nwgNr, nwgTryck, nwgZoner } from "@/lib/nwg/bas";
import { mockupMed } from "@/lib/poc/justering";
import { JusteringSchema, justeringParam, lasJusteringParam, rensaJustering } from "@/lib/tryck/justering";

/** Justeringen av ett tryck (krav 3.3): storlek och plats inom New Waves yta, och adressen till mockupen. */

test("justeringen som data: rensas, går fram och tillbaka som parameter, och avvisas utanför gränserna", () => {
  assert.equal(rensaJustering({ skala: 1, x: 0 }), null);
  assert.deepEqual(rensaJustering({ skala: 0.756, x: -0.333, y: 0 }), { skala: 0.76, x: -0.33, y: 0 });
  assert.equal(justeringParam(null), "");
  assert.deepEqual(lasJusteringParam(justeringParam({ skala: 0.8, y: -1 })), { skala: 0.8, y: -1 });
  assert.equal(lasJusteringParam("2,0,0"), null);
  assert.equal(lasJusteringParam("0.5,5"), null);
  assert.equal(JusteringSchema.safeParse({ skala: 0.2 }).success, false);
  assert.equal(mockupMed("/api/v1/craft/mockup?t=kapsel&c=aik&s=800", { skala: 0.5 }), "/api/v1/craft/mockup?t=kapsel&c=aik&s=800&j=0.5%2C%2C");
  assert.equal(mockupMed("/api/v1/craft/mockup?t=kapsel&j=0.5%2C%2C&s=800", null), "/api/v1/craft/mockup?t=kapsel&s=800");
});

test("utan justering ligger trycket exakt som förut; med justering mindre och alltid inom ytan", (t) => {
  const plagg = nwgBaser();
  if (!plagg.length) return t.skip("New Waves sortiment finns inte här");
  let provade = 0;
  for (const { bas } of plagg) {
    const nr = nwgNr(bas.id);
    for (const z of nwgZoner(nr)) {
      for (const aspect of [0.6, 1, 2.5]) {
        const forut = nwgTryck(nr, z.id, aspect);
        if (!forut) continue;
        assert.deepEqual(nwgTryck(nr, z.id, aspect, null), forut);
        assert.deepEqual(nwgTryck(nr, z.id, aspect, {}), forut);
        const halv = nwgTryck(nr, z.id, aspect, { skala: 0.5 })!;
        assert.ok(Math.abs(halv.breddMm - forut.breddMm / 2) <= 0.2, `${nr} ${z.id}: ${halv.breddMm} mot ${forut.breddMm}`);
        for (const x of [-1, 1])
          for (const y of [-1, 1]) {
            const r = nwgTryck(nr, z.id, aspect, { skala: 0.4, x, y })!.ruta;
            const e = 1e-9;
            assert.ok(r.x >= z.x - e && r.y >= z.y - e && r.x + r.w <= z.x + z.w + e && r.y + r.h <= z.y + z.h + e, `${nr} ${z.id} (${x}, ${y}) utanför ytan`);
          }
        provade++;
      }
    }
  }
  assert.ok(provade > 10);
});
