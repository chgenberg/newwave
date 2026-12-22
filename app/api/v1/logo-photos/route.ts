import { feltext } from "@/lib/fel";
import { demoSparr } from "@/lib/konto/aldreApi";
import { z } from "zod";
import { LOGO_PRODUCT_IDS } from "@/lib/logoMerch";
import { logoPhotos } from "@/lib/logoPhotos";
import { fileUrl } from "@/lib/schemas";
import { aiSparr } from "@/lib/aiSparr";

export const maxDuration = 300;

const Body = z.object({
  productId: z.string().refine((id) => LOGO_PRODUCT_IDS.includes(id)),
  logo: z.object({ light: fileUrl, dark: fileUrl }),
  finish: z.enum(["print", "engrave"]).default("print"),
});

export async function POST(req: Request) {
  const nej = await demoSparr(req);
  if (nej) return nej;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ogiltig förfrågan" }, { status: 400 });
  const sparrad = aiSparr(req, "bild");
  if (sparrad) return sparrad;
  try {
    return Response.json({ photos: await logoPhotos(parsed.data.productId, parsed.data.logo, parsed.data.finish) });
  } catch (err) {
    return Response.json({ error: feltext(err, "logo-photos") }, { status: 502 });
  }
}
