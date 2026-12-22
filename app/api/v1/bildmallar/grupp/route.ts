import sharp from "sharp";
import { z } from "zod";
import { byggGrupp, gruppunderlag, ritaGrupp, UppstallningSchema } from "@/lib/bildmallar/grupp";
import { feltext } from "@/lib/fel";
import { behorigFran } from "@/lib/konto/atkomst";

export const maxDuration = 120;

const Body = z.object({ upp: UppstallningSchema, namn: z.string().trim().max(80).optional(), id: z.string().regex(/^bm-[a-f0-9]{12}$/).optional(), prov: z.boolean().optional() });

/**
 * En gruppbild av mallarnas egna foton (krav 16.6). `prov`: en liten bild av uppställningen, utan att spara något.
 * Annars byggs gruppen som en ny mall, eller om (`id`) med motiven kvar.
 */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in med behörighet att skapa designer." }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return Response.json({ fel: "Uppställningen är fel." }, { status: 400 });
  const { upp, namn, id, prov } = b.data;
  try {
    if (prov) {
      const r = await ritaGrupp(upp, await gruppunderlag(upp, vem.companyId), { liten: 1400 });
      return new Response(new Uint8Array(await sharp(r.foto).jpeg({ quality: 88 }).toBuffer()), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
    }
    if (!namn) return Response.json({ fel: "Ge gruppen ett namn." }, { status: 400 });
    return Response.json({ id: (await byggGrupp({ companyId: vem.companyId, namn, upp, id }, vem.userId)).id });
  } catch (e) {
    return Response.json({ fel: feltext(e, "bildmallar/grupp", "Gruppen gick inte att bygga.") }, { status: 422 });
  }
}
