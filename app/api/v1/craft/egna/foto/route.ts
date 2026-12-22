import { MAX_FOTO, sparaFoto } from "@/lib/egna/foto";
import { kravFran } from "@/lib/konto/atkomst";

export const maxDuration = 60;

/** Ett foto till en egen produkt: formulär med `fil`. Svarar med fotots id och produktens uppmätta ruta. Kräver administratör. */
export async function POST(req: Request) {
  const vem = await kravFran(req, ["anvandare"], "Bara en administratör kan lägga in produkter.");
  if (vem instanceof Response) return vem;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_FOTO + 100_000) return Response.json({ error: "Fotot är för stort – högst 15 MB." }, { status: 413 });
  const fil = (await req.formData().catch(() => null))?.get("fil");
  if (!(fil instanceof File) || !fil.size) return Response.json({ error: "Välj ett foto." }, { status: 400 });
  const svar = await sparaFoto(vem.companyId, Buffer.from(await fil.arrayBuffer()), vem.userId);
  return "fel" in svar ? Response.json({ error: svar.fel }, { status: 422 }) : Response.json({ foto: svar });
}
