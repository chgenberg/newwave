import assert from "node:assert/strict";
import { test } from "node:test";
import { iNwgMiljo } from "@/lib/miljo";

/** New Waves miljö (A.1): bara plattformen nås; demo, koncept, chatt, kameran och halsduksagenten gör det inte. */

test("plattformen nås, demo- och konceptsidorna inte", () => {
  for (const p of ["/konto/logga-in", "/newwave/craft", "/newwave/craft/klubbkollektion", "/newwave/craft/bildmallar/bm-1", "/newwave/craft/oversikt/shoppar", "/newwave/craft/kanaler", "/newwave/craft/export", "/newwave/craft/designa/ordmarken", "/portal/ordrar", "/forslag/abc", "/material/abc", "/producent", "/api/v1/craft/products", "/api/v1/bildmallar"])
    assert.equal(iNwgMiljo(p), "ja", p);
  for (const p of ["/demo", "/newwave/demo", "/newwave/derby", "/halsduk/agent", "/autopilot", "/match", "/circle-k", "/newwave/craft/prov-3d", "/newwave/craft/grasrot", "/api/v1/demo/booth", "/api/v1/newwave/support", "/api/v1/scarf/agent/package", "/newwave/klubb/godkann"])
    assert.equal(iNwgMiljo(p), "nej", p);
  assert.equal(iNwgMiljo("/"), "start");
});

test("demobutikerna, konceptstudion, de äldre AI-tjänsterna och bevakningen är stängda", () => {
  for (const p of ["/intersport/aik", "/intersport/aik/kassa", "/intersport/aik/order/hitta", "/newwave/studio", "/newwave/craft/designa", "/newwave/craft/material", "/newwave/shop", "/newwave/shop/ordrar", "/newwave/s/butiken", "/newwave/sportshop", "/newwave/klubbar/aik/butik", "/api-docs", "/newwave/craft/prisbevakning", "/newwave/craft/omvarldsbevakning"])
    assert.equal(iNwgMiljo(p), "nej", p);
  for (const p of ["artwork", "photos", "logo-photos", "content", "news", "signals", "review", "newwave/brand", "newwave/brandbook", "newwave/ideas", "newwave/weekly", "newwave/craft/brief", "clubs", "clubs/circle-k", "craft/omvarld", "craft/prisbevakning/kor", "newwave/approvals/a1", "newwave/craft/rules", "newwave/craft/campaigns", "newwave/designs", "newwave/klubbprofil/aik", "newwave/hub/leveranser/o1", "newwave/teknik/pdf"])
    assert.equal(iNwgMiljo(`/api/v1/${p}`), "nej", p);
});

test("det som plattformen använder är öppet: märkena, mockuperna, orderstatusen och kanalerna", () => {
  for (const p of ["/api/v1/brand/aik/skold-farg.png", "/api/v1/newwave/mockup", "/api/v1/newwave/registry/aik/logo.png", "/api/v1/newwave/wordmark", "/api/v1/logo", "/api/v1/orders", "/api/v1/kanal/produkter", "/api/v1/craft/innehall", "/api/v1/hub/openapi", "/intersport/aik/order/o-1"])
    assert.equal(iNwgMiljo(p), "ja", p);
});

test("den låtsade butiken svarar själv 404 i New Waves miljö, och som förut utan den", async () => {
  const { GET, POST } = await import("@/app/api/mock-intersport/v1/club-shops/[shopId]/products/route");
  const ctx = { params: Promise.resolve({ shopId: "prov-som-inte-finns" }) };
  const u = "http://localhost/api/mock-intersport/v1/club-shops/prov-som-inte-finns/products";
  const forut = process.env.NWG_MILJO;
  try {
    delete process.env.NWG_MILJO;
    assert.deepEqual([(await GET(new Request(u), ctx)).status, (await POST(new Request(u, { method: "POST" }), ctx)).status], [200, 401]);
    process.env.NWG_MILJO = "1";
    assert.deepEqual([(await GET(new Request(u), ctx)).status, (await POST(new Request(u, { method: "POST" }), ctx)).status], [404, 404]);
  } finally {
    if (forut === undefined) delete process.env.NWG_MILJO;
    else process.env.NWG_MILJO = forut;
  }
});
