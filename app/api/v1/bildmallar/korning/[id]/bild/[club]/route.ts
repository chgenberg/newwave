import sharp from "sharp";
import { behorigFran } from "@/lib/konto/atkomst";
import { bild, bildensNamn, korningenUtgangen } from "@/lib/bildmallar/korning";
import { UTGANGEN } from "@/lib/bildmallar/mallar";
import { isFormat } from "@/lib/bildmallar/motor";
import { CLUB_ID } from "@/lib/newwave/clubRegistry";

export const maxDuration = 60;

/** En klubbs bild i körningen: i fotots format, i ett av formaten (`format`), och nerskalad med `w`. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; club: string }> }) {
  const vem = await behorigFran(req, "design");
  if (!vem) return new Response("Logga in.", { status: 401 });
  const { id, club } = await ctx.params;
  if (!CLUB_ID.test(club)) return new Response("Hittades inte", { status: 404 });
  const q = new URL(req.url).searchParams;
  const format = isFormat(q.get("format")) ? (q.get("format") as never) : undefined;
  if (q.has("ladda") && (await korningenUtgangen(id, vem.companyId))) return new Response(UTGANGEN, { status: 410 });
  const b = await bild(id, vem.companyId, club, format);
  if (!b) return new Response("Hittades inte", { status: 404 });
  const w = Math.min(1600, Math.max(0, Number(q.get("w")) || 0));
  const data = w ? await sharp(b).resize({ width: w, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer() : b;
  const typ = w || format ? "image/jpeg" : "image/png";
  const headers = new Headers({ "Content-Type": typ, "Cache-Control": "private, max-age=300" });
  if (q.has("ladda")) headers.set("Content-Disposition", `attachment; filename="${await bildensNamn(id, vem.companyId, club, format)}"`);
  return new Response(new Uint8Array(data), { headers });
}
