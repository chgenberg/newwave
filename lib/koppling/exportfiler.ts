import { isNwgBase } from "@/lib/nwg/bas";
import { nwgUnderlag } from "@/lib/nwg/filer";
import { egenProduktbild, garmentArt, produktionsfiler, readSpec, scarfPreview } from "@/lib/poc/build";
import { baseById } from "@/lib/poc/catalog";
import { aiBild, garmentPhotos, scenePhotos } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import type { ClubProduct } from "@/lib/poc/types";

/**
 * En produkts filer i öppna format, för exporten (krav 8.5): motivet som redigerbar SVG och PNG, tryckfilen,
 * placeringsbilden och produktbilden för ett plagg eller en egen produkt, stickfilen med korrektur för en halsduk, och
 * AI-bilderna med märkningen kvar i filen. Samma filer i exporten av en design och av hela bolaget.
 */

export type Exportfil = { namn: string; data: Buffer };

export const slug = (s: string, max = 50) =>
  s
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, max) || "x";

export type AiBilder = { scener: Map<string, string>; plagg: Map<string, string>; modeller: Map<string, string> };

/** AI-bilderna till produkterna, och modellen som gjorde varje (den står på bildens rad). */
export async function aiBilder(ids: string[]): Promise<AiBilder> {
  const [scener, plagg] = await Promise.all([scenePhotos(ids), garmentPhotos(ids)]);
  const rader = await query<{ k: string; model: string }>(
    "SELECT 'miljo:' || club_product_id AS k, model FROM poc_scene_photos WHERE club_product_id = ANY($1) UNION ALL SELECT 'plagg:' || club_product_id, model FROM poc_garment_photos WHERE club_product_id = ANY($1)",
    [ids],
  );
  return { scener, plagg, modeller: new Map(rader.map((r) => [r.k, r.model])) };
}

/** Produktens filer. `fel` säger varför filerna inte gick att göra; AI-bilderna kommer med ändå. */
export async function produktfiler(p: ClubProduct, bilder: AiBilder, datum: string): Promise<{ filer: Exportfil[]; ai: string[]; fel: string | null }> {
  const filer: Exportfil[] = [];
  const ai: string[] = [];
  let fel: string | null = null;
  const spec = readSpec(p.spec);
  try {
    if (spec?.kind === "plagg") {
      const base = baseById(spec.product.baseId);
      if (base && isNwgBase(base)) {
        const u = await nwgUnderlag(spec);
        filer.push({ namn: "motiv.png", data: u.bild.png }, ...(u.bild.svg ? [{ namn: "motiv.svg", data: Buffer.from(u.bild.svg) }] : []), ...u.filer.map((f) => ({ namn: f.namn, data: f.data })));
      } else {
        const art = await garmentArt(spec, 2400);
        if (art) filer.push({ namn: "motiv.png", data: art.png }, ...(art.svg ? [{ namn: "motiv.svg", data: Buffer.from(art.svg) }] : []));
        filer.push(...(await produktionsfiler(spec, datum)).map((f) => ({ namn: `${spec.print.egen ? "produktion" : "tryck"}/${f.name}`, data: f.data })));
        const bild = spec.print.egen ? await egenProduktbild(spec, 1600) : null;
        if (bild) filer.push({ namn: "produktbild.jpg", data: bild });
      }
    } else if (spec) {
      filer.push(...(await produktionsfiler(spec, datum)).map((f) => ({ namn: `stickfil/${f.name}`, data: f.data })));
      const bild = await scarfPreview(spec, 1200);
      if (bild) filer.push({ namn: "produktbild.jpg", data: bild });
    } else fel = "Specifikationen saknas";
  } catch (e) {
    fel = e instanceof Error ? e.message : String(e);
  }
  for (const [url, namn, funktion, slag] of [
    [bilder.scener.get(p.id), "ai-bild-i-miljo.jpg", "AI-bild i miljö", "miljo"],
    [bilder.plagg.get(p.id), "ai-bild-plagget.jpg", "AI-bild av plagget", "plagg"],
  ] as const) {
    // Märkt som när den laddas ner: i filens uppgifter, och synligt med bolagets inställning.
    const bild = url ? await aiBild({ designId: p.designId, clubId: p.clubId, clubName: p.clubId }, url).catch(() => null) : null;
    if (!bild) continue;
    filer.push({ namn, data: bild });
    const modell = bilder.modeller.get(`${slag}:${p.id}`);
    ai.push(`${namn} – ${funktion}${modell ? `, ${modell}` : ""}`);
  }
  return { filer, ai, fel };
}
