import { redigeringsSparr } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { z } from "zod";
import { forberedPublicerade, stilar, stilLage } from "@/lib/nwg/stil";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const Body = z.object({
  designId: z.string().max(60).optional(),
  clubId: z.string().regex(/^[a-z0-9-]{1,80}$/).optional(),
  /** Högst så många stilar i det här anropet; resten tas i nästa. */
  max: z.number().int().min(1).max(60).optional(),
  /** "alla" bygger om även de som redan är förberedda. */
  bara: z.enum(["nya", "alla"]).optional(),
});

/**
 * Förbereder publicerade klubbprodukter på New Waves blankplagg: tryckfil, placeringsbild, produktbilder och JSON,
 * byggda och kontrollerade. Inget skickas till New Wave. Kräver Crafts inloggning.
 */
export async function POST(req: Request) {
  const sparr = await redigeringsSparr(req);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Ogiltig begäran." }, { status: 400 });
  try {
    return Response.json({ ...(await forberedPublicerade({ ...parsed.data, bolag })), lage: await stilLage(bolag) });
  } catch (e) {
    console.error("craft/nwg/forbered", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunde inte förbereda produkterna." }, { status: 500 });
  }
}

/** Läget, och med `?designId=` eller `?clubId=` stilarna som är förberedda (utan filerna). */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const q = new URL(req.url).searchParams;
  const [designId, clubId] = [q.get("designId") ?? undefined, q.get("clubId") ?? undefined];
  return Response.json({ lage: await stilLage(bolag), ...(designId || clubId ? { stilar: await stilar({ designId, clubId, limit: 200, bolag }) } : {}) });
}
