import JSZip from "jszip";
import { designHandelser, somCsv } from "@/lib/handelser/logg";
import { aiSomCsv } from "@/lib/historik/csv";
import { designAi } from "@/lib/historik/designAi";
import { aiBilder, produktfiler, slug } from "@/lib/koppling/exportfiler";
import type { Made } from "@/lib/newwave/wordmark/schema";
import { findTemplate } from "@/lib/newwave/wordmark/store";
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

/** Läs-mig-filens del om AI: bilderna, och wordmarkets mall när AI läst eller föreslagit den. */
export const aiRader = (bilder: string[], mall?: Made["ai"]) => [
  ...(bilder.length ? ["Bilderna nedan är gjorda med AI och märkta i filen (IPTC Digital Source Type):", ...bilder.map((r) => `- ${r}`)] : [`Inga bilder i paketet är gjorda med AI.${mall ? "" : " Designen, tryckfilerna och produktbilderna är gjorda utan AI."}`]),
  ...(mall ? [`${mall.task === "draw" ? `Wordmarkets mall är föreslagen av AI (${mall.model}).` : `Designfilen är läst av AI (${mall.model}), som pekade ut namnet, märket och färgerna.`} Klubbens version är ritad ur mallen utan AI.`] : []),
];

export async function designExport(designId: string, bolag: Bolag): Promise<{ namn: string; zip: Buffer } | null> {
  const design = await getDesign(designId, bolag);
  if (!design) return null;
  const [produkter, handelser, kedja, anvandning] = await Promise.all([listClubProducts({ bolag, designId }), designHandelser(designId, bolag), versionskedja(designId, bolag).catch(() => []), bolag ? designAi(designId, bolag) : null]);
  const bilder = await aiBilder(produkter.map((p) => p.id));
  const datum = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date());
  // Wordmarkets mall bär själv uppgiften om AI läst eller föreslagit den (krav 5.2.4).
  const mallAi = design.source.type === "ordmall" ? (await findTemplate(design.source.template).catch(() => null))?.made?.ai : undefined;
  const zip = new JSZip();
  const innehall: string[] = [];
  const ai: string[] = [];

  zip.file("design.json", JSON.stringify({ id: design.id, namn: design.name, kalla: { ...design.source, ...("artUrl" in design.source ? { artUrl: "(motiv.png)" } : {}) }, skapad: design.createdAt, versioner: kedja, ...(mallAi ? { ai: { funktion: mallAi.task === "draw" ? "Mallen är föreslagen av AI" : "Designfilen är läst av AI", modell: mallAi.model, tid: mallAi.at } } : {}) }, null, 2));
  if ("artUrl" in design.source && design.source.artUrl.startsWith("data:image/png;base64,")) zip.file("motiv.png", Buffer.from(design.source.artUrl.slice(22), "base64"));
  zip.file("produkter.json", JSON.stringify(produkter.map((p) => ({ id: p.id, klubb: p.clubId, artikel: p.sku, typ: p.kind, titel: p.title, prisSek: p.priceSek, status: p.status, spec: p.spec, skapad: p.createdAt })), null, 2));
  zip.file("handelser.json", JSON.stringify(handelser, null, 2));
  zip.file("handelser.csv", somCsv(handelser));
  zip.file("ai-anvandning.csv", aiSomCsv(anvandning?.rader ?? []));
  innehall.push("design.json – designen, källan och versionerna.", "produkter.json – klubbprodukterna med specifikationen (plagg, färg, tryckets yta, storlek och plats).", "handelser.json, handelser.csv – händelseloggen: vem, vad och när, med AI-funktion och modell.", "ai-anvandning.csv – varje gång AI användes: till vad, vilken modell, vem, utfallet och vem som godkände.");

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
      ...aiRader(ai, mallAi),
      "",
      "Formaten är öppna: JSON, CSV (semikolon, UTF-8), PDF, SVG, PNG, JPG och BMP.",
    ].join("\n") + "\n",
  );
  return { namn: `export-${slug(design.name)}-${new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date())}.zip`, zip: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) };
}
