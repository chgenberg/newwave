import JSZip from "jszip";
import { designHandelser, somCsv } from "@/lib/handelser/logg";
import type { Made } from "@/lib/newwave/wordmark/schema";
import { findTemplate } from "@/lib/newwave/wordmark/store";
import { isNwgBase } from "@/lib/nwg/bas";
import { nwgUnderlag } from "@/lib/nwg/filer";
import { garmentArt, readSpec } from "@/lib/poc/build";
import { baseById } from "@/lib/poc/catalog";
import { aiBild, garmentPhotos, scenePhotos } from "@/lib/poc/content";
import { type Bolag, getDesign, listClubProducts } from "@/lib/poc/store";
import { versionskedja } from "@/lib/poc/versioner";
import { query } from "@/lib/poc/db";

/**
 * Exportpaketet för en design i öppna format (leverantörssvaret 8.5, 8.6): designen och produkterna som JSON,
 * händelseloggen (JSON och CSV), och per produkt motivet (SVG och PNG), tryckfilen och placeringsbilden (PDF) och
 * produktbilden (JPG) för New Waves plagg, och AI-bilderna med märkningen i filen. Innehållsförteckningen säger vad
 * som är gjort med AI och med vilken modell. Filerna till New Wave görs för högst `MAX_FILER` produkter per paket.
 */
const MAX_FILER = 60;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50) || "x";

/** Läs-mig-filens del om AI: bilderna, och wordmarkets mall när AI läst eller föreslagit den. */
export const aiRader = (bilder: string[], mall?: Made["ai"]) => [
  ...(bilder.length ? ["Bilderna nedan är gjorda med AI och märkta i filen (IPTC Digital Source Type):", ...bilder.map((r) => `- ${r}`)] : [`Inga bilder i paketet är gjorda med AI.${mall ? "" : " Designen, tryckfilerna och produktbilderna är gjorda utan AI."}`]),
  ...(mall ? [`${mall.task === "draw" ? `Wordmarkets mall är föreslagen av AI (${mall.model}).` : `Designfilen är läst av AI (${mall.model}), som pekade ut namnet, märket och färgerna.`} Klubbens version är ritad ur mallen utan AI.`] : []),
];

export async function designExport(designId: string, bolag: Bolag): Promise<{ namn: string; zip: Buffer } | null> {
  const design = await getDesign(designId, bolag);
  if (!design) return null;
  const [produkter, handelser, kedja] = await Promise.all([listClubProducts({ bolag, designId }), designHandelser(designId, bolag), versionskedja(designId, bolag).catch(() => [])]);
  const ids = produkter.map((p) => p.id);
  const [scener, plagg] = await Promise.all([scenePhotos(ids), garmentPhotos(ids)]);
  // Modellen som gjorde varje AI-bild står på bildens rad (också för bilder som gjordes innan händelseloggen fanns).
  const modeller = new Map(
    (await query<{ k: string; model: string }>("SELECT 'miljo:' || club_product_id AS k, model FROM poc_scene_photos WHERE club_product_id = ANY($1) UNION ALL SELECT 'plagg:' || club_product_id, model FROM poc_garment_photos WHERE club_product_id = ANY($1)", [ids])).map((r) => [r.k, r.model]),
  );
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
  innehall.push("design.json – designen, källan och versionerna.", "produkter.json – klubbprodukterna med specifikationen (plagg, färg, tryckets yta, storlek och plats).", "handelser.json, handelser.csv – händelseloggen: vem, vad och när, med AI-funktion och modell.");

  let filer = 0;
  for (const p of produkter) {
    const mapp = `produkter/${slug(p.clubId)}/${slug(p.title)}-${p.id.slice(-6)}`;
    const spec = readSpec(p.spec);
    if (spec?.kind === "plagg" && filer < MAX_FILER) {
      const base = baseById(spec.product.baseId);
      try {
        if (base && isNwgBase(base)) {
          const u = await nwgUnderlag(spec);
          for (const f of u.filer) zip.file(`${mapp}/${f.namn}`, f.data);
          filer++;
        } else {
          const art = await garmentArt(spec, 2400);
          if (art?.svg) zip.file(`${mapp}/motiv.svg`, art.svg);
          if (art?.png) zip.file(`${mapp}/motiv.png`, art.png);
        }
      } catch (e) {
        zip.file(`${mapp}/fel.txt`, `Filerna gick inte att göra: ${e instanceof Error ? e.message : e}\n`);
      }
    }
    for (const [url, namn, funktion, slag] of [
      [scener.get(p.id), "ai-bild-i-miljo.jpg", "AI-bild i miljö", "miljo"],
      [plagg.get(p.id), "ai-bild-plagget.jpg", "AI-bild av plagget", "plagg"],
    ] as const) {
      if (!url) continue;
      // Märkt som när den laddas ner: i filens uppgifter, och synligt med bolagets inställning.
      const bild = await aiBild({ designId, clubId: p.clubId, clubName: p.clubId }, url).catch(() => null);
      if (!bild) continue;
      zip.file(`${mapp}/${namn}`, bild);
      const modell = modeller.get(`${slag}:${p.id}`) ?? handelser.find((h) => h.clubProductId === p.id && h.handelse === "ai_bild" && h.ai?.funktion === funktion)?.ai?.modell;
      ai.push(`${mapp}/${namn} – ${funktion}${modell ? `, ${modell}` : ""}.`);
    }
  }
  if (produkter.length) innehall.push(`produkter/<klubb>/<produkt>/ – per produkt: tryckfilen och placeringsbilden (PDF) och produktbilden (JPG) för New Waves plagg, annars motivet (SVG och PNG)${produkter.length > MAX_FILER ? `; filerna är gjorda för de första ${MAX_FILER} av ${produkter.length} produkter` : ""}.`);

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
      "Formaten är öppna: JSON, CSV (semikolon, UTF-8), PDF, SVG, PNG och JPG.",
    ].join("\n") + "\n",
  );
  return { namn: `export-${slug(design.name)}-${new Date().toISOString().slice(0, 10)}.zip`, zip: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) };
}
