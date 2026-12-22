import JSZip from "jszip";
import { designHandelser, somCsv } from "@/lib/handelser/logg";
import { aiBilder, produktfiler, slug } from "@/lib/koppling/exportfiler";
import { type Bolag, getDesign, listClubProducts } from "@/lib/poc/store";
import { versionskedja } from "@/lib/poc/versioner";

/**
 * Exportpaketet för en design i öppna format (leverantörssvaret 8.5, 8.6): designen och produkterna som JSON,
 * händelseloggen (JSON och CSV), och per produkt motivet (SVG och PNG), tryckfilen och placeringsbilden (PDF),
 * produktbilden (JPG), stickfilen för en halsduk och AI-bilderna med märkningen i filen (lib/koppling/exportfiler.ts).
 * Innehållsförteckningen säger vad som är gjort med AI och med vilken modell.
 *
 * Paketet görs medan man väntar, så det gäller designer med högst `MAX_DIREKT` produkter. Större designer och hela
 * bolaget exporteras i bakgrunden, i delar och utan tak (lib/koppling/export.ts).
 */
export const MAX_DIREKT = 30;

export async function designExport(designId: string, bolag: Bolag): Promise<{ namn: string; zip: Buffer } | null> {
  const design = await getDesign(designId, bolag);
  if (!design) return null;
  const [produkter, handelser, kedja] = await Promise.all([listClubProducts({ bolag, designId }), designHandelser(designId, bolag), versionskedja(designId, bolag).catch(() => [])]);
  const bilder = await aiBilder(produkter.map((p) => p.id));
  const datum = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date());
  const zip = new JSZip();
  const innehall: string[] = [];
  const ai: string[] = [];

  zip.file("design.json", JSON.stringify({ id: design.id, namn: design.name, kalla: { ...design.source, ...("artUrl" in design.source ? { artUrl: "(motiv.png)" } : {}) }, skapad: design.createdAt, versioner: kedja }, null, 2));
  if ("artUrl" in design.source && design.source.artUrl.startsWith("data:image/png;base64,")) zip.file("motiv.png", Buffer.from(design.source.artUrl.slice(22), "base64"));
  zip.file("produkter.json", JSON.stringify(produkter.map((p) => ({ id: p.id, klubb: p.clubId, artikel: p.sku, typ: p.kind, titel: p.title, prisSek: p.priceSek, status: p.status, spec: p.spec, skapad: p.createdAt })), null, 2));
  zip.file("handelser.json", JSON.stringify(handelser, null, 2));
  zip.file("handelser.csv", somCsv(handelser));
  innehall.push("design.json – designen, källan och versionerna.", "produkter.json – klubbprodukterna med specifikationen (plagg, färg, tryckets yta, storlek och plats).", "handelser.json, handelser.csv – händelseloggen: vem, vad och när, med AI-funktion och modell.");

  for (const p of produkter) {
    const mapp = `produkter/${slug(p.clubId)}/${slug(p.title)}-${p.id.slice(-6)}`;
    const r = await produktfiler(p, bilder, datum);
    for (const f of r.filer) zip.file(`${mapp}/${f.namn}`, f.data);
    if (r.fel) zip.file(`${mapp}/fel.txt`, `Filerna gick inte att göra: ${r.fel}\n`);
    ai.push(...r.ai.map((x) => `${mapp}/${x}.`));
  }
  if (produkter.length) innehall.push("produkter/<klubb>/<produkt>/ – per produkt: motivet (redigerbar SVG och PNG), tryckfilen och placeringsbilden (PDF) och produktbilden (JPG), eller stickfilen (BMP) med korrektur för en halsduk.");

  zip.file(
    "las-mig.txt",
    [
      `Exportpaket: ${design.name}`,
      `Gjort ${new Date().toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" })} ur Next Wave.`,
      "",
      "Innehåll",
      ...innehall.map((r) => `- ${r}`),
      "",
      "AI",
      ...(ai.length ? ["Bilderna nedan är gjorda med AI och märkta i filen (IPTC Digital Source Type):", ...ai.map((r) => `- ${r}`)] : ["Inga bilder i paketet är gjorda med AI. Designen, tryckfilerna och produktbilderna är gjorda utan AI."]),
      "",
      "Formaten är öppna: JSON, CSV (semikolon, UTF-8), PDF, SVG, PNG, JPG och BMP.",
    ].join("\n") + "\n",
  );
  return { namn: `export-${slug(design.name)}-${new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date())}.zip`, zip: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) };
}
