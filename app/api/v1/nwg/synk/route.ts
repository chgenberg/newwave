import { vemFran } from "@/lib/handelser/vem";
import { redigeringsSparr } from "@/lib/konto/atkomst";
import { bolagFran } from "@/lib/konto/bolag";
import { iSammanhang } from "@/lib/nwg/anropslogg";
import { NwgFel } from "@/lib/nwg/client";
import { nwgLage } from "@/lib/nwg/config";
import { sortiment, synkaSortiment } from "@/lib/nwg/sortiment";
import { roleFromRequest } from "@/lib/poc/auth";

/** En synk hämtar 13 sidor ur API:et och knappt 500 foton. */
export const maxDuration = 300;

/**
 * Hämtar sortimentet från New Wave på nytt: alla blankplagg, färger, storlekar och produktfoton
 * (lib/nwg/sortiment.ts). Går det inte ligger det gamla sortimentet kvar. Kräver rättigheten Redigera.
 */
export async function POST(req: Request) {
  const nej = await redigeringsSparr(req, "Logga in som Craft för att synka sortimentet.");
  if (nej) return nej;
  try {
    return Response.json(await iSammanhang({ vem: (await vemFran(req)).namn, companyId: (await bolagFran(req)) ?? undefined, anledning: "Hämta sortimentet" }, () => synkaSortiment()));
  } catch (e) {
    console.error("nwg/synk", e instanceof Error ? e.message : e);
    // Klientens egna fel är skrivna för att visas och bär aldrig hemligheten eller token.
    return Response.json({ error: e instanceof NwgFel ? e.message : "Kunde inte hämta sortimentet från New Wave." }, { status: 502 });
  }
}

/** Läget för kopplingen och den senaste synken: när, och hur många plagg och SKU:er. Null om sortimentet aldrig synkats. */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft för att se sortimentets läge." }, { status: 401 });
  const s = sortiment();
  return Response.json(
    { lage: nwgLage(), synkadAt: s?.synkadAt ?? null, plagg: s ? s.plagg.length : null, skuer: s ? s.plagg.reduce((n, p) => n + Object.keys(p.skuer).length, 0) : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
