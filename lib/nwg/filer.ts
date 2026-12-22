import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import sharp from "sharp";
import { VisaFel } from "@/lib/fel";
import { CLUB_ID, CLUBS_DIR, clubVector } from "@/lib/newwave/clubRegistry";
import { baseById } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { designVersion, garmentArt, type GarmentSpec } from "@/lib/poc/build";
import { markesFiler } from "@/lib/register/marke";
import { frystKlubb } from "@/lib/register/ritklubb";
import { iBild, isNwgBase, nwgData, nwgFarg, nwgHinder, nwgMockup, nwgNr, nwgTryck, type NwgTryck } from "./bas";
import { nwgFoto } from "./foto";
import { harGenomskinligBakgrund, kontrolleraTryckPdf, placeringsPdf, tryckPdf } from "./pdf";
import { nwgSnoren } from "./snoren";
import { nwgPlagg } from "./sortiment";
import { fargtext, type Tryckfarg, tryckfarger } from "./tryckfarger";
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
  /** Trycket som det trycks: motivet utan genomskinlig kant, med sin ruta på plagget och avstånden till den. */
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
  /** Tryckets färger med hex och närmaste PMS, och designens version. De står i underlaget men inte i fingeravtrycket. */
  farger: Tryckfarg[];
  version: number;
  /** Motivet som det trycks, som bild och – för ett wordmark – som redigerbar vektor. */
  bild: { png: Buffer; svg?: string };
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
const BILD_VERSION = 3;

/** På tiondelen: millimeter för tryckets mått, centimeter för avstånden – som i lib/nwg/bas.ts. */
const r1 = (v: number) => Math.round(v * 10) / 10;

/** En bildpunkt räknas som tryck när den täcker mer än så här (av 255). Svagare kantutjämning syns inte i tryck. */
const ALFA = 8;

/** Rutan runt det som syns i motivet, i andelar av bilden (0–1), och i bildpunkter. Null när bilden är tom. */
async function motivetsRuta(png: Buffer): Promise<{ x0: number; y0: number; x1: number; y1: number; px: { left: number; top: number; width: number; height: number } } | null> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H, channels: C } = info;
  let [x0, y0, x1, y1] = [W, H, -1, -1];
  for (let y = 0; y < H; y++) {
    const rad = y * W * C;
    for (let x = 0; x < W; x++)
      if (data[rad + x * C + C - 1] > ALFA) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  }
  if (x1 < 0) return null;
  // En bildpunkt till på varje sida, så att vektorns kantutjämning aldrig skärs av.
  [x0, y0, x1, y1] = [Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.min(W - 1, x1 + 1), Math.min(H - 1, y1 + 1)];
  return { x0: x0 / W, y0: y0 / H, x1: (x1 + 1) / W, y1: (y1 + 1) / H, px: { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 } };
}

/** SVG:n beskuren till rutan (i andelar av dess viewBox): viewBox flyttas in och sidans mått följer med. */
function beskarSvg(svg: string, r: { x0: number; y0: number; x1: number; y1: number }): string {
  const rot = /<svg\b[^>]*>/.exec(svg)?.[0];
  const vb = rot ? /viewBox="([^"]+)"/.exec(rot)?.[1].trim().split(/[\s,]+/).map(Number) : undefined;
  if (!rot || !vb || vb.length !== 4 || vb.some((v) => !Number.isFinite(v))) throw new VisaFel("Motivets SVG saknar viewBox och går inte att beskära");
  const [vx, vy, vw, vh] = vb;
  const ny = [vx + r.x0 * vw, vy + r.y0 * vh, (r.x1 - r.x0) * vw, (r.y1 - r.y0) * vh].map((v) => Math.round(v * 1000) / 1000);
  return svg.replace(rot, rot.replace(/\s(?:viewBox|width|height)="[^"]*"/g, "").replace(/<svg\b/, `<svg viewBox="${ny.join(" ")}" width="${ny[2]}" height="${ny[3]}"`));
}

/** Under så här många punkter per tum blir ett märke suddigt i tryck. */
const MIN_DPI = 100;
const MARKE = /<image href="data:image\/png;base64,([A-Za-z0-9+/=]+)"([^>]*)\/>/;

/**
 * Klubbens godkända vektormärke, beskuret till själva märket – eller null om klubben inte har något: märket som sparades
 * med produkten (klubbregistret, lib/register/marke.ts), annars registrets.
 */
export async function vektormarke(clubId: string, profil?: string): Promise<string | null> {
  const egen = profil ? await frystKlubb(clubId, profil) : null;
  // Vektorn är redan ramad tätt kring formerna, som bilden av den i wordmarket.
  if (egen?.marke) return (await markesFiler(clubId, egen.marke))?.svg ?? null;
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
async function skarptMarke(svg: string, clubId: string, breddMm: number, profil?: string): Promise<{ svg: string; marke: NwgUnderlag["marke"] }> {
  const m = MARKE.exec(svg);
  if (!m) return { svg, marke: null };
  const vektor = await vektormarke(clubId, profil);
  if (vektor) return { svg: svg.replace(m[0], `<image href="data:image/svg+xml;base64,${Buffer.from(vektor).toString("base64")}"${m[2]}/>`), marke: { typ: "vektor" } };
  // Bildens bredd i tryck: dess andel av SVG:ns bredd gånger tryckets bredd.
  const bildBredd = Number(/\swidth="([\d.]+)"/.exec(m[2])?.[1]);
  const helBredd = Number(/viewBox="[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)/.exec(svg)?.[1]);
  const px = (await sharp(Buffer.from(m[1], "base64")).metadata().catch(() => null))?.width;
  const mm = bildBredd > 0 && helBredd > 0 ? (bildBredd / helBredd) * breddMm : 0;
  return { svg, marke: px && mm > 0 ? { typ: "bild", dpi: Math.round(px / (mm / 25.4)) } : { typ: "bild", dpi: 0 } };
}

/**
 * Platsens kontroll: ytan ska vara godkänd i bildgranskningen, trycket får inte röra ett hinder (knappslå, ficka,
 * snören där de inte är undanlagda), och inte ligga över New Waves egna ytor i fotot där det inte går att trycka.
 * Samma kontroll för tryckfilerna och för justeringen av ett tryck (krav 3.3). `havd`: en person har hävt
 * bildgranskarens stopp; hindren och New Waves egna ytor gäller ändå.
 */
export function kontrolleraPlats(nr: string, farg: NwgFarg, tryck: NwgTryck, havd = false): string[] {
  const problem: string[] = [];
  if (!havd && tryck.zon.granskad?.godkand === false) problem.push(`Ytan ${tryck.zon.yta.toLowerCase()} är stoppad i bildgranskningen: ${tryck.zon.granskad.motivering}`);
  if (tryck.zon.vy === "fram") {
    // Över ett brösttryck på en hoodie hänger snörena: plagget trycks med dem undanlagda, så de är inget hinder där.
    const hit = nwgHinder(nr).filter((h) => korsar(tryck.ruta, h) && !(tryck.zon.snorenOvanpa && h.vad === "snöre"));
    if (hit.length) problem.push(`Trycket ligger över ${[...new Set(hit.map((h) => h.vad))].join(", ")}`);
    // Snörena läggs tillbaka ovanpå trycket i bilden – det går bara där de är uppletade i just det här fotot.
    if (tryck.zon.snorenOvanpa && !nwgSnoren(nr, farg.kod)) problem.push(`Snörena är inte uppletade i fotot för ${farg.namn}, så bilden kan inte visa dem ovanpå trycket`);
  }
  // New Waves egna ytor i just det här fotot: inget tryck över en yta som inte går att trycka på, eller utanför en gräns.
  const bild = farg.bilder[tryck.zon.vy];
  if (bild) for (const nej of motYtor(bild.ytor, iBild(tryck.ruta, bild.ruta))) problem.push(`Trycket ${nej} i ${farg.namn}`);
  return problem;
}

/**
 * Trycket som det trycks: ytan och storleken räknas på hela motivet, så att trycket sitter och är lika stort som på
 * produktbilden, och tryckfilen är bara det som syns – motivet utan den genomskinliga kanten runt det. Sidans mått,
 * måtten i placeringsbilden och avståndet till plaggets överkant gäller då motivet självt (Robins besked 4 december 2026).
 */
async function tryckAvMotiv(nr: string, spec: GarmentSpec, png: Buffer) {
  const meta = await sharp(png).metadata();
  const yta = nwgTryck(nr, spec.print.zone, (meta.width || 1) / (meta.height || 1), spec.print.justering);
  const plaggData = nwgData(nr);
  if (!yta || !plaggData?.breddCm || !plaggData.hojdCm) throw new VisaFel(`Plagget ${nr} har ingen tryckyta`);
  const syns = await motivetsRuta(png);
  if (!syns) throw new VisaFel(`Motivet för ${spec.club.name} är tomt`);
  const ruta = { x: yta.ruta.x + syns.x0 * yta.ruta.w, y: yta.ruta.y + syns.y0 * yta.ruta.h, w: (syns.x1 - syns.x0) * yta.ruta.w, h: (syns.y1 - syns.y0) * yta.ruta.h };
  const tryck: NwgTryck = {
    zon: yta.zon,
    breddMm: r1((syns.x1 - syns.x0) * yta.breddMm),
    hojdMm: r1((syns.y1 - syns.y0) * yta.hojdMm),
    ruta,
    franOverkantCm: r1(ruta.y * plaggData.hojdCm),
    franMittenCm: r1((ruta.x + ruta.w / 2 - 0.5) * plaggData.breddCm),
  };
  return { yta, syns, tryck };
}

/**
 * Platsen för en klubbprodukt med (eller utan) justering, utan att filerna byggs: tryckets mått och avstånd som i
 * tryckfilen och placeringsbilden, och platsens kontroll (krav 3.3). Kastar som `nwgUnderlag`.
 */
export async function nwgPlats(spec: GarmentSpec): Promise<{ tryck: NwgTryck; problem: string[] }> {
  const base = baseById(spec.product.baseId);
  if (!base || !isNwgBase(base)) throw new VisaFel(`${spec.product.name} är inte ett av New Waves blankplagg`);
  const nr = nwgNr(base.id);
  const farg = nwgFarg(nr, spec.product.garment);
  if (!farg) throw new VisaFel(`Färgen ${spec.product.garment} finns inte i New Waves sortiment`);
  const art = await garmentArt(spec, 1200);
  if (!art) throw new VisaFel(`Motivet för ${spec.club.name} gick inte att rita`);
  const { tryck } = await tryckAvMotiv(nr, spec, art.png);
  return { tryck, problem: kontrolleraPlats(nr, farg, tryck, Boolean(spec.review?.havd)) };
}

/** Underlaget för klubbprodukten. Kastar ett fel på svenska om plagget, färgen eller motivet inte går att ta fram. */
export async function nwgUnderlag(spec: GarmentSpec): Promise<NwgUnderlag> {
  const base = baseById(spec.product.baseId);
  if (!base || !isNwgBase(base)) throw new VisaFel(`${spec.product.name} är inte ett av New Waves blankplagg`);
  const nr = nwgNr(base.id);
  const plagg = nwgPlagg(nr);
  const farg: NwgFarg | undefined = nwgFarg(nr, spec.product.garment);
  if (!plagg || !farg) throw new VisaFel(`Plagget ${nr} eller färgen ${spec.product.garment} finns inte i New Waves sortiment`);
  const art = await garmentArt(spec);
  if (!art) throw new VisaFel(`Motivet för ${spec.club.name} gick inte att rita`);
  const { yta, syns, tryck } = await tryckAvMotiv(nr, spec, art.png);
  const motivPng = await sharp(art.png).extract(syns.px).png().toBuffer();

  const [farger, version] = await Promise.all([tryckfarger(motivPng, art.svg), designVersion(spec.design.id)]);

  const problem: string[] = [];
  const slug = `${spec.club.id}-${nr}-${farg.kod}`;

  // Tryckfilen: vektor när motivet är ett wordmark. Stämmer vektorns proportioner inte med bilden används bilden.
  let pdf: Buffer;
  let vektor = Boolean(art.svg);
  // Märkets upplösning räknas på hela motivet, innan det beskärs.
  const skarp = art.svg ? await skarptMarke(art.svg, spec.club.id, yta.breddMm, spec.profil) : null;
  let marke = skarp?.marke ?? null;
  try {
    pdf = await tryckPdf({ ...(skarp ? { svg: beskarSvg(skarp.svg, syns) } : { png: motivPng }), breddMm: tryck.breddMm, hojdMm: tryck.hojdMm });
  } catch (e) {
    if (!art.svg) throw e;
    vektor = false;
    marke = null;
    pdf = await tryckPdf({ png: motivPng, breddMm: tryck.breddMm, hojdMm: tryck.hojdMm });
  }
  if (marke?.typ === "bild" && marke.dpi < MIN_DPI) problem.push(`Klubbmärket i trycket är en bild i låg upplösning (${marke.dpi} dpi) – klubben saknar godkänt vektormärke`);
  const matt = kontrolleraTryckPdf(pdf, tryck.breddMm, tryck.hojdMm);
  problem.push(...matt.problem);
  if (!(await harGenomskinligBakgrund({ png: art.png }))) problem.push("Motivet har ingen genomskinlig bakgrund");

  // Platsen: ytan ska vara granskad och trycket får inte röra ett hinder eller New Waves egna ytor i fotot.
  problem.push(...kontrolleraPlats(nr, farg, tryck, Boolean(spec.review?.havd)));

  // Placeringsbilden på plaggets eget foto i rätt färg och vinkel.
  const vy = farg.bilder[tryck.zon.vy] ? tryck.zon.vy : "fram";
  const bild = farg.bilder[vy]!;
  const foto = await nwgFoto(nr, farg.kod, vy);
  if (!foto) throw new VisaFel(`Fotot för ${nr} i ${farg.namn} gick inte att hämta`);
  if (vy !== tryck.zon.vy) problem.push(`Fotot ${tryck.zon.vy === "bak" ? "bakifrån" : "från sidan"} saknas i ${farg.namn}: placeringsbilden visar framsidan`);
  const visning = await sharp(motivPng).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const placering = await placeringsPdf({
    foto,
    tryck: visning,
    ruta: iBild(tryck.ruta, bild.ruta),
    breddCm: cm(tryck.breddMm),
    hojdCm: cm(tryck.hojdMm),
    rubrik: `${spec.club.name} · ${plagg.namn} · ${farg.namn}`,
    rader: [`Yta: ${tryck.zon.yta.toLowerCase()}`, `Plagg: ${nr}, färg ${farg.kod} ${farg.namn}`, `Tryckfil: ${slug}-tryck.pdf, ${cm(tryck.breddMm).toLocaleString("sv-SE")} × ${cm(tryck.hojdMm).toLocaleString("sv-SE")} cm`, `Design: ${spec.design.name}, version ${version}`, ...(farger.length ? [`Färger: ${fargtext(farger)}`] : [])],
    // Från sidan (ärmen) finns ingen mittlinje att mäta från: där anges bara avståndet från plaggets överkant.
    avstand: { franOverkantCm: tryck.franOverkantCm, ...(vy === "fram" || vy === "bak" ? { franMittenCm: tryck.franMittenCm } : {}) },
  });

  // Produktbilden: plagget i färgen med trycket på, i den vy där trycket sitter – och ingenting annat. New Wave och
  // Intersport får aldrig 3D-bilder eller fotografier från bildmodellen (Christophers besked 1 december 2026).
  const bilder: NwgFil[] = [];
  const mockup = await nwgMockup(base, art.png, 1600, spec.print.zone, farg.hex, spec.print.justering);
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
  const motiv = sha256(Buffer.from(JSON.stringify([skarp && vektor ? sha256(Buffer.from(skarp.svg)) : sha256(art.png), vektor, tryck.zon.id, tryck.breddMm, tryck.hojdMm, tryck.ruta, syns.px, bild.url, BILD_VERSION])));
  return { nr, farg: { kod: farg.kod, namn: farg.namn, hex: farg.hex }, tryck, breddCm: cm(tryck.breddMm), hojdCm: cm(tryck.hojdMm), vektor, marke, motiv, farger, version, bild: { png: motivPng, ...(skarp && vektor ? { svg: beskarSvg(skarp.svg, syns) } : {}) }, filer, kontroll: { ok: problem.length === 0, problem } };
}
