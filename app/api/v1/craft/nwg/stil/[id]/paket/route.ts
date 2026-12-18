import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { stilPaket } from "@/lib/nwg/stil";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Allt som skulle skickas till New Wave för klubbprodukten, som en zip: JSON:en, tryckfilen, placeringsbilden och produktbilderna. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  try {
    const paket = await stilPaket(id, bolag);
    if (!paket) return Response.json({ error: "Produkten ligger inte på ett av New Waves blankplagg." }, { status: 404 });
    return new Response(new Uint8Array(paket.data), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${paket.namn}"`, "cache-control": "private, no-store" } });
  } catch (e) {
    console.error("craft/nwg/paket", id, e instanceof Error ? e.message : e);
    return Response.json({ error: e instanceof Error ? e.message : "Kunde inte bygga paketet." }, { status: 500 });
  }
}
