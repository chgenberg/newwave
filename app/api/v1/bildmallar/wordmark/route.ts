import { z } from "zod";
import { wordmarketsDelarPa } from "@/lib/delar/tryck";
import { DelarSchema } from "@/lib/delar/regler";
import { behorigFran } from "@/lib/konto/atkomst";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { CLUB_ID } from "@/lib/newwave/clubRegistry";
import { bolagetsMall } from "@/lib/newwave/wordmark/store";

export const maxDuration = 60;

const Body = z.object({ mall: z.string().regex(/^[a-z0-9-]{2,60}$/), klubb: z.string().regex(CLUB_ID), plagg: z.string().regex(/^#[0-9A-F]{6}$/), cm: z.number().min(1).max(200).optional(), stor: DelarSchema.shape.stor });

/** Ett wordmarks delar för klubben på plaggets färg, med ändringen (`stor`): för att ändra dem i en bildmall. Sparar inget. */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in." }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return Response.json({ fel: "Ändringen är fel." }, { status: 400 });
  if (!(await tillatnaKlubbar(vem.companyId, [b.data.klubb])).length) return Response.json({ fel: "Klubben hör inte till bolaget." }, { status: 403 });
  if (!(await bolagetsMall(b.data.mall, vem.companyId))) return Response.json({ fel: "Wordmarket finns inte." }, { status: 404 });
  const lage = await wordmarketsDelarPa({ template: b.data.mall, clubId: b.data.klubb, garment: b.data.plagg, cm: b.data.cm ?? 28, stor: b.data.stor }).catch((e) => {
    console.error("bildmallar/wordmark", b.data.mall, e instanceof Error ? e.message : e);
    return null;
  });
  return lage ? Response.json(lage) : Response.json({ fel: "Wordmarket gick inte att rita." }, { status: 500 });
}
