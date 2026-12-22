import { farSeProdukt, filensProdukter } from "@/lib/koppling/bildatkomst";
import { loadFile } from "@/lib/store";

const CACHE = "public, max-age=31536000, immutable";
const EGEN = "private, max-age=86400";

/**
 * Ett fotografi av en klubbprodukt (miljöbilden, plaggfotot, 3D-bilden) visas bara för den som får se produkten
 * (lib/koppling/bildatkomst.ts). Andra filer visas för alla som är inne: de hör inte till ett bolag, och id:t går inte
 * att gissa.
 */
async function atkomst(req: Request, id: string): Promise<"alla" | "egen" | "nej"> {
  const produkter = await filensProdukter(id).catch((e) => {
    console.error("files", id, e instanceof Error ? e.message : e);
    return [];
  });
  if (!produkter.length) return "alla";
  for (const p of produkter) if (await farSeProdukt(req, p)) return "egen";
  return "nej";
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const file = await loadFile(id);
  const far = file ? await atkomst(req, id) : "nej";
  if (!file || far === "nej") return new Response("Hittades inte", { status: 404 });
  const size = file.data.length;
  const headers = { "Content-Type": file.type, "Cache-Control": far === "egen" ? EGEN : CACHE, "Accept-Ranges": "bytes" };

  // Safari spelar bara film som går att hämta i delar.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    return new Response(new Uint8Array(file.data.subarray(start, end + 1)), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(new Uint8Array(file.data), { headers: { ...headers, "Content-Length": String(size) } });
}
