import { z } from "zod";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { publiceringsSparr } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { andradeProdukter, faltText, gorOm } from "@/lib/poc/gorOm";

export const maxDuration = 300;

const Body = z.object({ clubId: z.string().regex(/^[a-z0-9-]{1,80}$/) });
/** Så många produkter i ett anrop; resten görs när den som arbetar trycker igen. */
const MAX = 60;

/**
 * Gör om klubbens publicerade produkter som skapades med äldre uppgifter än de som nu är godkända i klubbregistret
 * (lib/poc/gorOm.ts). Kräver behörigheten att publicera, och att klubben hör till bolaget.
 */
export async function POST(req: Request) {
  const sparr = await publiceringsSparr(req);
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ange klubben." }, { status: 400 });
  const { clubId } = parsed.data;
  if (!(await tillatnaKlubbar(bolag, [clubId])).length) return Response.json({ error: "Klubben hör inte till bolaget." }, { status: 403 });
  try {
    const andrade = await andradeProdukter({ bolag, clubId });
    const r = await gorOm(andrade.slice(0, MAX).map((a) => a.id), bolag);
    if (r.gjorda) {
      const vem = await vemFran(req);
      for (const designId of new Set(andrade.map((a) => a.designId))) await logga({ handelse: "publicerad", vem, companyId: bolag, designId, clubId, detalj: { gjordOm: true, andrat: faltText([...new Set(andrade.filter((a) => a.designId === designId).flatMap((a) => a.falt))]) } });
    }
    return Response.json({ ...r, kvar: Math.max(0, andrade.length - MAX) });
  } catch (e) {
    console.error("craft/products/gor-om", clubId, e instanceof Error ? e.message : e);
    return Response.json({ error: "Produkterna gick inte att göra om. Försök igen." }, { status: 500 });
  }
}
