import { z } from "zod";
import { vemFran } from "@/lib/handelser/vem";
import { behorigFran } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { exporter, startaExport } from "@/lib/koppling/export";
import { roleFromRequest } from "@/lib/poc/auth";
import { query } from "@/lib/poc/db";

export const dynamic = "force-dynamic";

/** Bolagets exporter, med framstegen. Personalen ser exporterna av en design, administratören också dem av allt. */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  return Response.json({ exporter: await exporter(bolag, Boolean(await behorigFran(req, "anvandare"))) }, { headers: { "Cache-Control": "no-store" } });
}

const Ny = z.object({ designId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).nullish() });

/** Startar en export i bakgrunden (lib/koppling/export.ts): en design för personalen, allt i bolaget för administratören. */
export async function POST(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const v = Ny.safeParse(await req.json().catch(() => null));
  if (!v.success) return Response.json({ error: "Ogiltig begäran." }, { status: 400 });
  const designId = v.data.designId ?? null;
  const admin = await behorigFran(req, "anvandare");
  if (!designId && !admin) return Response.json({ error: "Bara administratören kan exportera allt." }, { status: 403 });
  try {
    const e = await startaExport(bolag, designId, await vemFran(req));
    if (!designId) await query("INSERT INTO audit_events (user_id, company_id, action, target) VALUES ($1, $2, 'export', $3)", [admin?.roll ? admin.userId : null, bolag, e.id]);
    return Response.json({ export: e }, { status: 202 });
  } catch (e) {
    console.error("craft/export", e instanceof Error ? e.message : e);
    return Response.json({ error: e instanceof Error && e.message === "Designen finns inte." ? e.message : "Exporten gick inte att starta." }, { status: e instanceof Error && e.message === "Designen finns inte." ? 404 : 500 });
  }
}
