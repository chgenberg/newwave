import { z } from "zod";
import { paraOm, RattaFel, ratta } from "@/lib/forsaljning/inlasning";
import { artikelforslag, artikelregister, klubbforslag, klubbkandidater } from "@/lib/forsaljning/para";
import { klubbNyckel } from "@/lib/forsaljning/tolka";
import { kravFran } from "@/lib/konto/atkomst";

export const maxDuration = 120;

const NEJ = "Bara administratören kan rätta inlästa rader.";

/** Klubbarna eller artiklarna att välja bland, för sökningen när en rad paras ihop för hand. */
export async function GET(req: Request) {
  const vem = await kravFran(req, ["anvandare"], NEJ);
  if (vem instanceof Response) return vem;
  const q = new URL(req.url).searchParams;
  const s = (q.get("q") ?? "").trim().slice(0, 80);
  if (q.get("typ") === "artikel") {
    const r = await artikelregister(vem.companyId);
    const n = s.toLowerCase();
    const exakta = [...r.perSku.values()].filter((a) => a.sku.toLowerCase().includes(n) || a.namn.toLowerCase().includes(n)).map((a) => ({ id: a.sku, namn: a.namn, under: a.sku }));
    return Response.json({ traffar: exakta.length || !s ? exakta.slice(0, 40) : artikelforslag(r, s, s, 20) });
  }
  const alla = await klubbkandidater(vem.companyId);
  const n = klubbNyckel(s);
  const exakta = alla
    .filter((k) => k.nycklar.some((x) => x.includes(n)))
    .sort((a, b) => Number(b.medSortiment) - Number(a.medSortiment) || a.namn.localeCompare(b.namn, "sv"))
    .slice(0, 40)
    .map((k) => ({ id: k.id, namn: k.namn, under: [k.ort, k.sport].filter(Boolean).join(" · ") }));
  return Response.json({ traffar: exakta.length || !s ? exakta : klubbforslag(alla, s, 20) });
}

const Val = z.union([
  z.object({ typ: z.enum(["klubb", "artikel"]), nyckel: z.string().min(1).max(200), val: z.enum(["par", "egen", "hoppa"]).nullable(), mal: z.string().max(200).nullish() }),
  z.object({ om: z.literal(true) }),
]);

/** Säger vad ett klubbnamn eller en artikel betyder (`val` null tar bort valet), eller parar om allt ohopparat (`om`). */
export async function POST(req: Request) {
  const vem = await kravFran(req, ["anvandare"], NEJ);
  if (vem instanceof Response) return vem;
  const v = Val.safeParse(await req.json().catch(() => null));
  if (!v.success) return Response.json({ error: "Valet går inte att läsa." }, { status: 400 });
  try {
    const d = v.data;
    const rader = "om" in d ? await paraOm(vem.companyId) : await ratta(vem.companyId, d.typ, d.nyckel, d.val, d.mal ?? null, vem.roll ? vem.userId : null);
    return Response.json({ rader });
  } catch (e) {
    if (e instanceof RattaFel) return Response.json({ error: e.message }, { status: 422 });
    console.error("inlasning/par", e instanceof Error ? e.message : e);
    return Response.json({ error: "Det gick inte. Försök igen." }, { status: 500 });
  }
}
