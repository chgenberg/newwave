import { bolagetsHandelser, somCsv } from "@/lib/handelser/logg";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";

/** Bolagets hela händelselogg för de senaste `dagar` dagarna (standard 365), som CSV eller JSON (`format`). */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const q = new URL(req.url).searchParams;
  const dagar = Math.min(3650, Math.max(1, Number(q.get("dagar")) || 365));
  const rader = await bolagetsHandelser(bolag, { fran: new Date(Date.now() - dagar * 86_400_000) });
  const datum = new Date().toISOString().slice(0, 10);
  if (q.get("format") === "json")
    return new Response(JSON.stringify({ bolag, dagar, skapad: new Date().toISOString(), handelser: rader }, null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="handelselogg-${datum}.json"`, "Cache-Control": "no-store" },
    });
  return new Response(somCsv(rader), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="handelselogg-${datum}.csv"`, "Cache-Control": "no-store" } });
}
