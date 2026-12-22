import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { anropsCsv, anropslogg, type AnropsUrval, loggDagar } from "@/lib/nwg/anropslogg";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";

const URVAL: AnropsUrval[] = ["alla", "fel", "skrivande"];

/**
 * Loggen över anropen till New Wave (lib/nwg/anropslogg.ts): `?urval=alla|fel|skrivande&sok=&fore=<id>`, 50 åt gången.
 * Med `format=csv` eller `format=json` laddas urvalet ner, högst 5 000 rader. För bolagets personal; raderna som hör till
 * ett annat bolags produkter är aldrig med.
 */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const q = new URL(req.url).searchParams;
  const urval = URVAL.find((u) => u === q.get("urval")) ?? "alla";
  const format = q.get("format");
  try {
    const fil = format === "csv" || format === "json";
    const r = await anropslogg(bolag, { urval, sok: q.get("sok") ?? "", fore: q.get("fore") ?? undefined, limit: fil ? 5000 : 50 });
    if (!fil) return Response.json({ ...r, dagar: loggDagar() });
    const namn = `anrop-new-wave-${new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date())}.${format}`;
    return new Response(format === "csv" ? anropsCsv(r.rader) : JSON.stringify(r.rader, null, 2), {
      headers: { "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${namn}"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    console.error("craft/nwg/anrop", e instanceof Error ? e.message : e);
    return Response.json({ error: "Loggen gick inte att läsa." }, { status: 500 });
  }
}
