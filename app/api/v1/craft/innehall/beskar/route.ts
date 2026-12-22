import { z } from "zod";
import { logga } from "@/lib/handelser/logg";
import { vemFran } from "@/lib/handelser/vem";
import { behorigFran } from "@/lib/konto/atkomst";
import { angraBeskarning, beskarAiBild } from "@/lib/poc/beskar";
import { MINSTA_DEL } from "@/lib/poc/materialFormat";
import { getClubProduct } from "@/lib/poc/store";

const Andel = z.number().min(0).max(1);
const Bild = z.object({ clubProductId: z.string().regex(/^[a-z0-9-]{1,40}$/), slag: z.enum(["miljo", "plagg"]), /** Bilden som visades. */ bild: z.string().max(200) });
const Body = Bild.extend({ utsnitt: z.object({ x: Andel, y: Andel, del: Andel.min(MINSTA_DEL) }) });
const slaget = (slag: "miljo" | "plagg") => (slag === "plagg" ? "plaggbild" : "miljöbild");

/** Beskär en AI-bild för hand (lib/poc/beskar.ts). Kräver behörigheten att skapa material. Svar: `{ url }`. */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ange bilden och utsnittet." }, { status: 400 });
  const { clubProductId, slag, bild, utsnitt } = parsed.data;
  const product = await getClubProduct(clubProductId, vem.companyId);
  if (!product) return Response.json({ error: "Produkten finns inte." }, { status: 404 });
  try {
    const url = await beskarAiBild(slag, product.id, bild, utsnitt);
    if (!url) return Response.json({ error: "Bilden finns inte." }, { status: 404 });
    if (url === "bytt") return Response.json({ error: "Bilden har bytts sedan sidan öppnades. Ladda om." }, { status: 409 });
    await logga({ handelse: "ai_bild_beskuren", vem: await vemFran(req), companyId: vem.companyId, clubProductId: product.id, detalj: { slag: slaget(slag), url } });
    return Response.json({ url });
  } catch (e) {
    console.error("craft/innehall/beskar", clubProductId, e instanceof Error ? e.message : e);
    return Response.json({ error: "Bilden gick inte att beskära." }, { status: 500 });
  }
}

/** Ångrar beskärningen: bilden är åter originalet. Samma behörighet. Svar: `{ url }`. */
export async function DELETE(req: Request) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const parsed = Bild.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ange bilden." }, { status: 400 });
  const { clubProductId, slag, bild } = parsed.data;
  const product = await getClubProduct(clubProductId, vem.companyId);
  if (!product) return Response.json({ error: "Produkten finns inte." }, { status: 404 });
  const url = await angraBeskarning(slag, product.id, bild);
  if (!url) return Response.json({ error: "Originalet finns inte." }, { status: 404 });
  if (url === "bytt") return Response.json({ error: "Bilden har bytts sedan sidan öppnades. Ladda om." }, { status: 409 });
  await logga({ handelse: "ai_bild_aterstalld", vem: await vemFran(req), companyId: vem.companyId, clubProductId: product.id, detalj: { slag: slaget(slag), url } });
  return Response.json({ url });
}
