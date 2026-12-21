import { z } from "zod";
import { type Behorig, behorigFran } from "@/lib/konto/atkomst";
import { uppdateraShoplankar } from "@/lib/koppling/shoplank";
import { andraKanal, KanalFel, nyKanalnyckel, taBortKanal } from "@/lib/koppling/kanaler";
import { byggOmForNyButik } from "@/lib/nwg/stil";
import { roleFromRequest } from "@/lib/poc/auth";
import { query } from "@/lib/poc/db";

type Ctx = { params: Promise<{ id: string }> };

const Andring = z.object({
  namn: z.string().max(200).optional(),
  butikId: z.string().max(200).optional(),
  butikNamn: z.string().max(200).nullish(),
  alla: z.boolean().optional(),
  aktiv: z.boolean().optional(),
  lank: z.string().max(500).nullish(),
  designer: z.array(z.string().max(80)).max(500).optional(),
  lankar: z.record(z.string().max(120), z.string().max(500)).optional(),
});

/** Kanalens ändringar gör bara administratören, i sitt eget bolag. */
async function medAdmin(req: Request, arbete: (vem: Behorig) => Promise<Response>): Promise<Response> {
  const vem = await behorigFran(req, "anvandare");
  if (!vem) return Response.json({ error: "Bara administratören kan ändra kanalerna." }, { status: (await roleFromRequest(req, "craft")) ? 403 : 401 });
  try {
    return await arbete(vem);
  } catch (e) {
    if (e instanceof KanalFel) return Response.json({ error: e.message }, { status: 400 });
    console.error("craft/kanaler/[id]", e instanceof Error ? e.message : e);
    return Response.json({ error: "Det gick inte. Försök igen." }, { status: 500 });
  }
}

const finnsInte = () => Response.json({ error: "Kanalen finns inte." }, { status: 404 });
const skriv = (vem: Behorig, action: string, id: string, detail: object = {}) => query("INSERT INTO audit_events (user_id, company_id, action, target, detail) VALUES ($1, $2, $3, $4, $5)", [vem.roll ? vem.userId : null, vem.companyId, action, id, JSON.stringify(detail)]);

export const PATCH = async (req: Request, ctx: Ctx) =>
  medAdmin(req, async (vem) => {
    const v = Andring.safeParse(await req.json().catch(() => null));
    if (!v.success) return Response.json({ error: "Ogiltig ändring." }, { status: 400 });
    const { id } = await ctx.params;
    const k = await andraKanal(id, vem.companyId, v.data);
    if (!k) return finnsInte();
    await skriv(vem, "kanal_andrad", id, { falt: Object.keys(v.data) });
    // En ny butik hos New Wave: underlagen för de kampanjerna byggs om av kön.
    const ombyggda = k.typ === "newwave" ? await byggOmForNyButik(vem.companyId) : 0;
    // Och en ny adress till klubbens shop följer med till QR-koderna och länkarna i utkasten.
    const lankar = await uppdateraShoplankar(vem.companyId);
    return Response.json({ kanal: k, ombyggda, lankar });
  });

export const DELETE = async (req: Request, ctx: Ctx) =>
  medAdmin(req, async (vem) => {
    const { id } = await ctx.params;
    if (!(await taBortKanal(id, vem.companyId))) return finnsInte();
    await skriv(vem, "kanal_borttagen", id);
    await byggOmForNyButik(vem.companyId);
    await uppdateraShoplankar(vem.companyId);
    return Response.json({ ok: true });
  });

/** En ny nyckel till flödet. Den gamla slutar gälla direkt, och den nya visas bara här. */
export const POST = async (req: Request, ctx: Ctx) =>
  medAdmin(req, async (vem) => {
    const { id } = await ctx.params;
    const nyckel = await nyKanalnyckel(id, vem.companyId);
    if (!nyckel) return finnsInte();
    await skriv(vem, "kanal_nyckel", id);
    return Response.json({ nyckel });
  });
