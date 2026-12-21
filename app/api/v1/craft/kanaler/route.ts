import { z } from "zod";
import { behorigFran } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { KANALTYPER, KanalFel, kanaler, skapaKanal } from "@/lib/koppling/kanaler";
import { kanalLagen, standardbutik } from "@/lib/koppling/flode";
import { byggOmForNyButik } from "@/lib/nwg/stil";
import { query } from "@/lib/poc/db";
import { roleFromRequest } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";

/** Bolagets försäljningskanaler med publiceringen per kanal. För personalen. */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const lista = await kanaler(bolag);
  return Response.json({ kanaler: lista, lagen: await kanalLagen(bolag, lista), standard: standardbutik() });
}

const Ny = z.object({ typ: z.enum(KANALTYPER), namn: z.string().max(200), butikId: z.string().max(200).optional(), butikNamn: z.string().max(200).nullish(), alla: z.boolean().optional() });

/** En ny kanal. Bara administratören. Ett flödes nyckel står i svaret och visas aldrig igen. */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "anvandare");
  if (!vem) return Response.json({ error: "Bara administratören kan lägga till kanaler." }, { status: (await roleFromRequest(req, "craft")) ? 403 : 401 });
  const v = Ny.safeParse(await req.json().catch(() => null));
  if (!v.success) return Response.json({ error: "Ogiltig kanal." }, { status: 400 });
  try {
    const r = await skapaKanal(vem.companyId, v.data.typ, v.data, vem.namn);
    await query("INSERT INTO audit_events (user_id, company_id, action, target, detail) VALUES ($1, $2, 'kanal_ny', $3, $4)", [vem.roll ? vem.userId : null, vem.companyId, r.kanal.id, JSON.stringify({ namn: r.kanal.namn, typ: r.kanal.typ })]);
    if (r.kanal.typ === "newwave") await byggOmForNyButik(vem.companyId);
    return Response.json(r, { status: 201 });
  } catch (e) {
    if (e instanceof KanalFel) return Response.json({ error: e.message }, { status: 400 });
    console.error("craft/kanaler", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kanalen gick inte att spara." }, { status: 500 });
  }
}
