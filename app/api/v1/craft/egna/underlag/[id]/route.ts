import JSZip from "jszip";
import { kravFran } from "@/lib/konto/atkomst";
import { PERSONAL } from "@/lib/konto/roller";
import { slug } from "@/lib/koppling/exportfiler";
import { egenProduktbild, produktionsfiler, readSpec } from "@/lib/poc/build";
import { listClubProducts } from "@/lib/poc/store";

export const maxDuration = 120;

/**
 * Underlaget till en klubbs egen produkt, som zip: vektorn i exakt mått, färglistan, placeringsbilden och produktbilden.
 * En egen produkt har ingen artikel hos New Wave, så personalen lämnar filerna till den som väver, broderar eller graverar.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const vem = await kravFran(req, PERSONAL, "Du har inte rätt att hämta produktionsfiler.");
  if (vem instanceof Response) return vem;
  const [p] = await listClubProducts({ ids: [(await ctx.params).id], bolag: vem.companyId });
  const spec = p && readSpec(p.spec);
  if (!p || spec?.kind !== "plagg" || !spec.print.egen) return Response.json({ error: "Produkten finns inte." }, { status: 404 });
  try {
    const zip = new JSZip();
    for (const f of await produktionsfiler(spec, new Date().toISOString().slice(0, 10))) zip.file(f.name, f.data);
    const bild = await egenProduktbild(spec, 1600);
    if (bild) zip.file("produktbild.jpg", bild);
    const namn = `${slug(p.title)}-${slug(p.sku)}.zip`;
    return new Response(new Uint8Array(await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })), {
      headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${namn}"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    console.error("craft/egna/underlag", p.id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Underlaget gick inte att bygga." }, { status: 500 });
  }
}
