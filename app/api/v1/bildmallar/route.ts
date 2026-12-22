import { feltext } from "@/lib/fel";
import { behorigFran } from "@/lib/konto/atkomst";
import { hamtaMall, isMallTyp, kopieradeYtor, MAX_FOTO, nyMall, ytaMitt } from "@/lib/bildmallar/mallar";

export const maxDuration = 60;

/**
 * En ny bildmall ur ett uppladdat foto, med en yta mitt på som man sedan flyttar, eller med samma ytor som en annan mall
 * (`ytor`: mallens id). Fotografen, källan och sista dagen fotot får användas följer med när de är angivna.
 */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in med behörighet att skapa designer." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const foto = form?.get("foto");
  const namn = String(form?.get("namn") ?? "").trim();
  const typ = String(form?.get("typ") ?? "studio");
  if (!(foto instanceof File) || !foto.size) return Response.json({ fel: "Välj ett foto." }, { status: 400 });
  if (foto.size > MAX_FOTO) return Response.json({ fel: "Fotot är för stort (högst 9 MB)." }, { status: 413 });
  if (!namn) return Response.json({ fel: "Ge mallen ett namn." }, { status: 400 });
  if (form?.get("ratt") !== "1") return Response.json({ fel: "Bekräfta att ni har rätt att använda fotot." }, { status: 400 });
  const text = (n: string) => String(form?.get(n) ?? "").trim() || undefined;
  const ratt = { fotograf: text("fotograf"), kalla: text("kalla"), till: text("till") };
  const som = text("ytor");
  try {
    const forlaga = som ? await hamtaMall(som, vem.companyId) : null;
    if (som && !forlaga) return Response.json({ fel: "Mallen med ytorna finns inte." }, { status: 404 });
    const data = Buffer.from(await foto.arrayBuffer());
    const m = await nyMall({ companyId: vem.companyId, namn, typ: isMallTyp(typ) ? typ : "studio", foto: data, ytor: forlaga ? await kopieradeYtor(forlaga.ytor, data) : [ytaMitt()], ...(Object.values(ratt).some(Boolean) ? { ratt } : {}) }, vem.userId);
    return Response.json({ id: m.id });
  } catch (e) {
    return Response.json({ fel: feltext(e, "bildmallar", "Mallen gick inte att spara. Försök igen.") }, { status: 400 });
  }
}
