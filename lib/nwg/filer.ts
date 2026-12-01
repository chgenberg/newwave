import { createHash } from "node:crypto";
import sharp from "sharp";
import { baseById } from "@/lib/poc/catalog";
import { garmentArt, type GarmentSpec } from "@/lib/poc/build";
import { iBild, isNwgBase, nwgFarg, nwgHinder, nwgMockup, nwgNr, nwgTryck, type NwgTryck } from "./bas";
import { nwgFoto, nwgFotoKvadrat } from "./foto";
import { harGenomskinligBakgrund, kontrolleraTryckPdf, placeringsPdf, tryckPdf } from "./pdf";
import { nwgPlagg } from "./sortiment";
import type { NwgFarg, Ruta, Vinkel } from "./types";

/**
 * Underlaget till New Wave för en klubbprodukt på ett av deras blankplagg: tryckfilen (PDF, sidan är trycket i skala
 * 1:1, utan bakgrund), placeringsbilden (PDF) och produktbilderna. Allt ritas ur klubbproduktens specifikation och ur
 * `nwgTryck`, samma mått och plats som mockupen visar – och kontrolleras här innan något får skickas.
 */

export type NwgFil = { namn: string; etikett: string; typ: "tryck" | "placering" | "produktbild"; mime: string; data: Buffer };

export type NwgUnderlag = {
  nr: string;
  farg: { kod: string; namn: string; hex: string };
  tryck: NwgTryck;
  /** Tryckfilens mått i cm, som de skickas med filen. */
  breddCm: number;
  hojdCm: number;
  /** Tryckfilen är vektor (ordmallen) eller en inbäddad bild (uppladdad fil). */
  vektor: boolean;
  filer: NwgFil[];
  kontroll: { ok: boolean; problem: string[] };
};

/** Högst så mycket får filerna i ett anrop väga tillsammans (New Waves gräns är 90 MB). */
const MAX_BYTES = 85 * 1024 * 1024;
const korsar = (a: Ruta, b: Ruta) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
/** Millimeter → cm med två decimaler: måtten som skickas med filen är exakt sidans. */
const cm = (mm: number) => Math.round(mm * 10) / 100;
const VY_NAMN: Record<Vinkel, string> = { fram: "front", bak: "back", vanster: "left", hoger: "right" };

export const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Underlaget för klubbprodukten. Kastar ett fel på svenska om plagget, färgen eller motivet inte går att ta fram. */
export async function nwgUnderlag(spec: GarmentSpec): Promise<NwgUnderlag> {
  const base = baseById(spec.product.baseId);
  if (!base || !isNwgBase(base)) throw new Error(`${spec.product.name} är inte ett av New Waves blankplagg`);
  const nr = nwgNr(base.id);
  const plagg = nwgPlagg(nr);
  const farg: NwgFarg | undefined = nwgFarg(nr, spec.product.garment);
  if (!plagg || !farg) throw new Error(`Plagget ${nr} eller färgen ${spec.product.garment} finns inte i New Waves sortiment`);
  const art = await garmentArt(spec);
  if (!art) throw new Error(`Motivet för ${spec.club.name} gick inte att rita`);
  const meta = await sharp(art.png).metadata();
  const tryck = nwgTryck(nr, spec.print.zone, (meta.width || 1) / (meta.height || 1));
  if (!tryck) throw new Error(`Plagget ${nr} har ingen tryckyta`);

  const problem: string[] = [];
  const slug = `${spec.club.id}-${nr}-${farg.kod}`;

  // Tryckfilen: vektor när motivet är en ordmall. Stämmer vektorns proportioner inte med bilden används bilden.
  let pdf: Buffer;
  let vektor = Boolean(art.svg);
  try {
    pdf = await tryckPdf({ ...(art.svg ? { svg: art.svg } : { png: art.png }), breddMm: tryck.breddMm, hojdMm: tryck.hojdMm });
  } catch (e) {
    if (!art.svg) throw e;
    vektor = false;
    pdf = await tryckPdf({ png: art.png, breddMm: tryck.breddMm, hojdMm: tryck.hojdMm });
  }
  const matt = kontrolleraTryckPdf(pdf, tryck.breddMm, tryck.hojdMm);
  problem.push(...matt.problem);
  if (!(await harGenomskinligBakgrund({ png: art.png }))) problem.push("Motivet har ingen genomskinlig bakgrund");

  // Platsen: ytan ska vara granskad och trycket får inte röra ett hinder.
  if (tryck.zon.granskad?.godkand === false) problem.push(`Ytan ${tryck.zon.yta.toLowerCase()} är stoppad i bildgranskningen: ${tryck.zon.granskad.motivering}`);
  if (tryck.zon.vy === "fram") {
    const hit = nwgHinder(nr).filter((h) => korsar(tryck.ruta, h));
    if (hit.length) problem.push(`Trycket ligger över ${[...new Set(hit.map((h) => h.vad))].join(", ")}`);
  }

  // Placeringsbilden på plaggets eget foto i rätt färg och vinkel.
  const vy = farg.bilder[tryck.zon.vy] ? tryck.zon.vy : "fram";
  const bild = farg.bilder[vy]!;
  const foto = await nwgFoto(nr, farg.kod, vy);
  if (!foto) throw new Error(`Fotot för ${nr} i ${farg.namn} gick inte att hämta`);
  if (vy !== tryck.zon.vy) problem.push(`Fotot ${tryck.zon.vy === "bak" ? "bakifrån" : "från sidan"} saknas i ${farg.namn}: placeringsbilden visar framsidan`);
  const visning = await sharp(art.png).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const placering = await placeringsPdf({
    foto,
    tryck: visning,
    ruta: iBild(tryck.ruta, bild.ruta),
    breddCm: cm(tryck.breddMm),
    hojdCm: cm(tryck.hojdMm),
    rubrik: `${spec.club.name} · ${plagg.namn} · ${farg.namn}`,
    rader: [`Yta: ${tryck.zon.yta.toLowerCase()}`, `Plagg: ${nr}, färg ${farg.kod} ${farg.namn}`, `Tryckfil: ${slug}-tryck.pdf, ${cm(tryck.breddMm).toLocaleString("sv-SE")} × ${cm(tryck.hojdMm).toLocaleString("sv-SE")} cm`],
    avstand: { franOverkantCm: tryck.franOverkantCm, franMittenCm: tryck.franMittenCm },
  });

  // Produktbilderna: plagget i färgen från varje sida, med trycket på den sida där det sitter.
  const bilder: NwgFil[] = [];
  for (const v of ["fram", "bak", "vanster", "hoger"] as Vinkel[]) {
    if (!farg.bilder[v]) continue;
    const data = v === tryck.zon.vy ? await nwgMockup(base, art.png, 1600, spec.print.zone, farg.hex) : (await nwgFotoKvadrat(nr, farg.kod, v, 1600))?.data;
    if (data) bilder.push({ namn: `${slug}_${VY_NAMN[v]}.jpg`, etikett: `Produktbild, ${v === "fram" ? "framifrån" : v === "bak" ? "bakifrån" : v === "vanster" ? "vänster sida" : "höger sida"}`, typ: "produktbild", mime: "image/jpeg", data });
  }
  if (!bilder.some((b) => b.namn.endsWith("_front.jpg"))) problem.push("Produktbilden framifrån saknas");

  const filer: NwgFil[] = [
    { namn: `${slug}-tryck.pdf`, etikett: `Tryckfil, ${cm(tryck.breddMm).toLocaleString("sv-SE")} × ${cm(tryck.hojdMm).toLocaleString("sv-SE")} cm${vektor ? ", vektor" : ""}`, typ: "tryck", mime: "application/pdf", data: pdf },
    { namn: `${slug}-placering.pdf`, etikett: "Placeringsbild", typ: "placering", mime: "application/pdf", data: placering },
    ...bilder,
  ];
  const bytes = filer.reduce((s, f) => s + f.data.length, 0);
  if (bytes > MAX_BYTES) problem.push(`Filerna väger ${Math.round(bytes / 1e6)} MB tillsammans – New Waves gräns är 90 MB`);

  return { nr, farg: { kod: farg.kod, namn: farg.namn, hex: farg.hex }, tryck, breddCm: cm(tryck.breddMm), hojdCm: cm(tryck.hojdMm), vektor, filer, kontroll: { ok: problem.length === 0, problem } };
}
