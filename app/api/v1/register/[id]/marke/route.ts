import { z } from "zod";
import { query } from "@/lib/poc/db";
import { registretsMarke } from "@/lib/register/granskning";
import { HamtaFel, hamtaMarkesfil } from "@/lib/register/hamta";
import { synkaRegister } from "@/lib/register/klubbar";
import { laggMarke, MAX_MARKE, RATT_KRAVS } from "@/lib/register/marke";
import { farAndra, klubbUr } from "@/lib/register/svar";

export const maxDuration = 120;

const Val = z.object({ kalla: z.enum(["registret", "adress"]), ratt: z.literal(true) });

/**
 * Lägger ett märke på klubben och gör det till vektor, utan AI. En fil: formulär med `fil` och `ratt=1`. Registrets eget
 * märke, eller märket på adressen som stod i den importerade filen: JSON `{ kalla: "registret" | "adress", ratt: true }`.
 * Rätten att använda märket måste bekräftas, annars sparas och hämtas ingenting. Klubben går till granskning.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await farAndra(req);
  if (vem instanceof Response) return vem;
  const id = await klubbUr(vem, (await ctx.params).id);
  if (id instanceof Response) return id;
  let fil: { bytes: Buffer; typ: string } | null = null;
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      if (Number(req.headers.get("content-length") ?? 0) > MAX_MARKE + 100_000) return Response.json({ error: "Märket är för stort (högst 10 MB)." }, { status: 413 });
      const form = await req.formData().catch(() => null);
      if (form?.get("ratt") !== "1") return Response.json({ error: RATT_KRAVS }, { status: 400 });
      const f = form.get("fil");
      if (f instanceof File && f.size) fil = { bytes: Buffer.from(await f.arrayBuffer()), typ: f.type };
    } else {
      const val = Val.safeParse(await req.json().catch(() => null));
      if (!val.success) return Response.json({ error: RATT_KRAVS }, { status: 400 });
      if (val.data.kalla === "registret") {
        const bytes = await registretsMarke(id);
        fil = bytes && { bytes, typ: "image/png" };
      } else {
        const [r] = await query<{ mark_url: string | null }>("SELECT mark_url FROM club_registry WHERE club_id = $1", [id]);
        if (!r?.mark_url) return Response.json({ error: "Klubben har ingen adress till ett märke." }, { status: 404 });
        fil = await hamtaMarkesfil(r.mark_url);
      }
    }
    if (!fil) return Response.json({ error: "Välj en fil med märket." }, { status: 400 });
    // En klubb ur registrets index som ingen öppnat i registret än: den läggs in först.
    if (!(await query("SELECT 1 FROM club_registry WHERE club_id = $1", [id])).length) await synkaRegister();
    const svar = await laggMarke(id, fil.bytes, fil.typ, { userId: vem.userId, ratt: true });
    if ("fel" in svar) return Response.json({ error: svar.fel }, { status: 422 });
    const { hash, vektor, metod, avvikelse, farger, problem } = svar.marke;
    return Response.json({ marke: { hash, vektor, metod, avvikelse, farger, ...(problem ? { problem } : {}) } });
  } catch (e) {
    if (e instanceof HamtaFel) return Response.json({ error: e.message }, { status: 422 });
    console.error("register/marke", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Märket gick inte att spara. Försök igen." }, { status: 500 });
  }
}
