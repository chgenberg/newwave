import { KANAL_AV, kanalPa } from "@/lib/bolag/publicering";
import { publiceringsSparr } from "@/lib/konto/atkomst";
import { vemFran } from "@/lib/handelser/vem";
import { logga } from "@/lib/handelser/logg";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { z } from "zod";
import { nwgLage } from "@/lib/nwg/config";
import { avbrytBegarda, BEGARAN, begar, korBegarda, stilar, stilLage } from "@/lib/nwg/stil";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const Id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const Body = z.object({
  /** Kollektionens designer. */
  designIds: z.array(Id).max(50).optional(),
  /** Enstaka klubbprodukter. */
  ids: z.array(Id).max(200).optional(),
  /** Det som begärs hos New Wave, eller "avbryt" för det som är begärt och inte utfört. Utan: bara läget, och kön får arbeta. */
  vad: z.enum([...BEGARAN, "avbryt"]).optional(),
});

const lage = () => {
  const l = nwgLage();
  return { kontrollerar: l.kontrollerar, skickar: l.skickar };
};

/**
 * Begär kontroll, uppladdning, avstängning eller påslagning hos New Wave för en kollektion eller enstaka produkter, och
 * låter kön arbeta en stund. Svaret är läget efteråt; sidan anropar igen tills inget är begärt längre. Stängs sidan tar
 * serverns kö resten. Kräver Crafts inloggning – och att NWG_SEND tillåter det som begärs.
 */
export async function POST(req: Request) {
  const sparr = await publiceringsSparr(req);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Ogiltig begäran." }, { status: 400 });
  const { designIds, ids, vad } = parsed.data;
  // Har bolaget stängt av New Wave går det bara att stänga av det som redan ligger där, och att avbryta.
  if (vad && vad !== "av" && vad !== "avbryt" && !(await kanalPa(bolag, "newwave"))) return Response.json({ error: KANAL_AV.newwave }, { status: 403 });
  try {
    const begart = vad === "avbryt" ? { begarda: await avbrytBegarda({ designIds, ids, bolag }) } : vad ? await begar({ designIds, ids, bolag, vem: (await vemFran(req)).namn }, vad) : null;
    // Händelseloggen: vem som begärde vad hos New Wave, per design eller produkt (leverantörssvaret 5.5.2, 5.6).
    if (vad && begart?.begarda) {
      const vem = await vemFran(req);
      for (const designId of designIds ?? []) await logga({ handelse: "nwg_begard", vem, companyId: bolag, designId, detalj: { vad, antal: begart.begarda } });
      for (const clubProductId of ids ?? []) await logga({ handelse: "nwg_begard", vem, clubProductId, detalj: { vad } });
    }
    if (vad !== "avbryt") await korBegarda({ maxMs: 20_000 });
    return Response.json({ ...(begart ?? {}), summor: await stilLage(bolag, designIds), lage: lage() });
  } catch (e) {
    console.error("craft/nwg/newwave", e instanceof Error ? e.message : e);
    return Response.json({ error: "Det gick inte att nå New Wave just nu." }, { status: 500 });
  }
}

/** Läget för kollektionens designer (`?design=a,b`), och produkterna som New Wave nekat eller som har fel. */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const designIds = (new URL(req.url).searchParams.get("design") ?? "").split(",").filter((x) => Id.safeParse(x).success).slice(0, 50);
  const rader = designIds.length ? await stilar({ designIds, limit: 500, bolag }) : [];
  return Response.json({
    summor: await stilLage(bolag, designIds.length ? designIds : undefined),
    lage: lage(),
    stilar: rader.map((s) => ({ clubProductId: s.clubProductId, clubId: s.clubId, produktnummer: s.produktnummer, lage: s.lage, ...(s.nwFel ? { nwFel: s.nwFel } : {}), ...(s.begard ? { begard: s.begard } : {}) })),
  });
}
