import { z } from "zod";
import { logga } from "@/lib/handelser/logg";
import { behorigFran } from "@/lib/konto/atkomst";
import { listDrafts, MED_AI_FOTO } from "@/lib/poc/content";
import { filmLage } from "@/lib/poc/film";
import { aiVantar, godkannFlera } from "@/lib/poc/material";
import { type BasFormat, GODKANN_FORMAT, type GodkannFormat, isGodkannFormat, lasAiBildFormat } from "@/lib/poc/materialFormat";

export const maxDuration = 120;

const Format = z.custom<GodkannFormat>(isGodkannFormat);
const Body = z.object({
  designId: z.string().regex(/^[a-z0-9-]{1,40}$/),
  /** Det som visats: ett format i ett utkast, med stämpeln av innehållet som det såg ut. */
  val: z.array(z.object({ id: z.string().regex(/^[a-z0-9-]{1,40}$/), format: Format, sett: z.string().min(1).max(64) })).max(500).optional(),
  /** Ett format för alla designens klubbar på en gång. */
  alla: z.enum(GODKANN_FORMAT).optional(),
}).refine((b) => b.val?.length || b.alla);

/**
 * Godkänner material för flera klubbar på en gång (krav 8.4): det som visats på sidan (`val`), eller ett format för
 * alla klubbar (`alla`). AI-bilder och texter som är omskrivna med AI godkänns bara med `val` – en person ska ha sett
 * dem – och `alla` hoppar över format med en AI-bild som ingen godkänt än. Kräver behörigheten att godkänna. Svar: `{ godkanda, hoppade }`.
 */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "godkanna");
  if (!vem) return Response.json({ error: "Logga in med behörighet att godkänna." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ange designen och vad som godkänns." }, { status: 400 });
  const { designId, val, alla } = parsed.data;
  const drafts = await listDrafts({ designId, bolag: vem.companyId, limit: 5000 });
  if (!drafts.length) return Response.json({ error: "Materialet finns inte." }, { status: 404 });
  const per = new Map(drafts.map((d) => [d.id, d]));
  let godkanda = 0;
  let bett = 0;
  if (val?.length) {
    const grupper = new Map<string, { draft: (typeof drafts)[number]; format: GodkannFormat[]; sett: Partial<Record<GodkannFormat, string>> }>();
    for (const v of val) {
      const draft = per.get(v.id);
      if (!draft) continue;
      const g = grupper.get(v.id) ?? { draft, format: [], sett: {} };
      g.format.push(v.format);
      g.sett[v.format] = v.sett;
      grupper.set(v.id, g);
    }
    bett += val.length;
    godkanda += await godkannFlera([...grupper.values()], vem.userId);
  }
  if (alla) {
    const valda = await valbaraFor(alla, drafts);
    bett += drafts.length;
    godkanda += await godkannFlera(
      valda.map((draft) => ({ draft, format: [alla] })),
      vem.userId,
    );
  }
  if (godkanda) await logga({ handelse: "material_godkant", vem: { id: vem.userId, namn: vem.namn }, companyId: vem.companyId, designId, detalj: { godkand: true, antal: godkanda, ...(alla ? { format: alla } : {}), utkast: val ? [...new Set(val.map((v) => v.id))].slice(0, 100) : [] } });
  return Response.json({ godkanda, hoppade: bett - godkanda });
}

/** Utkasten där formatet går att godkänna utan att ha visats: inte AI-texter, inte med en AI-bild som ingen godkänt, och bara filmer som är gjorda. */
async function valbaraFor(format: BasFormat, alla: Awaited<ReturnType<typeof listDrafts>>) {
  if (format === "texter" || format === "nyhetsbrev") return alla.filter((d) => !d.ai);
  const slag = format === "film" ? ["miljo", "plagg"] : (MED_AI_FOTO as readonly string[]).includes(format) ? ["miljo"] : [];
  if (!slag.length) return alla;
  const vantar = await aiVantar(alla);
  const drafts = alla.filter((d) => !vantar.get(d.id)?.some((f) => slag.includes(lasAiBildFormat(f)?.kind ?? "")));
  if (format !== "film") return drafts;
  const ut: typeof drafts = [];
  for (let i = 0; i < drafts.length; i += 50) {
    const del = drafts.slice(i, i + 50);
    const finns = await Promise.all(del.map((d) => filmLage(d).then((f) => f.finns, () => false)));
    ut.push(...del.filter((_, j) => finns[j]));
  }
  return ut;
}
