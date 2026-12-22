import { z } from "zod";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { publiceringsSparr } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { andradeProdukter, faltText, gorOm } from "@/lib/poc/gorOm";

export const maxDuration = 300;

const Body = z.object({
  clubId: z.string().regex(/^[a-z0-9-]{1,80}$/),
  /** Bara de här produkterna: `kvar` ur det förra svaret. Utan dem alla som ändrats. */
  ids: z.array(z.string().min(1).max(40)).max(10_000).optional(),
});
/** Så många produkter i ett anrop. Resten kommer tillbaka som `kvar`, och webbläsaren frågar igen (gorOmKlubben). */
const MAX = 40;

/**
 * Gör om klubbens publicerade produkter som skapades med äldre uppgifter än de som nu är godkända i klubbregistret
 * (lib/poc/gorOm.ts). Kräver behörigheten att publicera, och att klubben hör till bolaget.
 */
export async function POST(req: Request) {
  const sparr = await publiceringsSparr(req, "shoppar");
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ange klubben." }, { status: 400 });
  const { clubId, ids } = parsed.data;
  if (!(await tillatnaKlubbar(bolag, [clubId])).length) return Response.json({ error: "Klubben hör inte till bolaget." }, { status: 403 });
  try {
    const andrade = await andradeProdukter({ bolag, clubId, ids });
    const nu = andrade.slice(0, MAX);
    const { designer, stoppade, ...r } = await gorOm(nu.map((a) => a.id), bolag);
    const vem = await vemFran(req);
    for (const designId of designer) await logga({ handelse: "publicerad", vem, companyId: bolag, designId, clubId, detalj: { gjordOm: true, andrat: faltText([...new Set(nu.filter((a) => a.designId === designId).flatMap((a) => a.falt))]) } });
    for (const designId of new Set(stoppade.map((s) => s.designId))) {
      const har = stoppade.filter((s) => s.designId === designId);
      await logga({ handelse: "stoppad", vem, companyId: bolag, designId, clubId, detalj: { antal: har.length, gjordOm: true, exempel: har } });
    }
    return Response.json({ ...r, stoppade, kvar: andrade.slice(MAX).map((a) => a.id) });
  } catch (e) {
    console.error("craft/products/gor-om", clubId, e instanceof Error ? e.message : e);
    return Response.json({ error: "Produkterna gick inte att göra om. Försök igen." }, { status: 500 });
  }
}
