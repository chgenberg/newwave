import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { stilUnderlag } from "@/lib/nwg/stil";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** En av filerna som skulle skickas till New Wave, för att titta på den i webbläsaren: `tryck`, `placering` eller en produktbild (`front`, `back`, `left`, `right`). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; namn: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id, namn } = await ctx.params;
  try {
    const b = await stilUnderlag(id, bolag);
    const fil = b?.underlag.filer.find((f) => (namn === "tryck" || namn === "placering" ? f.typ === namn : f.namn.endsWith(`_${namn}.jpg`)));
    if (!fil) return Response.json({ error: "Filen finns inte." }, { status: 404 });
    return new Response(new Uint8Array(fil.data), { headers: { "content-type": fil.mime, "content-disposition": `inline; filename="${fil.namn}"`, "cache-control": "private, no-store" } });
  } catch (e) {
    console.error("craft/nwg/fil", id, namn, e instanceof Error ? e.message : e);
    return Response.json({ error: e instanceof Error ? e.message : "Kunde inte bygga filen." }, { status: 500 });
  }
}
