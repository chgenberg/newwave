import { logga } from "@/lib/konto/repo";
import { kravFran } from "@/lib/konto/atkomst";
import { revisionsnamn, revisionsunderlag } from "@/lib/historik/export";
import { lasPeriod } from "@/lib/historik/period";

export const maxDuration = 300;

/**
 * Revisionsunderlaget för hela bolaget (lib/historik/export.ts), för en period (`fran`, `till`; utan dem allt). För
 * administratören, och för Crafts gemensamma inloggning, som redan får se allt i Craft. Hämtningen loggas.
 */
export async function GET(req: Request) {
  const vem = await kravFran(req, ["anvandare"], "Bara en administratör hämtar revisionsunderlaget.");
  if (vem instanceof Response) return vem;
  const p = lasPeriod(new URL(req.url).searchParams);
  if ("fel" in p) return Response.json({ error: p.fel }, { status: 400 });
  const val = { bolag: vem.companyId, vem: vem.roll ? vem.namn : "Craft (gemensam inloggning)", ...p };
  try {
    const strom = await revisionsunderlag(val);
    await logga({ userId: vem.roll ? vem.userId : null, companyId: vem.companyId, action: "revision", detail: { fran: p.fran?.toISOString() ?? null, till: p.till?.toISOString() ?? null } });
    return new Response(strom, { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${revisionsnamn(val)}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("craft/revision", e instanceof Error ? e.message : e);
    return Response.json({ error: "Underlaget gick inte att göra just nu." }, { status: 500 });
  }
}
