import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { behorigFran } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { exportDel } from "@/lib/koppling/export";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** En färdig del av exporten, som zip. Läses från disken i en ström. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; nr: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return new Response("Logga in som Craft.", { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id, nr } = await ctx.params;
  const del = /^\d{1,4}$/.test(nr) ? await exportDel(id, bolag, Number(nr)) : null;
  if (!del || (del.allt && !(await behorigFran(req, "anvandare")))) return new Response("Filen finns inte.", { status: 404 });
  return new Response(Readable.toWeb(createReadStream(del.fil)) as ReadableStream, {
    headers: { "Content-Type": "application/zip", "Content-Length": String(del.bytes), "Content-Disposition": `attachment; filename="${del.namn}"`, "Cache-Control": "private, no-store" },
  });
}
