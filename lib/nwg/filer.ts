import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import sharp from "sharp";
import { CLUB_ID, CLUBS_DIR, clubVector } from "@/lib/newwave/clubRegistry";
import { baseById } from "@/lib/poc/catalog";
import { garmentArt, type GarmentSpec } from "@/lib/poc/build";
import { iBild, isNwgBase, nwgFarg, nwgHinder, nwgMockup, nwgNr, nwgTryck, type NwgTryck } from "./bas";
import { nwgFoto } from "./foto";
import { harGenomskinligBakgrund, kontrolleraTryckPdf, placeringsPdf, tryckPdf } from "./pdf";
import { nwgSnoren } from "./snoren";
import { nwgPlagg } from "./sortiment";
import type { NwgFarg, Ruta, Vinkel } from "./types";
import { motYtor } from "./ytor";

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
  /** Tryckfilen är vektor (wordmarket) eller en inbäddad bild (uppladdad fil). */
  vektor: boolean;
  /** Klubbmärket i tryckfilen: klubbens godkända vektormärke, en bild (med upplösningen i tryckstorlek) eller inget märke. */
  marke: { typ: "vektor" } | { typ: "bild"; dpi: number } | null;
  /**
   * Ett fingeravtryck av det som trycks: motivet (bild och vektor) och tryckets mått och plats. PDF-filerna får en ny
   * tidsstämpel vid varje bygge och går inte att jämföra byte för byte; det här ändras bara när innehållet ändras.
   */
  motiv: string;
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

/**
 * Ökas när produktbilden eller placeringsbilden ritas på ett nytt sätt (t.ex. fotona i sRGB): stilar som redan
 * laddats upp räknas då som ändrade och laddas upp igen.
 */
const BILD_VERSION = 2;

/** Under så här många punkter per tum blir ett märke suddigt i tryck. */
const MIN_DPI = 100;
const MARKE = /<image href="data:image\/png;base64,([A-Za-z0-9+/=]+)"([^>]*)\/>/;

/** Klubbens godkända vektormärke ur registret, beskuret till själva märket – eller null om klubben inte har något. */
async function vektormarke(clubId: string): Promise<string | null> {
  if (!CLUB_ID.test(clubId) || (await clubVector(clubId).catch(() => null))?.k !== "godkand") return null;
  const packed = await readFile(path.join(CLUBS_DIR, "vektorer", `${clubId}.svg.gz`)).catch(() => null);
  const raw = packed ? gunzipSync(packed) : await readFile(path.join(process.cwd(), ".data", "newwave", "clubs", "logos-hd", `${clubId}.vektor.svg`)).catch(() => null);
  if (!raw) return null;
  const svg = raw.toString("utf8");
  try {
    // Märket i wordmarket är beskuret till sitt innehåll. Vektorn beskärs likadant, genom att dess viewBox flyttas in.
    const full = await sharp(raw).metadata();
    const { info } = await sharp(raw).trim().toBuffer({ resolveWithObject: true });
    const vb = /viewBox="([-\d.\s,]+)"/.exec(svg)?.[1].trim().split(/[\s,]+/).map(Number) ?? [0, 0, full.width ?? 0, full.height ?? 0];
    if (!full.width || !full.height || vb.length !== 4 || !(vb[2] > 0)) return svg;
    const [kx, ky] = [vb[2] / full.width, vb[3] / full.height];
    const box = [vb[0] - (info.trimOffsetLeft ?? 0) * kx, vb[1] - (info.trimOffsetTop ?? 0) * ky, info.width * kx, info.height * ky].map((v) => Math.round(v * 1000) / 1000);
    const root = /<svg\b[^>]*>/.exec(svg)?.[0];
    if (!root) return svg;
    const rensad = root.replace(/\s(?:viewBox|width|height)="[^"]*"/g, "").replace(/<svg\b/, `<svg viewBox="${box.join(" ")}"`);
    return svg.replace(root, rensad);
  } catch {
    return svg;
  }
}

/**
 * Wordmarkets SVG med klubbmärket så skarpt som det går: klubbens godkända vektormärke i stället för bilden, när klubben
 * har ett. Annars står bilden kvar, och dess upplösning i tryckstorlek räknas ut (`breddMm` är hela tryckets bredd).
 */
async function skarptMarke(svg: string, clubId: string, breddMm: number): Promise<{ svg: string; marke: NwgUnderlag["marke"] }> {
  const m = MARKE.exec(svg);
  if (!m) return { svg, marke: null };
  const vektor = await vektormarke(clubId);
  if (vektor) return { svg: svg.replace(m[0], `<image href="data:image/svg+xml;base64,${Buffer.from(vektor).toString("base64")}"${m[2]}/>`), marke: { typ: "vektor" } };
  // Bildens bredd i tryck: dess andel av SVG:ns bredd gånger tryckets bredd.
  const bildBredd = Number(/\swidth="([\d.]+)"/.exec(m[2])?.[1]);
  const helBredd = Number(/viewBox="[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)/.exec(svg)?.[1]);
  const px = (await sharp(Buffer.from(m[1], "base64")).metadata().catch(() => null))?.width;
  const mm = bildBredd > 0 && helBredd > 0 ? (bildBredd / helBredd) * breddMm : 0;
  return { svg, marke: px && mm > 0 ? { typ: "bild", dpi: Math.round(px / (mm / 25.4)) } : { typ: "bild", dpi: 0 } };
}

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

  // Tryckfilen: vektor när motivet är ett wordmark. Stämmer vektorns proportioner inte med bilden används bilden.
  let pdf: Buffer;
  let vektor = Boolean(art.svg);
  const skarp = art.svg ? await skarptMarke(art.svg, spec.club.id, tryck.breddMm) : null;
  let marke = skarp?.marke ?? null;
  try {
    pdf = await tryckPdf({ ...(skarp ? { svg: skarp.svg } : { png: art.png }), breddMm: tryck.breddMm, hojdMm: tryck.hojdMm });
  } catch (e) {
    if (!art.svg) throw e;
    vektor = false;
    marke = null;
    pdf = await tryckPdf({ png: art.png, breddMm: tryck.breddMm, hojdMm: tryck.hojdMm });
  }
  if (marke?.typ === "bild" && marke.dpi < MIN_DPI) problem.push(`Klubbmärket i trycket är en bild i låg upplösning (${marke.dpi} dpi) – klubben saknar godkänt vektormärke`);
  const matt = kontrolleraTryckPdf(pdf, tryck.breddMm, tryck.hojdMm);
  problem.push(...matt.problem);
  if (!(await harGenomskinligBakgrund({ png: art.png }))) problem.push("Motivet har ingen genomskinlig bakgrund");

  // Platsen: ytan ska vara granskad och trycket får inte röra ett hinder.
  if (tryck.zon.granskad?.godkand === false) problem.push(`Ytan ${tryck.zon.yta.toLowerCase()} är stoppad i bildgranskningen: ${tryck.zon.granskad.motivering}`);
  if (tryck.zon.vy === "fram") {
    // Över ett brösttryck på en hoodie hänger snörena: plagget trycks med dem undanlagda, så de är inget hinder där.
    const hit = nwgHinder(nr).filter((h) => korsar(tryck.ruta, h) && !(tryck.zon.snorenOvanpa && h.vad === "snöre"));
    if (hit.length) problem.push(`Trycket ligger över ${[...new Set(hit.map((h) => h.vad))].join(", ")}`);
    // Snörena läggs tillbaka ovanpå trycket i bilden – det går bara där de är uppletade i just det här fotot.
    if (tryck.zon.snorenOvanpa && !nwgSnoren(nr, farg.kod)) problem.push(`Snörena är inte uppletade i fotot för ${farg.namn}, så bilden kan inte visa dem ovanpå trycket`);
  }

  // Placeringsbilden på plaggets eget foto i rätt färg och vinkel.
  const vy = farg.bilder[tryck.zon.vy] ? tryck.zon.vy : "fram";
  const bild = farg.bilder[vy]!;
  const foto = await nwgFoto(nr, farg.kod, vy);
  if (!foto) throw new Error(`Fotot för ${nr} i ${farg.namn} gick inte att hämta`);
  if (vy !== tryck.zon.vy) problem.push(`Fotot ${tryck.zon.vy === "bak" ? "bakifrån" : "från sidan"} saknas i ${farg.namn}: placeringsbilden visar framsidan`);
  // New Waves egna ytor i just det här fotot: inget tryck över en yta som inte går att trycka på, eller utanför en gräns.
  else for (const nej of motYtor(bild.ytor, iBild(tryck.ruta, bild.ruta))) problem.push(`Trycket ${nej} i ${farg.namn}`);
  const visning = await sharp(art.png).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const placering = await placeringsPdf({
    foto,
    tryck: visning,
    ruta: iBild(tryck.ruta, bild.ruta),
    breddCm: cm(tryck.breddMm),
    hojdCm: cm(tryck.hojdMm),
    rubrik: `${spec.club.name} · ${plagg.namn} · ${farg.namn}`,
    rader: [`Yta: ${tryck.zon.yta.toLowerCase()}`, `Plagg: ${nr}, färg ${farg.kod} ${farg.namn}`, `Tryckfil: ${slug}-tryck.pdf, ${cm(tryck.breddMm).toLocaleString("sv-SE")} × ${cm(tryck.hojdMm).toLocaleString("sv-SE")} cm`],
    // Från sidan (ärmen) finns ingen mittlinje att mäta från: där anges bara avståndet från plaggets överkant.
    avstand: { franOverkantCm: tryck.franOverkantCm, ...(vy === "fram" || vy === "bak" ? { franMittenCm: tryck.franMittenCm } : {}) },
  });

  // Produktbilden: plagget i färgen med trycket på, i den vy där trycket sitter – och ingenting annat. New Wave och
  // Intersport får aldrig 3D-bilder eller fotografier från bildmodellen (Christophers besked 1 december 2026).
  const bilder: NwgFil[] = [];
  const mockup = await nwgMockup(base, art.png, 1600, spec.print.zone, farg.hex);
  // New Wave vill ha produktbilderna i sRGB: bilden är det, och får profilen med sig så att det inte går att ta miste.
  const produktbild = mockup ? await sharp(mockup).withIccProfile("srgb").jpeg({ quality: 92 }).toBuffer() : null;
  if (produktbild) bilder.push({ namn: `${slug}_${VY_NAMN[vy]}.jpg`, etikett: `Produktbild med trycket, ${vy === "fram" ? "framifrån" : vy === "bak" ? "bakifrån" : vy === "vanster" ? "vänster sida" : "höger sida"}`, typ: "produktbild", mime: "image/jpeg", data: produktbild });
  else problem.push("Produktbilden med trycket gick inte att rita");

  const filer: NwgFil[] = [
    { namn: `${slug}-tryck.pdf`, etikett: `Tryckfil, ${cm(tryck.breddMm).toLocaleString("sv-SE")} × ${cm(tryck.hojdMm).toLocaleString("sv-SE")} cm${vektor ? ", vektor" : ""}`, typ: "tryck", mime: "application/pdf", data: pdf },
    { namn: `${slug}-placering.pdf`, etikett: "Placeringsbild", typ: "placering", mime: "application/pdf", data: placering },
    ...bilder,
  ];
  const bytes = filer.reduce((s, f) => s + f.data.length, 0);
  if (bytes > MAX_BYTES) problem.push(`Filerna väger ${Math.round(bytes / 1e6)} MB tillsammans – New Waves gräns är 90 MB`);

  // Wordmarkets SVG är text och blir densamma vid varje bygge; en uppladdad fil jämförs som bild.
  const motiv = sha256(Buffer.from(JSON.stringify([skarp && vektor ? sha256(Buffer.from(skarp.svg)) : sha256(art.png), vektor, tryck.zon.id, tryck.breddMm, tryck.hojdMm, tryck.ruta, bild.url, BILD_VERSION])));
  return { nr, farg: { kod: farg.kod, namn: farg.namn, hex: farg.hex }, tryck, breddCm: cm(tryck.breddMm), hojdCm: cm(tryck.hojdMm), vektor, marke, motiv, filer, kontroll: { ok: problem.length === 0, problem } };
}
