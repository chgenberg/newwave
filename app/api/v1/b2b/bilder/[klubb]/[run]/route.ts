import sharp from "sharp";
import { ordrarFran } from "@/lib/b2b/insyn";
import { bild, bildensNamn, godkandaBilder } from "@/lib/bildmallar/korning";
import { isFormat } from "@/lib/bildmallar/motor";
import { tillatnaKlubbar } from "@/lib/konto/repo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** En godkänd produktbild av klubben, i ett format (`format`) eller nerskalad (`w`), för den som når klubben i portalen. Aldrig en bild som inte är godkänd. */
export async function GET(req: Request, ctx: { params: Promise<{ klubb: string; run: string }> }) {
  const vem = await ordrarFran(req);
  if (!vem) return new Response("Logga in.", { status: 401 });
  const { klubb, run } = await ctx.params;
  const far = vem.insyn ? vem.insyn.klubbar.includes(klubb) : (await tillatnaKlubbar(vem.v.companyId, [klubb])).length > 0;
  const [godkand] = far ? await godkandaBilder(vem.v.companyId, [klubb], { runId: run }) : [];
  if (!godkand) return new Response("Hittades inte", { status: 404 });
  const q = new URL(req.url).searchParams;
  const f = q.get("format");
  const format = isFormat(f) && godkand.format.includes(f) ? f : undefined;
  if (q.has("ladda") && !format) return new Response("Välj ett format.", { status: 400 });
  const b = await bild(run, vem.v.companyId, klubb, format);
  if (!b) return new Response("Hittades inte", { status: 404 });
  const data = format ? b : await sharp(b).resize({ width: Math.min(1600, Math.max(80, Number(q.get("w")) || 800)), withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 84 }).toBuffer();
  const headers = new Headers({ "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=300" });
  if (q.has("ladda")) headers.set("Content-Disposition", `attachment; filename="${await bildensNamn(run, vem.v.companyId, klubb, format)}"`);
  return new Response(new Uint8Array(data), { headers });
}
