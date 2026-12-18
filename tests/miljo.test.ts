import assert from "node:assert/strict";
import { test } from "node:test";
import { iNwgMiljo } from "@/lib/miljo";

/** New Waves miljö (A.1): bara plattformen nås; demo, koncept, chatt, kameran och halsduksagenten gör det inte. */

test("plattformen nås, demo- och konceptsidorna inte", () => {
  for (const p of ["/konto/logga-in", "/newwave/craft", "/newwave/craft/klubbkollektion", "/newwave/craft/bildmallar/bm-1", "/newwave/craft/oversikt/shoppar", "/portal/ordrar", "/forslag/abc", "/material/abc", "/intersport/aik", "/producent", "/api/v1/craft/products", "/api/v1/bildmallar", "/newwave/studio"])
    assert.equal(iNwgMiljo(p), "ja", p);
  for (const p of ["/demo", "/newwave/demo", "/newwave/derby", "/halsduk/agent", "/autopilot", "/match", "/circle-k", "/newwave/craft/prov-3d", "/newwave/craft/grasrot", "/api/v1/demo/booth", "/api/v1/newwave/support", "/api/v1/scarf/agent/package", "/newwave/klubb/godkann"])
    assert.equal(iNwgMiljo(p), "nej", p);
  assert.equal(iNwgMiljo("/"), "start");
});
