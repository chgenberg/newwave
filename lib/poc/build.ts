import { VisaFel } from "@/lib/fel";
import { type Justering, justeringParam } from "@/lib/tryck/justering";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { CLUBS } from "@/lib/club";
import { readAsset } from "@/lib/newwave/asset";
import { isSoft, type NwProduct, printOf } from "@/lib/newwave/catalog";
import { registryAsset } from "@/lib/newwave/clubAssets";
import { type ClubItem, CLUBS_DIR, queryClubs } from "@/lib/newwave/clubRegistry";
import { medAi } from "@/lib/ai/logg";
import { avvisade, godkandaProfiler, loggaAdress, profilensLogga, vantande } from "@/lib/register/profil";
import { aktuellKlubb, fryst, frystKlubb, type RitKlubb, ritklubb } from "@/lib/register/ritklubb";
import { designensDelar } from "@/lib/delar/lagring";
import { iMallensRam } from "@/lib/delar/ram";
import { type Delar, delarParam, delTexter, medDelar, type Uppsattning } from "@/lib/delar/regler";
import { klubbensTypsnitt, medTypsnitt, typsnittParam, type TypsnittVal } from "@/lib/register/typsnitt";
import type { Typ } from "@/lib/register/typer";
import { wordmarkSpec } from "@/lib/newwave/clubShop";
import { colorName } from "@/lib/newwave/colors";
import { fitPlacement, METHOD_INFO, type Method, zoneLabel, zonesFor } from "@/lib/newwave/marking";
import { fileSlug, isDarkHex, type MadeJob, makeJob } from "@/lib/newwave/printFiles";
import { MOCKUP_VERSION, printFit, printOnPhoto } from "@/lib/newwave/printSurface";
import { htmlToPdf } from "@/lib/pdf";
import { lasRegelParam, regelParam } from "@/lib/egna/adress";
import { egenAvBas, egenYta, giltigtYtval, TEKNIKENS_METOD } from "@/lib/egna/bas";
import { egnaFiler } from "@/lib/egna/filer";
import { egenMedSku, isEgenBase, lasBasId, regelFor } from "@/lib/egna/lager";
import { egenMockup } from "@/lib/egna/mockup";
import { bedom, type Bedomning, type Kallor, motivetsRam, type Underlag, underlaget } from "@/lib/egna/motiv";
import { arMarkesval, type Regel, type Teknik, TEKNIK_NAMN, ytansId, YTVAL, type Ytval } from "@/lib/egna/typer";
import { isNwgBase, nwgHexNu, nwgMockup, nwgNr } from "@/lib/nwg/bas";
import { beskedOk, nwgValjZon, VALBARA_YTOR, type ZonBesked } from "@/lib/nwg/val";
import { type FontRole, FONTS, fontFor } from "@/lib/newwave/wordmark/fonts";
import { wordmarkJob } from "@/lib/newwave/wordmark/printJob";
import { paletteFor, renderWordmark, textFill, textsFor, type WordmarkClub, wordmarkPng } from "@/lib/newwave/wordmark/render";
import type { Template, TextLayerT, TextSlot } from "@/lib/newwave/wordmark/schema";
import { SMALL_PRINT_CM, type WordmarkSpec, type WordmarkVariant, wordmarkUrl } from "@/lib/newwave/wordmark/spec";
import { findTemplate, wordmarkClub } from "@/lib/newwave/wordmark/store";
import { smallFor } from "@/lib/newwave/wordmark/templates";
import { deltaE, hexToRgb, rgbToHex, ROW_H_MM, SCARF, SCARF_TEXT, STITCH_W_MM } from "@/lib/scarf";
import { clubOf, crestColors, forKnitting, paletteOf, type ScarfClub, scarfClub } from "@/lib/scarfClub";
import { cleanText, MAX_TEXT, MAX_VARIANTS, TEXT_SOURCES, usable, type VariantChoice, variantKey, variantLabel, type VariantTexts, variantTexts } from "@/components/poc/craft/variants";
import { EDGE_MM, END_MM, type Fill, FONT_FILES, type FontKey, L_MM, mirrored, type ScarfDesign, type Section, type Stripe } from "@/lib/scarfDesign";
import { facePreview, knitDesign } from "@/lib/scarfEngine";
import { knitIdea, type KnitResult } from "@/lib/scarfFlow";
import { type Avvikelse, avvikelser, garnlistan, garnParam, type GarnVal, type Granser, iPaketet, narmast, nivanHar, type Paket, somGarner, synligast } from "@/lib/halsduk/garn";
import { iGarnerna, MARKET_SYNS, markesfarger, markesform } from "@/lib/halsduk/marke";
import { garnvalet, paketversion } from "@/lib/halsduk/paket";
import { personligText } from "@/lib/namn/regler";
import { type SparadHalsduk, stickaSparad, type StickasSom } from "@/lib/halsduk/sparad";
import { buildPackage, FAST_COLORS, inspect } from "@/lib/scarfProduction";
import type { ScarfIdea } from "@/lib/scarfRecipes";
import type { Club } from "@/lib/types";
import { baseById, baseProduct, catalogProduct, isPocBase, pocDesign, sellable } from "./catalog";
import { query } from "./db";
import { type ClubProductDraft, designensBolag, getDesign } from "./store";
import type { CatalogProduct, ClubProduct, Design, OrderLine, ProductionJob } from "./types";

/**
 * Från Crafts design till klubbarnas egna produkter, och från en order till producenternas filer.
 *
 * `clubProductDrafts` gör en design till varje vald klubbs egen: titel, pris, mockup och en `spec` med allt som
 * behövs för att bygga produktionsfilerna senare. `jobFiles` bygger filerna ur `spec` med samma kod som i dag:
 * tryckfilerna med lib/newwave/printFiles.ts och stickfilen med lib/scarfProduction.ts. Inga modellanrop – samma
 * indata ger samma filer.
 *
 * Halsduken följer designen: ett wordmark stickas med klubbens namn i mallens typografi och uppställning, en uppladdad
 * fil blir halsdukens motiv. Plaggets färg väljs per klubb efter kontrasten mot trycket, eller av Craft.
 *
 * Wordmarkets texter kan bytas per klubb i varianter (components/poc/craft/variants.ts): huvudraden och underraden
 * får t.ex. kortnamnet och orten, "AIK" + "SOLNA". Varje variant blir en egen produkt, och plagget, halsduken och
 * tryckfilerna ritas med variantens texter.
 */

// ── Klubbarna ───────────────────────────────────────────────────────────────

/** En klubb som designen görs för: ur klubbregistret, annars ur Crafts egna klubbar. */
/** `land`: klubbens land ur klubbregistret (SE, DE …), när klubben har en godkänd profil där; annars Sverige. */
export type PocClub = { id: string; name: string; colors: string[]; logo: string; county: string; municipality: string; sport: string; founded?: number; registry: boolean; land?: string; nickname?: string; /** Klubbens godkända förkortning ur klubbregistret. */ shortName?: string };

const HEX = /^#[0-9A-F]{6}$/;
const lum = (hex: string) => {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
const sameHex = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();

/** Klubbens färger, utan dubbletter, och alltid minst två: en ensam färg får vitt eller svart bredvid sig. */
export function clubColors(raw: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const h of raw ?? []) {
    const hex = h.toUpperCase();
    if (HEX.test(hex) && !out.some((o) => deltaE(o, hex) < 6)) out.push(hex);
  }
  if (!out.length) out.push("#111111");
  if (out.length < 2) out.push(isDarkHex(out[0]) ? "#FFFFFF" : "#111111");
  return out.slice(0, 5);
}

let registryCache: { at: number; byId: Promise<Map<string, ClubItem>> } | null = null;

/** Klubbregistret som en tabell på id; läses om högst en gång i minuten, och samtidiga anrop delar på läsningen. */
function registry(): Promise<Map<string, ClubItem>> {
  if (registryCache && Date.now() - registryCache.at < 60_000) return registryCache.byId;
  const byId = queryClubs({ q: "", county: "", sport: "", sort: "name", offset: 0, limit: 100_000 }).then((res) => new Map((res?.items ?? []).map((c) => [c.id, c])));
  registryCache = { at: Date.now(), byId };
  byId.catch(() => {
    if (registryCache?.byId === byId) registryCache = null;
  });
  return byId;
}

/**
 * En klubb i Crafts klubbval: id, namn, län, kommun, sport, färgerna med komma emellan, märkets version, grundandeåret
 * och "1" när klubbens märke är omritat och godkänt som vektor (det som trycks skarpt i alla storlekar).
 */
export type RegistryRow = [id: string, name: string, county: string, municipality: string, sport: string, colors: string, v: string, founded: string, vector: string, nickname: string, logo: string, typ: Typ, land: string, shortName: string, /** "1": klubbens typsnitt finns, "0": det saknas hos oss, "": klubben har inget angivet. */ typsnitt: string];

/**
 * Hela registret i kort form, för Crafts klubbval. Märket hämtas från `/api/v1/newwave/registry/<id>/logo.png?v=<v>`,
 * eller från `logo` när det är uppladdat i klubbregistret. Klubbregistrets godkända profiler (lib/register/profil.ts)
 * gäller: granskat namn, färger och smeknamn, och klubbar som lagts till för hand eller importerats. `bolag` avgör vilka
 * uppladdade typsnitt som räknas; vilka klubbar bolaget ser filtreras av den som frågar (`tillatnaKlubbar`).
 */
export async function registryClubs(bolag: string | null = null): Promise<RegistryRow[]> {
  const [profiler, nej] = await Promise.all([godkandaProfiler(), avvisade()]);
  const typsnitt = new Map<string, string>();
  for (const p of profiler.values()) if (p.typsnitt) typsnitt.set(p.id, (await klubbensTypsnitt(p.typsnitt, bolag)).val ? "1" : "0");
  const slut = (id: string): [Typ, string, string, string] => {
    const p = profiler.get(id);
    return [p?.typ ?? "klubb", p?.land ?? "SE", p?.kortnamn ?? "", typsnitt.get(id) ?? ""];
  };
  // En avvisad klubb går inte att välja någonstans. Ett eget godkänt vektormärke gäller före registrets.
  const fran = [...(await registry()).values()].filter((c) => !nej.has(c.id)).map((c): RegistryRow => {
    const p = profiler.get(c.id);
    return [c.id, p?.namn ?? c.name, c.county, c.municipality, c.sport, clubColors(p?.farger.length ? p.farger : c.colors).join(","), (Date.parse(c.at ?? "") || 0).toString(36), Number(c.founded) ? String(Number(c.founded)) : "", p?.marke || c.vector?.k === "godkand" ? "1" : "", p?.smeknamn ?? "", p ? profilensLogga(p) : "", ...slut(c.id)];
  });
  const kanda = new Set(fran.map((r) => r[0]));
  const egna = [...profiler.values()].filter((p) => !kanda.has(p.id) && p.source !== "register" && p.namn).map((p): RegistryRow => [p.id, p.namn!, "", p.ort ?? "", p.sport ?? "", clubColors(p.farger).join(","), "", "", p.marke ? "1" : "", p.smeknamn ?? "", profilensLogga(p), ...slut(p.id)]);
  return [...fran, ...egna];
}

/**
 * Klubbarna som väntar på granskning i klubbregistret, för klubbvalet: `rader` är de som inte finns bland `registryClubs`
 * än, och `lage` varför en klubb inte går att välja – "vantar" när märket är klart att granska, "bild" när filen inte
 * gick att göra till vektor.
 */
export async function ogranskadeKlubbar(kanda: Set<string>): Promise<{ rader: RegistryRow[]; lage: Record<string, "vantar" | "bild"> }> {
  const alla = await vantande();
  return {
    rader: alla.filter((p) => p.egen && p.namn && !kanda.has(p.id)).map((p): RegistryRow => [p.id, p.namn!, "", p.ort ?? "", p.sport ?? "", clubColors(p.farger).join(","), "", "", "", p.smeknamn ?? "", p.marke || p.logga ? loggaAdress(p.id, p.marke) : "", p.typ, p.land, "", ""]),
    lage: Object.fromEntries(alla.flatMap((p) => (p.marke ? [[p.id, p.vektor ? "vantar" : "bild"]] : []))),
  };
}

export async function pocClub(id: string): Promise<PocClub | null> {
  // Klubbregistrets godkända profiler (lib/register/profil.ts): granskade namn och färger för registrets klubbar, och
  // klubbar som lagts till för hand eller importerats. Utan godkänd profil är allt som förut.
  const profil = (await godkandaProfiler()).get(id);
  const r = (await registry()).get(id);
  const mer = profil ? { land: profil.land, ...(profil.smeknamn ? { nickname: profil.smeknamn } : {}), ...(profil.kortnamn ? { shortName: profil.kortnamn } : {}) } : {};
  const logga = profil ? profilensLogga(profil) : "";
  if (r) {
    const name = profil?.namn ?? r.name;
    const colors = clubColors(profil?.farger.length ? profil.farger : r.colors);
    return { id, name, colors, logo: logga || registryAsset(id, r.at, "logo.png"), county: r.county, municipality: r.municipality, sport: r.sport, founded: Number(r.founded) || undefined, registry: true, ...mer };
  }
  const w = await wordmarkClub(id).catch(() => null);
  if (w?.logo) return { id, name: w.name, colors: clubColors(w.colors), logo: w.logo, county: "", municipality: CLUBS[id]?.city ?? "", sport: w.sports?.[0] ?? "", founded: w.founded, registry: false };
  if (profil && profil.source !== "register" && profil.namn)
    return { id, name: profil.namn, colors: clubColors(profil.farger), logo: logga, county: "", municipality: profil.ort ?? "", sport: profil.sport ?? "", registry: false, ...mer };
  return null;
}

/** Klubben som en produkt eller mockup ritas med: som den sparades (`profil`), annars som förut. */
const somSparad = (club: PocClub, k: RitKlubb): PocClub => ({ ...club, name: k.name, colors: clubColors(k.colors), logo: k.logo ?? "", nickname: k.smeknamn, shortName: k.kortnamn });

/** En kund som inte finns i registret, som klubb. */
export const nyKlubb = (k: RitKlubb): PocClub => ({ id: k.id, name: k.name, colors: clubColors(k.colors), logo: k.logo ?? "", county: "", municipality: k.ort ?? "", sport: k.sports?.[0] ?? "", registry: false, ...(k.land ? { land: k.land } : {}) });

/** Det i mockupens adress som inte säger vad som är tryckt: storleken, ritningens version och justeringen av trycket. */
const utanVisning = (adress: string) => {
  const u = new URL(adress, "http://x");
  for (const k of ["s", "v", "j"]) u.searchParams.delete(k);
  u.searchParams.sort();
  return `${u.pathname}?${u.searchParams}`;
};

/**
 * Klubben som en äldre produkt (utan `pf` i adressen) skapades med, ur produktens specifikation. Bara för klubbar vars
 * uppgifter har rättats eller avvisats i registret: en publicerad produkt ska se ut som tryckfilen, inte ändras av sig själv.
 */
async function klubbenIProdukten(id: string, adress: string): Promise<SpecClub | null> {
  if (!(await godkandaProfiler()).has(id) && !(await avvisade()).has(id)) return null;
  const vag = new URL(adress, "http://x").pathname;
  const rader = await query<{ mockup_url: string; spec: Record<string, unknown> }>("SELECT mockup_url, spec FROM club_products WHERE club_id = $1 AND NOT spec ? 'profil' AND mockup_url LIKE $2 ORDER BY (status = 'publicerad') DESC, updated_at DESC", [id, `${vag}?%`]);
  const sokt = utanVisning(adress);
  const rad = rader.find((r) => utanVisning(r.mockup_url) === sokt);
  return (rad && readSpec(rad.spec)?.club) ?? null;
}

/**
 * Klubben i en mockups adress: med `pf` som den sparades med produkten, annars som produkten med adressen skapades med,
 * och för en förhandsbild som registret säger nu. `adress` är mockupens hela adress.
 */
export async function mockupKlubb(q: URLSearchParams, adress?: string): Promise<{ club: PocClub; profil?: string } | null> {
  const [id, pf] = [q.get("c") ?? "", q.get("pf")];
  const nu = await pocClub(id);
  // En klubb som avvisats finns inte att välja, men det som redan är publicerat för den ska synas.
  const grund: PocClub = nu ?? { id, name: "", colors: [], logo: "", county: "", municipality: "", sport: "", registry: false };
  if (pf) {
    const k = await frystKlubb(id, pf);
    return k ? { club: somSparad(grund, k), profil: pf } : null;
  }
  const da = adress ? await klubbenIProdukten(id, adress) : null;
  if (da) return { club: { ...grund, name: da.name, colors: da.colors, logo: da.logo } };
  return nu ? { club: nu } : null;
}

/**
 * Klubben som en produkt sparades med. Saknas den avbryts ritningen: hellre ingen tryckfil än en med klubbens gamla
 * namn eller färger.
 */
async function sparadKlubb(id: string, profil: string): Promise<RitKlubb> {
  const k = await frystKlubb(id, profil);
  if (!k) throw new VisaFel(`Klubbens sparade uppgifter saknas för ${id}`);
  return k;
}

/** Klubben som wordmarken ritas med: namndelningen och färgerna klubben själv godkänt, annars registrets. */
async function wordmarkClubOf(club: Pick<PocClub, "id" | "name" | "colors" | "logo"> & Partial<Pick<PocClub, "founded" | "sport">>): Promise<WordmarkClub> {
  return (await wordmarkClub(club.id).catch(() => null)) ?? { id: club.id, name: club.name, colors: club.colors, logo: club.logo, founded: club.founded, sports: club.sport ? [club.sport] : [] };
}

/** Klubbmärket som bild: det högupplösta om det finns, annars registrets eller klubbens eget. */
async function crestFile(club: Pick<PocClub, "id" | "logo">, profil?: RitKlubb | null) {
  // En produkt med sparad klubb trycks med märket den sparades med.
  if (profil?.marke) {
    const eget = await readAsset(loggaAdress(club.id, profil.marke));
    if (!eget) throw new VisaFel(`Klubbens sparade märke saknas för ${club.id}`);
    return eget;
  }
  for (const dir of ["logos-hd", "logos"]) {
    const f = await readFile(path.join(CLUBS_DIR, dir, `${club.id}.png`)).catch(() => null);
    if (f) return f;
  }
  return readAsset(club.logo);
}

// ── Specifikationen ─────────────────────────────────────────────────────────

type SpecClub = { id: string; name: string; colors: string[]; logo: string };
type SpecDesign = { id: string; name: string };
/**
 * Klubben som produkten ritas med, sparad när den skapades (lib/register/ritklubb.ts): då ändras den inte när
 * klubbregistret ändras. Saknas för produkter där registret inte ändrar något, och för alla från innan det sparades.
 */
type Sparad = { profil?: string };
/** Det som skiljer wordmarket från mallen: klubbens typsnitt, och delarna som Craft ändrat. */
type Andrat = { typsnitt?: TypsnittVal; delar?: Delar };
/** Wordmarkets texter för klubben i den här produkten, och variantens nyckel (samma som klubbproduktens `variant`). */
export type SpecVariant = VariantTexts & { key: string };

/** Plaggets färg: vald av Craft, eller vald automatiskt efter kontrasten mot trycket. */
export type GarmentColor = { hex: string; name: string; how: "auto" | "vald" };

/** Trycket, emblemet eller gravyren på en egen produkt. */
export type EgetTryck = { teknik: Teknik; motiv: "design" | "marke"; breddMm: number; hojdMm: number; regel: Regel; anpassat?: string[] };

/** Det som behövs för att trycka plagget: klubben, plagget, tryckets placering och designen. */
export type GarmentSpec = Sparad & {
  v: 1;
  kind: "plagg";
  club: SpecClub;
  /** `garment` är plaggets färg, den som trycket görs för. */
  product: { sku: string; baseId: string; name: string; garment: string };
  /** Hur färgen valdes. Saknas i produkter publicerade innan färgen gick att välja. */
  color?: GarmentColor;
  /** `justering`: trycket mindre eller flyttat inom ytan (krav 3.3, lib/tryck/justering.ts); saknas = som förut. */
  /** `egen`: en egen produkt (lib/egna) – tekniken, motivets mått och reglerna som gällde när produkten skapades. */
  print: { method: Method; zone: string; sizeCm: number; justering?: Justering; egen?: EgetTryck };
  /**
   * Bildgranskarens besked om tryckets yta på plagget i den här färgen (lib/nwg/val.ts), för New Waves blankplagg:
   * `yta` är ytans namn, `skal` varför en yta stoppades eller byttes. Saknas för plagg utan regler från New Wave.
   */
  /** `snoren`: huvans snören hänger över ytan och ligger ovanpå trycket i bilden (brösttrycket på en hoodie). */
  review?: { besked: ZonBesked; yta: string; skal?: string; snoren?: boolean; /** Stoppad av New Waves egna regler: går inte att häva. */ regel?: boolean; /** Stoppad för att det ändrade trycket inte går att tillverka (lib/delar/stopp.ts). */ tryckdel?: boolean; /** En egen produkt: tekniken, måttet och det som anpassades. */ egen?: { teknik: string; matt: string; anpassat?: string[]; /** Detaljer togs bort ur motivet. */ forenklad?: boolean; /** Bara klubbmärket ligger på produkten, inte designen. */ marke?: boolean }; /** Stoppet hävt av en person (leverantörssvaret 2.2, 5.5.3). */ havd?: { av: string; at: string; motivering: string } };
  design: (SpecDesign & { type: "ordmall"; wordmark: WordmarkSpec; variant?: SpecVariant; /** Klubbens typsnitt i stället för mallens, när Craft valt det. */ typsnitt?: TypsnittVal; delar?: Delar }) | (SpecDesign & { type: "fil"; /** Delarna som Craft ändrat (lib/delar): storlek, plats, färg, text och dolda. Saknas = som i designen. */ delar?: Delar });
};

/** Halsdukens mönster när det följer designen: wordmarket (utan texter som blir för små för maskorna), filen som motiv, eller en halsduk ur halsduksagenten eller generatorn (lib/halsduk/sparad.ts). */
export type ScarfPattern = { type: "ordmall"; template: string; drop?: TextSlot[] } | { type: "fil" } | { type: "sparad"; halsduk: StickasSom };

/** Det som behövs för att sticka halsduken: mönstret, texterna och klubbens garner. */
export type ScarfSpec = Sparad & {
  v: 1;
  kind: "halsduk";
  club: SpecClub;
  /** Klubben som stickmotorn slår upp den (märket och dess färger): `reg:<id>` för registrets klubbar. */
  knitRef: string;
  yarns: string[];
  /** Det klassiska receptet: hela halsduken utan `pattern`, annars baksidans texter, typsnitt och garner. */
  idea: ScarfIdea;
  design: SpecDesign;
  /** Saknas: klassisk klubbhalsduk. */
  pattern?: ScarfPattern;
  /** Varför halsduken inte bär designen, när den fått det klassiska receptet med designens texter i stället. */
  note?: string;
  /** Wordmarkets texter i varianten; saknas för mallens egna. */
  variant?: SpecVariant;
  /** Färgpaketet och nivån som gällde när produkten skapades (lib/halsduk/garn.ts). Saknas: klubbens egna färger, som förut. */
  garn?: GarnVal;
  /** Varför stickeriets kontroll stoppar halsduken. Finns bara på ett utkast: en stoppad halsduk skapas inte. */
  stopp?: string;
};

export type ProductSpec = GarmentSpec | ScarfSpec;

/** Produktens namn efter klubbens: "Storvreta IBK T-shirt". */
const shortName = (p: CatalogProduct) => (p.kind === "halsduk" && !egenMedSku(p.sku) ? "Halsduk" : p.name.replace(/^Craft\s+/, ""));

/** Texten på halsduken: hela ord som ryms, i versaler. */
function fit(text: string, max: number) {
  const up = text.replace(/\s+/g, " ").trim().toLocaleUpperCase("sv-SE");
  if (up.length <= max) return up;
  let out = "";
  for (const w of up.split(" ")) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > max) break;
    out = next;
  }
  return out || up.slice(0, max);
}

/** Skillnad i ljushet, 0–255: gult mot vitt skiljer sig i färg men syns knappt i stickningen eller trycket. */
const contrast = (a: string, b: string) => Math.abs(lum(a) - lum(b));

type ScarfTexts = { main?: string; sub?: string; font?: FontKey; why?: string };

/** Klassisk klubbhalsduk i klubbens garner: ränder i ändarna, märket innanför och klubbens namn (eller `texts`) i mitten. */
export function scarfIdea(club: PocClub, texts: ScarfTexts = {}): ScarfIdea {
  const yarns = clubColors(club.colors);
  const ground = yarns[0];
  const ink = [...yarns.slice(1), "#FFFFFF", "#0A0A0A"].find((h) => contrast(h, ground) >= 70) ?? "#FFFFFF";
  const accent = yarns.find((h) => h !== ground && h !== ink) ?? ink;
  const where = [club.sport, club.municipality].filter(Boolean).join(" · ");
  return {
    id: `klubbhalsduk-${club.id}`.slice(0, 60),
    title: "Klubbhalsduk",
    why: texts.why ?? "Klassisk klubbhalsduk i klubbens garner, med klubbens märke i båda ändar.",
    signal: "",
    recipe: "klassisk",
    front: { main: fit(texts.main ?? club.name, SCARF_TEXT.main), sub: fit(texts.sub ?? where, SCARF_TEXT.sub) },
    back: { main: fit(club.name, SCARF_TEXT.main), sub: club.founded ? `SEDAN ${club.founded}` : "" },
    font: texts.font ?? "anton",
    colors: { ground, ink, accent },
    icon: null,
    art: null,
    number: "",
    roster: [],
  };
}

/** Crafts uppladdade fil som motiv mitt på halsduken, med klubbens namn på ena sidan och året (eller sporten) på den andra. */
function motifIdea(club: PocClub): ScarfIdea {
  const classic = scarfIdea(club);
  const side = club.founded ? `SEDAN ${club.founded}` : fit(club.sport || club.municipality, 12);
  return {
    ...classic,
    why: "Crafts design som motiv mitt på halsduken, i klubbens garner, med klubbens namn och märke.",
    recipe: "motiv",
    front: { main: fit(club.name, SCARF_TEXT.main), sub: side },
    art: "Crafts uppladdade design",
  };
}

// ── Varianterna ─────────────────────────────────────────────────────────────

const MAIN_SLOTS: ReadonlySet<TextSlot> = new Set(["name", "name1", "name2", "monogram"]);
const SUB_SLOTS: ReadonlySet<TextSlot> = new Set(["name", "name1", "name2", "monogram", "tagline", "sport"]);

/**
 * Mallens huvudrad och underrad: huvudraden är den största texten med klubbens namn (oftast Namn 2, den stora
 * skrivstilen), underraden den största av de andra namn- och slagordstexterna (Namn 1, "Sedan 1904", sporten).
 * Årtal, jubileum och ryggens namn och nummer behåller mallens texter.
 */
export function variantSlots(t: Pick<Template, "layers">): { main?: TextSlot; sub?: TextSlot } {
  const texts = t.layers.filter((l): l is TextLayerT => l.kind === "text");
  const biggest = (list: TextLayerT[]) => [...list].sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
  const main = biggest(texts.filter((l) => MAIN_SLOTS.has(l.slot))) ?? biggest(texts);
  const sub = biggest(texts.filter((l) => l.slot !== main?.slot && SUB_SLOTS.has(l.slot)));
  return { main: main?.slot, sub: sub?.slot };
}

/** Variantens texter i mallens textfält, till `renderWordmark`; undefined för mallens egna. */
export function slotTexts(t: Pick<Template, "layers">, v?: VariantTexts): Partial<Record<TextSlot, string>> | undefined {
  if (!v?.main && !v?.sub) return undefined;
  const slots = variantSlots(t);
  const out: Partial<Record<TextSlot, string>> = {};
  if (slots.main && v.main) out[slots.main] = v.main;
  if (slots.sub && v.sub) out[slots.sub] = v.sub;
  return Object.keys(out).length ? out : undefined;
}

/** Det ur klubben som variantens texter hämtas från. */
const factsOf = (club: PocClub) => ({ name: club.name, municipality: club.municipality, sport: club.sport, founded: club.founded, nickname: club.nickname, shortName: club.shortName });

/** Varianten som den sparas i specifikationen; undefined för mallens egna texter. */
const specVariant = (t: VariantTexts): SpecVariant | undefined => {
  const key = variantKey(t);
  return key ? { key, ...t } : undefined;
};

const TextChoiceSchema = z.object({ from: z.enum(TEXT_SOURCES), text: z.string().max(MAX_TEXT * 2).optional() });
export const VariantChoiceSchema = z.object({ main: TextChoiceSchema, sub: TextChoiceSchema });
/** Varianterna per klubb (klubbens id → en eller flera varianter). Saknas en klubb får den mallens egna texter. */
export const VariantChoices = z.record(z.string().regex(/^[a-z0-9-]{1,80}$/), z.array(VariantChoiceSchema).min(1).max(MAX_VARIANTS));

/** Texterna i en mockups eller halsduks adress (`m` och `u`), rensade som wordmarkens namn. */
export function variantFromQuery(q: URLSearchParams): VariantTexts | undefined {
  const clean = (v: string | null) => v?.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT) || undefined;
  const [main, sub] = [clean(q.get("m")), clean(q.get("u"))];
  return main || sub ? { ...(main ? { main } : {}), ...(sub ? { sub } : {}) } : undefined;
}

const variantQuery = (v?: VariantTexts) => `${v?.main ? `&m=${encodeURIComponent(v.main)}` : ""}${v?.sub ? `&u=${encodeURIComponent(v.sub)}` : ""}`;

// ── Wordmarket på halsduken ──────────────────────────────────────────────────

/** Ändränderna och märkena på wordmarkets halsduk, i mm; wordmarket får längden däremellan. */
const END_BARS_MM = 72;
const CREST_MM = 170;
/** Luften runt wordmarket [längs, tvärs]; tvärs aldrig mindre än den fria kanten mot vikningen. */
const ART_PAD: [number, number] = [14, 16];
/** Texter i wordmarket: minst så här höga i maskor, med streck minst så här breda, och så stor del av formen kvar i maskorna. */
const LEGIBLE = { heightSt: 7, strokeSt: 1.8, score: 0.78 };
/** Klubbens namn ska bli minst tio maskor högt, som all annan text på halsduken (MIN_TEXT_MM). */
const NAME_ST = 10;
const NAME_SLOTS: ReadonlySet<TextSlot> = new Set(["name", "name1", "name2", "monogram"]);

/** Rutan som wordmarket passas in i på framsidan, i mm: mellan ändränderna och märkena. */
function artBox() {
  const middle = L_MM - END_MM * 2 - 2 * (END_BARS_MM + CREST_MM);
  return { w: middle - ART_PAD[0] * 2, h: SCARF.widthMm - Math.max(ART_PAD[1], EDGE_MM) * 2 };
}

const SCARF_FONT_BY_FILE = new Map<string, FontKey>(Object.entries(FONT_FILES).map(([key, file]) => [file, key as FontKey]));
const ROLE_SCARF_FONT: Record<FontRole, FontKey> = { caps: "slab", script: "pensel", slab: "slab", varsity: "varsity", condensed: "anton", block: "block", serif: "slab", sport: "fart", gothic: "gotisk" };

/** Halsdukens typsnitt för ett av wordmarkets: samma fil om halsduken har den, annars ett i samma stil som går att sticka. */
function scarfFont(ref: string): FontKey {
  const font = FONTS[fontFor(ref)];
  return SCARF_FONT_BY_FILE.get(font.file) ?? ROLE_SCARF_FONT[font.role];
}

/** Ett SVG i maskornas upplösning (SS provpunkter per maska åt båda hållen, som stickmotorn), som bläck eller inte. */
const SS = 4;
async function inkMask(svg: string, w: number, h: number) {
  const sized = svg.replace(/ width="[^"]+" height="[^"]+">/, ` width="${w}" height="${h}" preserveAspectRatio="none">`);
  const { data } = await sharp(Buffer.from(sized), { limitInputPixels: 80_000_000 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) ink[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
  return ink;
}

function inkBox(ink: Uint8Array, w: number, h: number) {
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (ink[y * w + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/**
 * Hur en text blir i maskorna: höjden i maskor, streckens bredd tvärs över i maskor (2 × yta / omkrets) och hur stor
 * del av formen som är kvar när varje maska får den färg som flest av dess provpunkter har.
 */
function knitShape(ink: Uint8Array, w: number, h: number) {
  const b = inkBox(ink, w, h);
  if (!b) return null;
  const bw = Math.ceil(w / SS);
  const cell = new Uint8Array(bw * Math.ceil(h / SS));
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (ink[y * w + x]) cell[Math.floor(y / SS) * bw + Math.floor(x / SS)]++;
  let [union, wrong, area, edge] = [0, 0, 0, 0];
  for (let y = b.y0; y <= b.y1; y++)
    for (let x = b.x0; x <= b.x1; x++) {
      const a = ink[y * w + x];
      const k = cell[Math.floor(y / SS) * bw + Math.floor(x / SS)] * 2 >= SS * SS ? 1 : 0;
      if (a || k) union++;
      if (a !== k) wrong++;
      if (!a) continue;
      area++;
      if (!ink[y * w + x - 1] || !ink[y * w + x + 1] || !ink[(y - 1) * w + x] || !ink[(y + 1) * w + x]) edge++;
    }
  return { heightSt: (b.y1 - b.y0 + 1) / SS, strokeSt: (2 * area) / (edge || 1) / SS, score: 1 - wrong / (union || 1) };
}

type Shape = NonNullable<ReturnType<typeof knitShape>>;
const legible = (m: Shape) => m.heightSt >= LEGIBLE.heightSt && m.strokeSt >= LEGIBLE.strokeSt && m.score >= LEGIBLE.score;
const nf1 = (n: number) => new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 1 }).format(n);
const stitches = (n: number) => `${nf1(n)} ${nf1(n) === "1" ? "maska" : "maskor"}`;

/** Wordmarket på halsduken går att sticka (och vilka småtexter som tas bort), eller varför inte – med texterna att sticka i stället. */
export type ScarfPlan = { ok: true; template: string; drop: TextSlot[]; font: FontKey } | { ok: false; reason: string; texts: ScarfTexts };

const plans = new Map<string, Promise<ScarfPlan>>();

/**
 * Går wordmarket att sticka läsbart på halsduken? Varje text i mallen ritas för sig i den storlek den får på halsduken
 * (120 maskor bred, wordmarket mellan ändränderna) och provas mot maskorna. Klubbens namn måste hålla; småtexter som
 * årtal och sport tas bort om de blir för små. Annars klassisk halsduk med mallens texter, och skälet.
 */
export function wordmarkPlan(templateId: string, wm: WordmarkClub, variant?: VariantTexts): Promise<ScarfPlan> {
  const key = JSON.stringify([templateId, wm.name, wm.names ?? null, wm.founded ?? null, wm.sports?.[0] ?? "", Boolean(wm.logo), variant?.main ?? null, variant?.sub ?? null]);
  let hit = plans.get(key);
  if (!hit) {
    hit = planFor(templateId, wm, variant);
    plans.set(key, hit);
    if (plans.size > 6000) plans.delete(plans.keys().next().value!);
    hit.catch(() => plans.delete(key));
  }
  return hit;
}

async function planFor(templateId: string, wm: WordmarkClub, variant?: VariantTexts): Promise<ScarfPlan> {
  const template = await findTemplate(templateId);
  if (!template) return { ok: false, reason: `Wordmarket ${templateId} finns inte längre, så halsduken stickas som klassisk klubbhalsduk.`, texts: {} };
  const own = slotTexts(template, variant);
  const texts = { ...textsFor(wm, {}), ...own };
  const layers = template.layers.filter((l): l is TextLayerT => l.kind === "text" && Boolean(texts[l.slot]?.trim()));
  const opts = { icon: false, ornament: true, variant: "club" as const, canvas: true, ...(own ? { texts: own } : {}) };
  const H = Math.round(template.height);
  // Hela mallens innehåll i dukens enheter, med märkets ruta när klubben har ett märke.
  let b = inkBox(await inkMask((await renderWordmark(template, wm, opts)).svg, 1000, H), 1000, H);
  const icons = wm.logo ? template.layers.filter((l) => l.kind === "icon") : [];
  for (const l of icons) b = { x0: Math.min(b?.x0 ?? Infinity, l.box.x), y0: Math.min(b?.y0 ?? Infinity, l.box.y), x1: Math.max(b?.x1 ?? -Infinity, l.box.x + l.box.w), y1: Math.max(b?.y1 ?? -Infinity, l.box.y + l.box.h) };
  if (!b) return { ok: false, reason: `Wordmarket ${template.name} blir tom för klubben, så halsduken stickas som klassisk klubbhalsduk.`, texts: {} };
  const box = artBox();
  const k = Math.min(box.w / (b.x1 - b.x0 + 1), box.h / (b.y1 - b.y0 + 1));
  const [pw, ph] = [Math.max(SS, Math.round(((1000 * k) / ROW_H_MM) * SS)), Math.max(SS, Math.round(((H * k) / STITCH_W_MM) * SS))];
  const measured = (
    await Promise.all(
      layers.map(async (layer) => {
        const shape = knitShape(await inkMask((await renderWordmark({ ...template, layers: [layer] }, wm, opts)).svg, pw, ph), pw, ph);
        return shape ? [{ layer, text: texts[layer.slot].trim(), shape }] : [];
      }),
    )
  ).flat();
  const names = measured.filter((m) => NAME_SLOTS.has(m.layer.slot)).sort((a, c) => c.shape.heightSt - a.shape.heightSt);
  const main = names[0] ?? [...measured].sort((a, c) => c.shape.heightSt - a.shape.heightSt)[0];
  const font = scarfFont(main?.layer.font ?? "anton");
  const bad = names.find((m) => !legible(m.shape)) ?? (main && main.shape.heightSt < NAME_ST ? main : undefined);
  if (!main || bad) {
    // Mallens texter, den största först, på en klassisk halsduk i ett typsnitt i mallens stil.
    const order = [...measured].sort((a, c) => c.shape.heightSt - a.shape.heightSt).map((m) => (m.layer.case === "upper" ? m.text.toLocaleUpperCase("sv-SE") : m.text));
    const sub = [...new Set(order.slice(1))].filter((t) => t.toLocaleUpperCase("sv-SE") !== order[0]?.toLocaleUpperCase("sv-SE")).join(" · ");
    const flaws = bad
      ? [
          bad.shape.heightSt < (main === bad ? NAME_ST : LEGIBLE.heightSt) ? `blir bara ${stitches(bad.shape.heightSt)} hög (minst ${main === bad ? NAME_ST : LEGIBLE.heightSt} behövs)` : "",
          bad.shape.strokeSt < LEGIBLE.strokeSt ? `får streck på bara ${stitches(bad.shape.strokeSt)} (minst ${nf1(LEGIBLE.strokeSt)} behövs)` : "",
          bad.shape.score < LEGIBLE.score ? `behåller bara ${Math.round(bad.shape.score * 100)} % av sin form i maskorna` : "",
        ].filter(Boolean)
      : [];
    const why = bad ? `”${bad.text}” ${flaws.join(" och ")} i halsdukens 120 maskors bredd` : "mallen har ingen text med klubbens namn";
    return {
      ok: false,
      reason: `Wordmarket ${template.name} går inte att sticka läsbart: ${why}. Halsduken stickas som klassisk klubbhalsduk med mallens texter.`,
      texts: { main: order[0] ?? wm.name, sub, font, why: `Klassisk klubbhalsduk med texterna ur wordmarket ${template.name}, som är för fint för maskorna.` },
    };
  }
  const drop = [...new Set(measured.filter((m) => !NAME_SLOTS.has(m.layer.slot) && !legible(m.shape)).map((m) => m.layer.slot))];
  return { ok: true, template: template.id, drop, font };
}

// ── Plaggets färg ───────────────────────────────────────────────────────────

export type Swatch = { name: string; hex: string };

/** Färgerna plaggen kan få när katalogen bara har plaggets egen: New Waves vita, svarta och gråa plagg. */
export const STANDARD_COLORS: Swatch[] = [
  { name: "Vit", hex: "#F4F3EF" },
  { name: "Svart", hex: "#111111" },
  { name: "Grå", hex: "#9A9CA1" },
];
/** Craft väljer färgen själv: automatiskt efter kontrast, klubbens mörkaste färg eller en av plaggets. */
export const AUTO_COLOR = "auto";
export const CLUB_COLOR = "klubb";

export { pocDesign };

/** Tryckkedjan klarar plagg i valfri färg: tryck och transfer – men inte sublimering eller gravyr. */
export const recolorable = (base: NwProduct) => !["sublimering", "gravyr"].includes(pocDesign(base)?.method ?? "gravyr");

/** Plaggets egna färger ur Crafts produktdata, när det finns flera. En egen produkt (lib/egna) finns bara i sina färger, också när det är en. */
const ownColors = (p: CatalogProduct) => (p.colors && (p.colors.length >= 2 || (p.colors.length && isEgenBase({ id: p.baseId ?? "" }))) ? p.colors.map((c) => ({ name: c.name, hex: c.hex.toUpperCase() })) : null);

/** Färgerna Craft kan välja för plagget: Crafts egna om katalogen har flera, annars vitt, svart och grått. */
export function garmentOptions(p: CatalogProduct, base: NwProduct): Swatch[] {
  const own = ownColors(p);
  if (own) return own;
  const list = recolorable(base) ? [...STANDARD_COLORS, { name: base.garmentColor, hex: base.garmentHex.toUpperCase() }] : [{ name: base.garmentColor, hex: base.garmentHex.toUpperCase() }];
  return list.filter((c, i) => list.findIndex((o) => deltaE(o.hex, c.hex) < 6) === i);
}

/** Klubbens mörkaste färg som plaggfärg: när tryckkedjan klarar det och färgen är mörk men inte bara svart. */
export function clubDark(p: CatalogProduct, base: NwProduct, colors: readonly string[]): Swatch | null {
  if (ownColors(p) || !recolorable(base)) return null;
  const darkest = [...colors].filter((c) => HEX.test(c.toUpperCase())).sort((a, b) => lum(a) - lum(b))[0]?.toUpperCase();
  if (!darkest || !isDarkHex(darkest) || deltaE(darkest, "#111111") < 12) return null;
  return { name: colorName(darkest), hex: darkest };
}

const relLum = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Kontrasten mellan två färger, 1–21 (WCAG). */
const wcag = (a: string, b: string) => {
  const [x, y] = [relLum(a), relLum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

/**
 * Wordmarket på plagget: på vitt som på vita plagg, på svart som på svarta, och på alla andra färger med plaggets färg
 * som botten – vita eller svarta bokstäver och den av klubbens färger som syns.
 */
export function wordmarkLook(garment: string, colors: readonly string[]): { variant: WordmarkVariant; colors: string[] } {
  if (wcag(garment, "#FFFFFF") < 1.25) return { variant: "light", colors: [...colors] };
  if (deltaE(garment, "#111111") < 10) return { variant: "dark", colors: [...colors] };
  return { variant: "club", colors: [garment.toUpperCase(), ...colors.filter((c) => deltaE(c, garment) >= 6)] };
}

/** Wordmarket trycks som New Waves vanliga wordmark (vit eller svart variant) – annars ritas den här för plaggets färg. */
const standardLook = (garment: string, colors: readonly string[]) => wordmarkLook(garment, colors).variant === (isDarkHex(garment) ? "dark" : "light");

/** Tryckfärgerna för plaggets färg: de av klubbens färger som syns på plagget, annars vitt eller svart. */
function inksFor(colors: string[], garment: string): [string, string | null] {
  const shows = (h: string) => contrast(h, garment) >= 60;
  const first = colors.find(shows) ?? (isDarkHex(garment) ? "#FFFFFF" : "#111111");
  const second = colors.find((h) => h !== first && shows(h) && deltaE(h, first) > 20) ?? null;
  return [first, second];
}

/** Färgerna designen trycks i på plagget: wordmarkets bokstäver och detaljer, eller filens två toner. */
function inksOn(design: Design, colors: readonly string[], garment: string): [string, string | null] {
  if (design.source.type === "fil") return inksFor(clubColors(colors), garment);
  const look = wordmarkLook(garment, colors);
  const pal = paletteFor(look.colors, look.variant);
  return [textFill(pal, "primary"), pal.secondary];
}

/**
 * Hur bra trycket syns på plagget. Bokstäverna ska ha tydlig kontrast (minst 3:1, som stor text) och detaljerna synas
 * (2:1) – en svart hoodie med mörkblått tryck klarar inte det. Klubbens egna färger i bokstäverna ger plus.
 */
function inkScore([a, b]: [string, string | null], garment: string, colors: readonly string[]) {
  const ca = wcag(a, garment);
  const cb = b ? wcag(b, garment) : ca;
  const club = (h: string) => colors.some((c) => deltaE(c, h) < 6);
  return { ok: ca >= 3 && cb >= 2, score: Math.min(ca, 7) / 7 + (club(a) ? 0.5 : 0) + (b && club(b) ? 0.1 : 0) };
}

/**
 * Plaggets färg för klubben. `pick` är Crafts val: en av plaggets färger, "klubb" för klubbens mörkaste eller "auto".
 * Automatiskt behålls plaggets egen färg när trycket syns bra på den, annars tas den färg där trycket syns bäst.
 * `behall` är plagget som produkten redan har när den görs om: det byts bara när trycket syntes bra på det med
 * klubbens förra färger och inte längre gör det med de nya.
 */
export function garmentColor(p: CatalogProduct, base: NwProduct, design: Design, colors: readonly string[], pick?: string, behall?: Behall): GarmentColor {
  const dark = clubDark(p, base, colors);
  const options = [...garmentOptions(p, base), ...(dark ? [dark] : [])];
  if (pick === CLUB_COLOR && dark) return { ...dark, how: "vald" };
  // Ett val av en av New Waves färger som den stod före omräkningen till sRGB gäller samma färg.
  const nu = pick && isNwgBase(base) ? nwgHexNu(nwgNr(base.id), pick) : undefined;
  const chosen = pick && options.find((o) => sameHex(o.hex, nu ?? pick));
  if (chosen) return { ...chosen, how: "vald" };
  const har = behall && ((isNwgBase(base) ? nwgHexNu(nwgNr(base.id), behall.garment) : undefined) ?? behall.garment);
  // Vitt i en äldre produkt kan vara plaggets egen vita, som slås ihop med det rena vita i listan.
  const forra = har && (options.find((o) => sameHex(o.hex, har)) ?? (isNwgBase(base) ? undefined : options.find((o) => deltaE(o.hex, har) < 6)));
  const syns = (hex: string, farger: readonly string[]) => inkScore(inksOn(design, farger, hex), hex, farger).ok;
  if (forra && (syns(forra.hex, colors) || !syns(forra.hex, behall.klubbfarger))) return { ...forra, how: "auto" };
  return garmentColorRanking(p, base, design, colors)[0];
}

/**
 * Plaggets färger i den ordning de väljs automatiskt: först den som `garmentColor` tar, sedan de övriga efter hur bra
 * trycket syns. Används när tryckets yta är stoppad i den första färgen – då provas nästa.
 */
export function garmentColorRanking(p: CatalogProduct, base: NwProduct, design: Design, colors: readonly string[]): GarmentColor[] {
  const dark = clubDark(p, base, colors);
  const options = [...garmentOptions(p, base), ...(dark ? [dark] : [])];
  const scored = options.map((o) => ({ o, ...inkScore(inksOn(design, colors, o.hex), o.hex, colors) }));
  const ranked = [...scored].sort((x, y) => Number(y.ok) - Number(x.ok) || y.score - x.score);
  const best = ranked[0];
  const own = scored.find((s) => sameHex(s.o.hex, base.garmentHex)) ?? scored[0];
  const won = own.ok && own.score >= best.score - 0.45 ? own : best;
  return [won, ...ranked.filter((s) => s !== won)].map((s) => ({ ...s.o, how: "auto" as const }));
}

// ── Förhandsbilder och mockuper ─────────────────────────────────────────────

/** Höjs när förhandsbilderna ritas annorlunda, så att webbläsarna släpper de gamla. */
const PREVIEW_VERSION = 8;

/** Klubben som den sparades med produkten, och klubbens typsnitt, i en mockups adress. Utan dem är adressen som förut. */
const profilParam = (profil?: string, typsnitt?: TypsnittVal, delar?: Delar) => `${profil ? `&pf=${profil}` : ""}${typsnitt ? `&tf=${encodeURIComponent(typsnittParam(typsnitt))}` : ""}${delar ? `&dl=${encodeURIComponent(delarParam(delar))}` : ""}`;

/** Halsdukens förhandsbild: klassisk utan design, annars med wordmarket (i variantens texter) eller den uppladdade filen. */
export const scarfPreviewUrl = (clubId: string, size: 480 | 800 = 800, source?: { template: string } | { designId: string }, variant?: VariantTexts, profil?: string, garn?: GarnVal) =>
  `/api/v1/craft/halsduk?c=${encodeURIComponent(clubId)}${source ? ("template" in source ? `&t=${encodeURIComponent(source.template)}${variantQuery(variant)}` : `&d=${encodeURIComponent(source.designId)}`) : ""}&s=${size}&v=${PREVIEW_VERSION}${profilParam(profil)}${garnParam(garn)}`;
/** `zone`: ytan trycket ligger i, när den är vald för plaggets färg (New Waves blankplagg); annars plaggets standardyta. */
export const fileMockupUrl = (designId: string, clubId: string, sku: string, size: 480 | 800 = 800, zone?: string, j?: Justering | null, profil?: string) =>
  `/api/v1/craft/designs/${encodeURIComponent(designId)}/mockup?c=${encodeURIComponent(clubId)}&p=${encodeURIComponent(sku)}&s=${size}&v=${PREVIEW_VERSION}${zone ? `&z=${zone}` : ""}${j ? `&j=${justeringParam(j)}` : ""}${profilParam(profil)}`;
/** Plagget i valfri färg, med wordmarket (i variantens texter) eller filen ritad för den färgen. */
export const garmentMockupUrl = (source: { template: string } | { designId: string }, clubId: string, sku: string, garment: string, size: 480 | 800 = 800, variant?: VariantTexts, zone?: string, j?: Justering | null, profil?: string, typsnitt?: TypsnittVal, delar?: Delar) =>
  `/api/v1/craft/mockup?${"template" in source ? `t=${encodeURIComponent(source.template)}${variantQuery(variant)}` : `d=${encodeURIComponent(source.designId)}`}&c=${encodeURIComponent(clubId)}&p=${encodeURIComponent(sku)}&g=${garment.slice(1).toUpperCase()}&s=${size}&v=${PREVIEW_VERSION}${zone ? `&z=${zone}` : ""}${j ? `&j=${justeringParam(j)}` : ""}${profilParam(profil, typsnitt, delar)}`;

/** Artikeln med plaggets standarddesign (metod, placering och storlek), uträknad en gång per publicering. */
type Article = { p: CatalogProduct; base?: NwProduct; d?: NonNullable<ReturnType<typeof pocDesign>> };

/**
 * Samma adress som `mockupUrl` i lib/newwave/clubShop.ts – butikens mockupväg med wordmarket som tryck – men med
 * plaggets standarddesign uträknad i förväg, så att tusentals klubbar går fort.
 */
const wordmarkMockupUrl = (base: NwProduct, d: Article["d"] & {}, spec: WordmarkSpec, clubId: string, size: 480 | 800 = 800) =>
  `/api/v1/newwave/mockup?p=${base.id}&l=${encodeURIComponent(`${wordmarkUrl(spec, clubId, base.dark ? "dark" : "light", 1200, "png", d.sizeCm)}&u=`)}&s=${size}&z=${d.zone}`;

// ── Klubbprodukterna ────────────────────────────────────────────────────────

/** Det som en produkt behåller när den görs om (./gorOm.ts): plaggets färg och tryckytan. `klubbfarger` är färgerna klubben hade då. */
export type Behall = { garment: string; zone: string; klubbfarger: readonly string[] };
/**
 * `colors`: Crafts val per artikelnummer: "auto", "klubb" eller en färg (#RRGGBB); saknas = automatiskt. `variants`:
 * wordmarkets texter per klubb, en produkt per variant; saknas klubben får den mallens egna texter.
 */
export type DraftOptions = { /** Per artikelnummer, bara när en produkt görs om. */ behall?: Record<string, Behall>; colors?: Record<string, string>; variants?: Record<string, VariantChoice[]>; zones?: Record<string, (typeof VALBARA_YTOR)[number] | Ytval>; /** Klubbens typsnitt i stället för mallens, för klubbarna som har ett: alla, eller bara klubbarna i mängden. */ klubbensTypsnitt?: boolean | ReadonlySet<string>; /** Bolaget som arbetar, när designen inte är sparad än (förhandsvisningen). */ bolag?: string; /** Inget sparas: bildgranskarens sparade besked räknas inte som använda (lib/ai/logg.ts). */ forhandsvisning?: boolean; /** Tryckets delar som de ska vara; saknas = som de är sparade för designen (lib/delar/lagring.ts). */ delar?: Delar | null; /** Halsdukens färgpaket och nivå: ett annat av bolagets än det valda, eller `garn` som de var när en produkt görs om (null = utan). */ halsduk?: { paket?: string | null; niva?: string | null } | { garn: GarnVal | null }; /** En ny kund i ett förslag (lib/forslag/nykund.ts): den finns inte i registret och ritas ur sina egna uppgifter, som sparas med utkastet. */ klubb?: RitKlubb };
/** Tryckets plats per artikelnummer för New Waves blankplagg: mitt på bröstet (vårt förslag), eller New Waves ytor vänster bröst, rygg och ärm. Saknas = mitt på bröstet. För en egen produkt en av dess egna ytor ("yta-a", "yta-a-m" med klubbmärket). */
export const ZoneChoices = z.record(z.string().max(40), z.union([z.enum(VALBARA_YTOR), z.custom<Ytval>((v) => typeof v === "string" && YTVAL.test(v))]));
/** Plaggets färg per artikelnummer i förhandsvisningen och publiceringen: "auto" (efter kontrasten mot trycket), "klubb" (klubbens mörkaste färg) eller #RRGGBB. */
export const ColorChoices = z.record(z.string().max(40), z.union([z.literal(AUTO_COLOR), z.literal(CLUB_COLOR), z.string().regex(/^#[0-9A-Fa-f]{6}$/)]));

/**
 * Halsdukens specifikation för designen och klubben: wordmarket om den går att sticka läsbart, filen som motiv, annars
 * klassisk. Med en variant stickas wordmarket med variantens texter, och den klassiska halsduken får dem på framsidan.
 */
export async function scarfSpecFor(design: Design, club: PocClub, wm?: WordmarkClub, texts?: VariantTexts, profil?: string, garn?: GarnVal): Promise<ScarfSpec> {
  const specClub: SpecClub = { id: club.id, name: club.name, colors: club.colors, logo: club.logo };
  const common = { v: 1 as const, kind: "halsduk" as const, club: specClub, knitRef: club.registry ? `reg:${club.id}` : club.id, yarns: club.colors, design: { id: design.id, name: design.name }, ...(profil ? { profil } : {}) };
  // En halsduk ur halsduksagenten eller generatorn stickas som den är, i sina egna garner.
  if (design.source.type === "fil" && design.source.halsduk) return { ...common, ...sparadSpec(design.source.halsduk, club) };
  if (garn) return iGarnval(await scarfSpecFor(design, club, wm, texts, profil), garn, club);
  if (design.source.type === "fil") return { ...common, idea: motifIdea(club), pattern: { type: "fil" } };
  const variant = texts ? specVariant(texts) : undefined;
  const front = variant ? { main: variant.main, sub: variant.sub } : {};
  const plan = await wordmarkPlan(design.source.template, { ...(wm ?? (await wordmarkClubOf(club))), colors: club.colors }, variant);
  if (plan.ok) return { ...common, idea: scarfIdea(club, { font: plan.font, ...front }), pattern: { type: "ordmall", template: plan.template, ...(plan.drop.length ? { drop: plan.drop } : {}) }, ...(variant ? { variant } : {}) };
  return { ...common, idea: scarfIdea(club, plan.texts), note: plan.reason, ...(variant ? { variant } : {}) };
}

/** En sparad halsduk i produktens specifikation: agentens idé, eller generatorns maskor med dess texter. */
function sparadSpec(h: SparadHalsduk, club: PocClub): Pick<ScarfSpec, "yarns" | "idea" | "pattern"> {
  if (h.sort === "agent") {
    const { idea, ...rest } = h;
    return { yarns: [idea.colors.ground, idea.colors.ink, idea.colors.accent], idea, pattern: { type: "sparad", halsduk: rest } };
  }
  const { utkast: _utkast, ...rest } = h;
  void _utkast;
  const idea = scarfIdea(club);
  return { yarns: h.palette, idea: { ...idea, title: "Halsduk", why: "Ritad i halsduksgeneratorn.", front: { main: h.framsida.slice(0, 24), sub: "" }, back: { main: h.baksida.slice(0, 24), sub: "" } }, pattern: { type: "sparad", halsduk: rest } };
}

/**
 * Halsduken i bolagets färgpaket och nivå: klubbens färger blir paketets närmaste garner, och ett wordmark eller motiv
 * som nivån inte har blir en klassisk klubbhalsduk med skälet i `note`.
 */
async function iGarnval(spec: ScarfSpec, garn: GarnVal, club: PocClub): Promise<ScarfSpec> {
  let ut: ScarfSpec = { ...spec, garn };
  const vad = spec.pattern?.type === "fil" ? ("motiv" as const) : spec.pattern?.type === "ordmall" ? ("wordmark" as const) : null;
  if (vad && !nivanHar(garn, vad)) {
    const { pattern: _pattern, ...utan } = ut;
    void _pattern;
    const idea = vad === "motiv" ? scarfIdea(club) : { ...spec.idea, why: "Klassisk klubbhalsduk i klubbens garner, med klubbens märke i båda ändar." };
    ut = { ...utan, idea, note: `Nivån${garn.niva?.namn ? ` ${garn.niva.namn}` : ""} har inte ${vad === "motiv" ? "uppladdat motiv" : "wordmark"}. Halsduken stickas som klassisk klubbhalsduk.` };
  }
  const paket = garn.paket ? await paketversion(garn.paket.id, garn.paket.version) : null;
  if (!paket) return ut;
  // Bottnen är klubbens huvudfärg. Texten och detaljen ska synas mot den, också när två av klubbens färger får samma garn.
  const yarns = somGarner(club.colors, paket.garner);
  const { ground, ink, accent } = ut.idea.colors;
  const g = narmast(ground, paket.garner).hex.toUpperCase();
  const i = synligast(ink, g, paket.garner).hex.toUpperCase();
  const a = narmast(accent, paket.garner).hex.toUpperCase();
  return { ...ut, yarns, idea: { ...ut.idea, colors: { ground: g, ink: i, accent: a === g || paket.perHalsduk < 3 ? i : a } } };
}

const sourceOf = (design: Design) => (design.source.type === "ordmall" ? { template: design.source.template } : { designId: design.id });

async function draft(design: Design, club: PocClub, { p, base, d }: Article, opts: DraftOptions, wm: WordmarkClub | null, variant?: SpecVariant, sparad: Sparad & Andrat = {}, garn?: GarnVal): Promise<ClubProductDraft | null> {
  const { profil, typsnitt, delar } = sparad;
  // En sparad halsduk är bara en halsduk: dess bild trycks aldrig på ett plagg.
  const egenHalsduk = design.source.type === "fil" && design.source.halsduk;
  if (egenHalsduk && p.kind !== "halsduk") return null;
  const specClub: SpecClub = { id: club.id, name: club.name, colors: club.colors, logo: club.logo };
  const label = variant ? variantLabel(variant) : "";
  const title = `${club.name} ${shortName(p)}${label ? ` – ${label}` : egenHalsduk ? ` – ${design.name}` : ""}`;
  const common = { designId: design.id, clubId: club.id, sku: p.sku, kind: p.kind, title, priceSek: p.priceSek, variant: variant?.key ?? "" };
  const specDesign: SpecDesign = { id: design.id, name: design.name };
  if (p.kind === "halsduk") {
    const spec = await scarfSpecFor(design, club, wm ?? undefined, variant, profil, garn);
    return { ...common, mockupUrl: scarfPreviewUrl(club.id, 800, sourceOf(design), variant, profil, spec.garn), spec };
  }
  if (!base || !d) return null;
  // Färgen väljs mot wordmarkets färger (klubbens godkända), eller mot klubbens färger för en uppladdad fil.
  const colors = design.source.type === "ordmall" && wm ? clubColors(wm.colors) : club.colors;
  let color = garmentColor(p, base, design, colors, opts.colors?.[p.sku], opts.behall?.[p.sku]);
  // New Waves blankplagg: ytan väljs och bildgranskas för just den färgen, eftersom snören och knappslå hänger olika
  // på varje foto. Är ytan stoppad i en färg som valts automatiskt provas de närmaste färgerna där trycket syns.
  const nr = isNwgBase(base) ? nwgNr(base.id) : null;
  const behall = opts.behall?.[p.sku];
  if (isEgenBase(base)) return egetUtkast(design, specClub, { p, base }, color.how === "auto" && !(behall && sameHex(behall.garment, color.hex)) ? egenFargval(p, base, design, colors, opts.zones?.[p.sku]) : color, { ...common, specDesign }, opts.zones?.[p.sku] ?? behall?.zone, variant, sparad);
  const zonval = opts.zones?.[p.sku] as (typeof VALBARA_YTOR)[number] | undefined;
  let vald = nr ? await nwgValjZon(nr, color.hex, zonval, behall?.zone) : null;
  if (nr && vald?.besked === "stoppad" && color.how === "auto" && !behall) {
    for (const annan of garmentColorRanking(p, base, design, colors).slice(1, 4)) {
      const v = await nwgValjZon(nr, annan.hex, zonval);
      if (v && beskedOk(v.besked)) {
        [color, vald] = [annan, v];
        break;
      }
    }
  }
  const product = { sku: p.sku, baseId: base.id, name: base.name, garment: color.hex };
  const print = vald ? { method: d.method, zone: vald.motorId, sizeCm: vald.zon.breddCm ?? d.sizeCm } : { method: d.method, zone: d.zone, sizeCm: d.sizeCm };
  const review = vald ? { review: { besked: vald.besked, yta: vald.zon.yta, ...(vald.skal ? { skal: vald.skal } : {}), ...(vald.zon.snorenOvanpa ? { snoren: true } : {}), ...(vald.regel ? { regel: true } : {}) } } : {};
  const z = vald?.motorId;
  const asPhoto = sameHex(color.hex, base.garmentHex);
  if (design.source.type === "ordmall") {
    const wordmark = wordmarkSpec(design.source.template);
    const spec: GarmentSpec = { v: 1, kind: "plagg", club: specClub, product, color, print, ...review, design: { ...specDesign, type: "ordmall", wordmark, ...(variant ? { variant } : {}), ...(typsnitt ? { typsnitt } : {}), ...(delar ? { delar } : {}) }, ...(profil ? { profil } : {}) };
    // Butikens mockupväg ritar bara New Waves plagg med mallens egna texter; resten ritas av Crafts mockupväg.
    const standard = !profil && !typsnitt && !delar && asPhoto && !variant && !isPocBase(base) && !isNwgBase(base) && wordmarkLook(color.hex, wm?.colors ?? club.colors).variant === (base.dark ? "dark" : "light");
    return { ...common, mockupUrl: standard ? wordmarkMockupUrl(base, d, wordmark, club.id) : garmentMockupUrl({ template: design.source.template }, club.id, p.sku, color.hex, 800, variant, z, null, profil, typsnitt, delar), spec };
  }
  const spec: GarmentSpec = { v: 1, kind: "plagg", club: specClub, product, color, print, ...review, design: { ...specDesign, type: "fil", ...(delar ? { delar } : {}) }, ...(profil ? { profil } : {}) };
  return { ...common, mockupUrl: asPhoto && !delar ? fileMockupUrl(design.id, club.id, p.sku, 800, z, null, profil) : garmentMockupUrl({ designId: design.id }, club.id, p.sku, color.hex, 800, undefined, z, null, profil, undefined, delar), spec };
}

/**
 * Klubbens varianter med texterna ifyllda, utan dubbletter: två val som ger samma texter blir samma produkt. En
 * variant med en egen text som är tom hoppas över för klubben.
 */
export function clubVariants(design: Design, club: PocClub, choices: VariantChoice[] | undefined): (SpecVariant | undefined)[] {
  if (design.source.type !== "ordmall") return [undefined];
  const out = new Map<string, SpecVariant | undefined>();
  for (const c of usable(choices ?? [])) {
    const v = specVariant(variantTexts(c, factsOf(club)));
    out.set(v?.key ?? "", v);
  }
  return [...out.values()];
}

/**
 * En rad per klubb, variant och artikel till `upsertClubProducts`: designen gjord till klubbens egen, med klubbens
 * namn (eller variantens texter), färger och märke, och plaggets färg vald för klubben. Okända klubbar och artiklar
 * hoppas över. Inga bilder ritas här – mockuperna ritas först när någon tittar på dem – men wordmarkets halsduk provas
 * mot maskorna, några hundradels sekunder per klubb och variant.
 */
export async function clubProductDrafts(design: Design, clubIds: string[], skus: string[], opts: DraftOptions = {}): Promise<ClubProductDraft[]> {
  // Bildgranskarens besked i AI-loggen: på designen när produkterna görs, inte när de bara förhandsvisas.
  const companyId = opts.bolag ?? (await designensBolag(design.id).catch(() => null));
  return medAi({ companyId, ...(opts.forhandsvisning ? {} : { designId: design.id }), clubId: clubIds.length === 1 ? clubIds[0] : null }, () => gorUtkasten(design, clubIds, skus, opts), { sparat: !opts.forhandsvisning });
}

async function gorUtkasten(design: Design, clubIds: string[], skus: string[], opts: DraftOptions): Promise<ClubProductDraft[]> {
  const articles: Article[] = [...new Set(skus)].flatMap((sku) => {
    const p = catalogProduct(sku);
    // En produkt som inte säljs längre publiceras inte igen.
    if (!p || !sellable(sku)) return [];
    const base = baseProduct(p);
    const d = base ? pocDesign(base) : undefined;
    // Ett plagg som bara kan broderas görs inte i flödet.
    if (base && !d) return [];
    return [{ p, base, d: d ?? undefined }];
  });
  if (!articles.length) return [];
  const ids = [...new Set(clubIds)];
  const { klubbensTypsnitt: medKlubbens } = opts;
  const bolag = medKlubbens ? (opts.bolag ?? (await designensBolag(design.id))) : null;
  const andrade = opts.delar === undefined ? await designensDelar(design.id) : null;
  // Halsdukens färgpaket och nivå: produktens egna när den görs om, annars bolagets val.
  const val = opts.halsduk;
  const garn = !articles.some((a) => a.p.kind === "halsduk") ? undefined : val && "garn" in val ? (val.garn ?? undefined) : await garnvalet(opts.bolag ?? (await designensBolag(design.id)), val);
  const out: ClubProductDraft[] = [];
  // Några klubbar åt gången: halsdukens wordmark ritas och provas för varje klubb.
  for (let i = 0; i < ids.length; i += 8) {
    const part = await Promise.all(
      ids.slice(i, i + 8).map(async (id) => {
        const ny = opts.klubb?.id === id ? opts.klubb : null;
        const funnen = ny ? nyKlubb(ny) : await pocClub(id);
        const nu = ny ? { klubb: ny, andrat: ["namn"] } : funnen && (await aktuellKlubb(id));
        // En klubb som avvisats i registret får inga nya produkter.
        if (!funnen || (await avvisade()).has(id)) return [];
        const ordmall = design.source.type === "ordmall";
        // Ändrar klubbens godkända profil något i trycket ritas produkten med den, och bär den med sig (`profil`).
        const andrad = Boolean(nu?.andrat.length);
        const club = andrad ? somSparad(funnen, nu!.klubb) : funnen;
        const wm = ordmall ? (andrad ? nu!.klubb : await wordmarkClubOf(club)) : null;
        const typsnitt = ordmall && (medKlubbens === true || (medKlubbens && medKlubbens.has(id))) ? ((await klubbensTypsnitt(nu?.klubb.typsnitt, bolag)).val ?? undefined) : undefined;
        const variants = clubVariants(design, club, opts.variants?.[id]);
        // Smeknamnet och förkortningen kommer ur profilen: då sparas den också, så att det syns när de ändrats.
        const namnen = [club.nickname, club.shortName].flatMap((t) => (t ? [cleanText(t)] : []));
        const urProfilen = (v?: SpecVariant) => [v?.main, v?.sub].some((t) => t && namnen.includes(t));
        const nyckel = nu && (andrad || typsnitt || variants.some(urProfilen)) ? await fryst(nu.klubb) : undefined;
        const delar = (andrade ? andrade(id) : opts.delar) ?? undefined;
        const sparad = (v?: SpecVariant) => ({ ...(nyckel && (andrad || typsnitt || urProfilen(v)) ? { profil: nyckel } : {}), ...(typsnitt ? { typsnitt } : {}), ...(delar ? { delar } : {}) });
        return (await Promise.all(variants.flatMap((v) => articles.map((a) => draft(design, club, a, opts, wm, v, sparad(v), garn))))).flatMap((d) => (d ? [d] : []));
      }),
    );
    out.push(...part.flat());
  }
  const provade = await medStickkontroll(out);
  // Ett tryck som ändrats del för del prövas på varje klubbs plagg. Hämtas här: filen läser själv den här.
  return andrade ? (await import("@/lib/delar/stopp")).medDelarnasStopp(provade) : provade;
}

/**
 * Stickeriets kontroll av varje halsduk innan den skapas: går den inte att sticka står skälet i `stopp`, och den stoppas
 * som ett tryck som bildgranskaren sagt nej till (`godkandaUtkast`). Stickades den klassisk för att wordmarket inte
 * klarade kontrollen står det i `note`.
 */
async function medStickkontroll(utkast: ClubProductDraft[]): Promise<ClubProductDraft[]> {
  return Promise.all(
    utkast.map(async (d) => {
      const spec = readSpec(d.spec);
      if (spec?.kind !== "halsduk") return d;
      const k = await stickkontroll(spec).catch((e) => {
        console.error("poc/build stickkontroll", d.clubId, e instanceof Error ? e.message : e);
        return null;
      });
      if (!k?.ok) return { ...d, spec: { ...spec, stopp: k ? (k.skal ?? "Halsduken klarar inte stickeriets kontroll.") : "Halsduken gick inte att sticka." } };
      return k.note && k.note !== spec.note ? { ...d, spec: { ...spec, note: k.note } } : d;
    }),
  );
}

/** Läser `spec` från databasen; ger null om den inte är en av våra. */
/** En produkt som inte skapas: bildgranskaren har stoppat tryckets yta i plaggets färg, eller har inte kunnat granska den. */
export type StoppatUtkast = { clubId: string; sku: string; title: string; besked: ZonBesked; yta: string; farg: string; skal?: string };

/**
 * Granskningen före skapandet: bara utkast vars tryckyta är godkänd av bildgranskaren går vidare. Resten kommer
 * tillbaka med skälet, så att Craft kan välja en annan färg eller yta. Halsduken har stickeriets kontroll i stället
 * (`medStickkontroll`). Plagg utan regler från New Wave har ingen granskning och går vidare.
 */
export function godkandaUtkast<T extends Pick<ClubProductDraft, "clubId" | "sku" | "title" | "spec">>(drafts: T[]): { ok: T[]; stoppade: StoppatUtkast[] } {
  const ok: T[] = [];
  const stoppade: StoppatUtkast[] = [];
  for (const d of drafts) {
    const spec = readSpec(d.spec);
    if (spec?.kind === "halsduk" && spec.stopp) {
      stoppade.push({ clubId: d.clubId, sku: d.sku, title: d.title, besked: "stoppad", yta: "Halsduken", farg: "", skal: spec.stopp });
      continue;
    }
    const r = spec?.kind === "plagg" ? spec.review : undefined;
    if (!r || beskedOk(r.besked) || r.havd) ok.push(d);
    else stoppade.push({ clubId: d.clubId, sku: d.sku, title: d.title, besked: r.besked, yta: r.yta, farg: (spec as GarmentSpec).color?.name ?? "", ...(r.skal ? { skal: r.skal } : {}) });
  }
  return { ok, stoppade };
}

export function readSpec(spec: Record<string, unknown>): ProductSpec | null {
  const s = spec as Partial<ProductSpec>;
  if (s.v !== 1 || !s.club || (s.kind !== "plagg" && s.kind !== "halsduk")) return null;
  return s as ProductSpec;
}

/** Är produkten gjord med klubbens typsnitt i stället för mallens? Då görs den också om och får syskon med det. */
export const harKlubbensTypsnitt = (spec: Record<string, unknown>): boolean => {
  const s = readSpec(spec);
  return s?.kind === "plagg" && s.design.type === "ordmall" && Boolean(s.design.typsnitt);
};

// ── Konstverket ─────────────────────────────────────────────────────────────

const DATA_URL = /^data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/;

const designs = new Map<string, Design>();

/** Designen ur databasen. En design ändras aldrig när den väl är sparad, så de senaste hålls i minnet åt mockuperna. */
export async function designById(id: string): Promise<Design | null> {
  const hit = designs.get(id);
  if (hit) return hit;
  const d = await getDesign(id, null);
  if (d) {
    designs.set(id, d);
    if (designs.size > 20) designs.delete(designs.keys().next().value!);
  }
  return d;
}

/** Töm minnet av designer, efter en radering. */
export const glomDesigner = () => designs.clear();

/** Den uppladdade filen, som den sparades med designen. */
export async function designArt(design: Design): Promise<Buffer | null> {
  if (design.source.type !== "fil") return null;
  const url = design.source.artUrl;
  const m = DATA_URL.exec(url);
  return m ? Buffer.from(m[2], "base64") : readAsset(url);
}

/**
 * En ljus, jämn bakgrund (JPG, eller PNG utan genomskinlighet) blir genomskinlig – bara den som hänger ihop med
 * kanterna, så att vita fält inne i ett märke eller motiv blir kvar. Kantpixlarna tonas ut, så att kanten blir mjuk.
 */
export async function knockout(input: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const corners = [0, w - 1, (h - 1) * w, h * w - 1].map((p) => p * 4);
  const bg = corners.every((i) => data[i + 3] > 250) ? [0, 1, 2].map((k) => corners.reduce((sum, i) => sum + data[i + k], 0) / 4) : null;
  const dist = (p: number) => Math.abs(data[p * 4] - bg![0]) + Math.abs(data[p * 4 + 1] - bg![1]) + Math.abs(data[p * 4 + 2] - bg![2]);
  if (!bg || corners.some((i) => dist(i / 4) >= 30) || 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2] <= 200) return sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p]) continue;
    seen[p] = 1;
    const d = dist(p);
    if (d >= 90) continue;
    data[p * 4 + 3] = d < 36 ? 0 : Math.round((data[p * 4 + 3] * (d - 36)) / 54);
    if (d >= 36) continue;
    const [x, y] = [p % w, Math.floor(p / w)];
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

const trimmed = (png: Buffer) => sharp(png).trim({ threshold: 1 }).png().toBuffer().catch(() => png);

/** Läser en uppladdad bild och gör den till en PNG med genomskinlig bakgrund, beskuren och högst 2 000 px. */
export async function normalizeArt(input: Buffer): Promise<Buffer> {
  const png = await sharp(input, { density: 300, limitInputPixels: 60_000_000 }).rotate().resize(2000, 2000, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  return trimmed(await knockout(png));
}

/** Motivet i två toner: mörka partier i `a`, ljusa i `b`. Utan `b` blir ljusa partier genomskinliga. */
/**
 * Gränsen mellan mörkt och ljust i motivets synliga bildpunkter: mitt emellan de mörkaste och de ljusaste (5:e och 95:e
 * percentilen). null när motivet har en enda ton och allt ska tryckas.
 */
function toneCut(px: Buffer, lum: (i: number) => number): number | null {
  const hist = new Array<number>(101).fill(0);
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    hist[Math.round(lum(i) * 100)]++;
    n++;
  }
  if (!n) return null;
  const at = (p: number) => {
    let seen = 0;
    for (let v = 0; v <= 100; v++) if ((seen += hist[v]) >= p * n) return v / 100;
    return 1;
  };
  const [lo, hi] = [at(0.05), at(0.95)];
  return hi - lo < 0.2 ? null : (lo + hi) / 2;
}

export async function tintArt(art: Buffer, a: string, b: string | null, max = 1600) {
  const [ra, ga, ba] = hexToRgb(a);
  const [rb, gb, bb] = hexToRgb(b ?? a);
  const src = await sharp(art).resize(max, max, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = src.data;
  const lum = (i: number) => (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255;
  // En färg: mörka partier blir färgen och ljusa genomskinliga, med gränsen mitt emellan motivets mörka och ljusa partier
  // och en kort övergång för mjuka kanter. Ytor blir aldrig halvgenomskinliga – det kan trycket inte återge. Ett motiv i
  // en enda ton (t.ex. ett ljusblått märke på genomskinlig botten) trycks helt.
  const cut = b ? null : toneCut(px, lum);
  for (let i = 0; i < px.length; i += 4) {
    const t = lum(i);
    if (b) {
      px[i] = Math.round(ra + (rb - ra) * t);
      px[i + 1] = Math.round(ga + (gb - ga) * t);
      px[i + 2] = Math.round(ba + (bb - ba) * t);
    } else {
      [px[i], px[i + 1], px[i + 2]] = [ra, ga, ba];
      if (cut !== null) px[i + 3] = Math.round(px[i + 3] * Math.min(1, Math.max(0, (cut + 0.05 - t) / 0.1)));
    }
  }
  return { png: await sharp(px, { raw: { width: src.info.width, height: src.info.height, channels: 4 } }).png().toBuffer(), w: src.info.width, h: src.info.height };
}

/**
 * Det uppladdade konstverket gjort till klubbens eget: i klubbens färger (mörka partier i den första färgen som syns
 * på plagget, ljusa i den andra) och med klubbens märke ovanför. Har klubben bara en färg som syns blir ljusa partier
 * genomskinliga, så att plagget syns igenom.
 */
export async function clubArtwork(art: Buffer, club: Pick<PocClub, "id" | "logo" | "colors">, garment: string, width = 2000, profil?: string, delar?: Uppsattning): Promise<Buffer> {
  if (delar && Object.keys(delar).length) return (await filensDelar(art, club, garment, width, profil, delar)).png;
  const [a, b] = inksFor(clubColors(club.colors), garment);
  const { png: tinted, w: aw, h: ah } = await tintArt(art, a, b);
  const logo = await crestFile(club, profil ? await sparadKlubb(club.id, profil) : null);
  // Märket utan vit ruta runt, lika högt som tre fjärdedelar av motivet och högst hälften så brett.
  const crest = logo
    ? await knockout(await sharp(logo).resize(1200, 1200, { fit: "inside", withoutEnlargement: true }).png().toBuffer())
        .then(trimmed)
        .then((png) => sharp(png).resize(Math.round(aw * 0.5), Math.round(ah * 0.75), { fit: "inside" }).png().toBuffer({ resolveWithObject: true }))
        .catch(() => null)
    : null;
  const gap = crest ? Math.round(ah * 0.08) : 0;
  const [cw, chh] = crest ? [crest.info.width, crest.info.height] : [0, 0];
  const W = Math.max(aw, cw);
  const H = chh + gap + ah;
  const layers = [...(crest ? [{ input: crest.data, left: Math.round((W - cw) / 2), top: 0 }] : []), { input: tinted, left: Math.round((W - aw) / 2), top: chh + gap }];
  const out = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .png()
    .toBuffer();
  return sharp(out).resize({ width }).png().toBuffer();
}

/**
 * Samma konstverk med delarna som Craft ändrat (lib/delar): motivets färg, och märkets storlek och plats, eller utan
 * märke. Flytten räknas i tusendelar av motivets bredd. `rutor` är delarnas platser i andelar av bilden.
 */
export async function filensDelar(art: Buffer, club: Pick<PocClub, "id" | "logo" | "colors">, garment: string, width: number, profil: string | undefined, d: Uppsattning) {
  const [a, b] = inksFor(clubColors(club.colors), garment);
  const ink = isDarkHex(garment) ? "#FFFFFF" : "#111111";
  const { motiv = {}, marke = {} } = d;
  const farger: [string, string | null] = motiv.farg === "secondary" && b ? [b, a] : motiv.farg === "ink" ? [ink, null] : motiv.farg === "primary" ? [a, null] : [a, b];
  const { png: tinted, w: aw, h: ah } = await tintArt(art, ...farger);
  const logo = marke.dold ? null : await crestFile(club, profil ? await sparadKlubb(club.id, profil) : null);
  const s = marke.skala ?? 1;
  const crest = logo
    ? await knockout(await sharp(logo).resize(1200, 1200, { fit: "inside", withoutEnlargement: true }).png().toBuffer())
        .then(trimmed)
        .then((png) => sharp(png).resize(Math.round(aw * 0.5 * s), Math.round(ah * 0.75 * s), { fit: "inside" }).png().toBuffer({ resolveWithObject: true }))
        .catch(() => null)
    : null;
  const lager = [
    // Märket växer från sin underkant, så att luften ner till motivet är densamma.
    ...(crest ? [{ nyckel: "marke", input: crest.data, w: crest.info.width, h: crest.info.height, x: (aw - crest.info.width) / 2 + ((marke.x ?? 0) * aw) / 1000, y: -Math.round(ah * 0.08) - crest.info.height + ((marke.y ?? 0) * aw) / 1000 }] : []),
    { nyckel: "motiv", input: tinted, w: aw, h: ah, x: 0, y: 0 },
  ];
  const [x0, y0] = [Math.min(...lager.map((l) => l.x)), Math.min(...lager.map((l) => l.y))];
  const [W, H] = [Math.ceil(Math.max(...lager.map((l) => l.x + l.w)) - x0), Math.ceil(Math.max(...lager.map((l) => l.y + l.h)) - y0)];
  const out = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    // Motivet först och märket ovanpå, när de har flyttats ihop.
    .composite([...lager].reverse().map((l) => ({ input: l.input, left: Math.round(l.x - x0), top: Math.round(l.y - y0) })))
    .png()
    .toBuffer();
  return { png: await sharp(out).resize({ width }).png().toBuffer(), farger: { a, b, ink }, rutor: lager.map((l) => ({ nyckel: l.nyckel, x: (l.x - x0) / W, y: (l.y - y0) / H, w: l.w / W, h: l.h / H })), kvot: W / H };
}

/**
 * Produktfotot i en annan färg, som RGBA i `size` pixlar. Plagget är allt som inte hänger ihop med fotots ljusa
 * bakgrund; det får färgen med fotots ljus och skuggor kvar. På mörka plagg behåller ljusa partier (skuggan under
 * plagget, metallhylsor) fotots färg.
 */
async function recolorPhoto(photo: Buffer, hex: string, size: number): Promise<Buffer> {
  const { data } = await sharp(photo).resize(size, size, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [w, n] = [size, size * size];
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = 0.299 * data[i * 3] + 0.587 * data[i * 3 + 1] + 0.114 * data[i * 3 + 2];
  const bg = Math.max(L[0], L[w - 1], L[n - w], L[n - 1]);
  const seen = new Uint8Array(n);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, n - w + x);
  for (let y = 0; y < w; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p] || bg - L[p] > 7) continue;
    seen[p] = 1;
    const x = p % w;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (p >= w) stack.push(p - w);
    if (p < n - w) stack.push(p + w);
  }
  const vals: number[] = [];
  for (let i = 0; i < n; i += 7) if (!seen[i]) vals.push(L[i]);
  vals.sort((a, b) => a - b);
  const med = vals[Math.floor(vals.length / 2)] ?? 128;
  const dark = med < 128;
  const [tr, tg, tb] = hexToRgb(hex);
  const out = Buffer.alloc(n * 4);
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // Mjuk kant: andelen plagg bland grannarna.
      let [s, c] = [0, 0];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          if (xx < 0 || yy < 0 || xx >= w || yy >= w) continue;
          s += seen[yy * w + xx] ? 0 : 1;
          c++;
        }
      const a = (s / c) * Math.max(0, Math.min(1, ((bg - L[i]) / Math.max(1, bg - med)) * (dark ? 1.3 : 2)));
      const d = Math.max(-0.6, Math.min(0.6, ((L[i] - med) / 255) * 2.6));
      const tone = (t: number) => Math.max(0, Math.min(255, d < 0 ? t * (1 + d) : t + (255 - t) * d * 0.8));
      const rgb = [tone(tr), tone(tg), tone(tb)];
      for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(data[i * 3 + k] * (1 - a) + rgb[k] * a);
      out[i * 4 + 3] = 255;
    }
  return out;
}

const POC_PHOTO = /^\/poc\/plagg\/[A-Za-z0-9._-]+\.(?:jpg|png)$/;

/** Plaggets foto: Crafts egna ligger i public/poc/plagg/, New Waves läses som butiken läser dem. */
const photoOf = (p: NwProduct) => (POC_PHOTO.test(p.photo) ? readFile(path.join(process.cwd(), "public", p.photo)).catch(() => null) : readAsset(p.photo));

/**
 * Produktfotot med trycket på, som JPEG i `size` pixlar – samma motor som butikens mockuper, med bilden i minnet.
 * Med `garment` får plagget den färgen.
 */
export async function artMockup(p: NwProduct, art: Buffer, size: number, zone?: string, garment = p.garmentHex, j?: Justering | null): Promise<Buffer | null> {
  // New Waves blankplagg har ett eget foto per färg, och trycket ligger i plaggets egna ytor (och kan justeras där).
  if (isNwgBase(p)) return nwgMockup(p, art, size, zone, garment, j);
  const photoFile = await photoOf(p);
  if (!photoFile) return null;
  const recolor = !sameHex(garment, p.garmentHex);
  const s = printOf(p, zone);
  const meta = await sharp(art).metadata();
  const fitted = printFit(s, (meta.width || 1) / (meta.height || 1), size);
  const [photo, logo] = await Promise.all([
    recolor ? recolorPhoto(photoFile, garment, size) : sharp(photoFile).resize(size, size, { fit: "fill" }).ensureAlpha().raw().toBuffer(),
    sharp(art)
      .resize(Math.max(1, Math.round(fitted.w * 2)), Math.max(1, Math.round(fitted.h * 2)), { fit: "fill" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
  ]);
  const out = printOnPhoto(s, { data: photo, width: size, height: size }, { data: logo.data, width: logo.info.width, height: logo.info.height }, { dark: recolor ? isDarkHex(garment) : p.dark, soft: isSoft(p) });
  return sharp(Buffer.from(out.buffer, out.byteOffset, out.byteLength), { raw: { width: size, height: size, channels: 4 } })
    .jpeg({ quality: 86 })
    .toBuffer();
}

/**
 * Mockupen av ett uppladdat konstverk på plagget, för en klubb, i plaggets färg (`garment`) eller fotots. `klubb` är
 * klubben som produkten skapades med, när anroparen har den (`mockupKlubb`).
 */
export async function fileMockup(design: Design, clubId: string, sku: string, size: number, garment?: string, zon?: string, j?: Justering | null, profil?: string, klubb?: Pick<PocClub, "id" | "logo" | "colors">, delar?: Delar): Promise<Buffer | null> {
  const p = catalogProduct(sku);
  const base = p ? baseProduct(p) : undefined;
  const [club, art] = await Promise.all([klubb ?? mockupKlubb(new URLSearchParams({ c: clubId, ...(profil ? { pf: profil } : {}) })).then((k) => k?.club ?? null), designArt(design)]);
  if (!base || !club || !art) return null;
  const color = garment ?? base.garmentHex;
  const zone = zon ?? pocDesign(base)?.zone;
  return artMockup(base, await clubArtwork(art, club, color, 1200, profil, delar?.stor), size, zone, color, j);
}

/** Wordmarket ritad för plaggets färg (se `wordmarkLook`), med mallens lilla version för små tryck och variantens texter. */
export async function garmentWordmark(template: string, clubId: string, garment: string, compact: boolean, size: number, variant?: VariantTexts, { profil, typsnitt, delar }: Sparad & Andrat = {}) {
  const [found, wm] = await Promise.all([findTemplate(template), ritklubb(clubId, profil)]);
  if (!found || !wm) return null;
  const tpl = compact && !found.hidden ? ((await findTemplate(smallFor(found))) ?? found) : found;
  const look = wordmarkLook(garment, wm.colors);
  const andrat = compact ? delar?.liten : delar?.stor;
  const egna = delTexter(tpl, andrat);
  const grund = slotTexts(tpl, variant);
  const rita = (mall: Template, texts: typeof grund) => renderWordmark(mall, { ...wm, colors: look.colors }, { icon: true, ornament: true, variant: look.variant, ...(texts ? { texts } : {}) });
  const mall = medTypsnitt(tpl, typsnitt);
  // Variantens texter går före radens egen: annars blev klubbens båda varianter samma tryck.
  const nu = await rita(medDelar(mall, andrat), Object.keys(egna).length ? { ...egna, ...grund } : grund);
  const out = andrat && Object.keys(andrat).length ? iMallensRam(nu, await rita(mall, grund), andrat) : nu;
  return { svg: out.svg, png: size ? await wordmarkPng(out, size) : Buffer.alloc(0), look, club: wm, template: tpl.id, mall: tpl, ritad: out };
}

/** Mockupen av designen på plagget i valfri färg: wordmarket (`template`, i variantens texter) eller den uppladdade filen. */
export async function garmentMockup(source: { template: string } | { design: Design }, clubId: string, sku: string, garment: string, size: number, variant?: VariantTexts, zon?: string, j?: Justering | null, sparad: Sparad & Andrat & { klubb?: Pick<PocClub, "id" | "logo" | "colors"> } = {}): Promise<Buffer | null> {
  if ("design" in source) return fileMockup(source.design, clubId, sku, size, garment, zon, j, sparad.profil, sparad.klubb, sparad.delar);
  const p = catalogProduct(sku);
  const base = p ? baseProduct(p) : undefined;
  if (!base) return null;
  const d = pocDesign(base);
  if (!d) return null;
  // Med en vald yta avgör ytans bredd om wordmarket ritas i sin lilla version, som i tryckfilen.
  const zone = zon ?? d.zone;
  const widthCm = (zon ? (zonesFor(base).find((x) => x.id === zon)?.maxCm?.[0] ?? d.sizeCm) : d.sizeCm) * (j?.skala ?? 1);
  const art = await garmentWordmark(source.template, clubId, garment, widthCm <= SMALL_PRINT_CM, 1200, variant, sparad);
  return art ? artMockup(base, art.png, size, zone, garment, j) : null;
}

// ── Egna produkter ──────────────────────────────────────────────────────────

/** Det som avgör motivet på en egen produkt (lib/egna): ur klubbproduktens specifikation, eller ur mockupens adress. */
export type EgenRitning = Pick<GarmentSpec, "design" | "profil"> & { club: Pick<SpecClub, "id" | "colors" | "logo">; product: Pick<GarmentSpec["product"], "baseId" | "garment">; print: { zone: string; egen?: Pick<EgetTryck, "regel"> } };

/** Texternas höjd i wordmarket som andel av dess bredd: varje text ritas för sig, som i provet mot halsdukens maskor. */
async function texternasHojd(templateId: string, clubId: string, liten: boolean, variant?: VariantTexts, { profil, typsnitt, delar }: Sparad & Andrat = {}): Promise<{ text: string; andel: number }[]> {
  const [found, wm] = await Promise.all([findTemplate(templateId), ritklubb(clubId, profil)]);
  if (!found || !wm) return [];
  const mall = liten && !found.hidden ? ((await findTemplate(smallFor(found))) ?? found) : found;
  const andrat = liten ? delar?.liten : delar?.stor;
  const egna = delTexter(mall, andrat);
  const tpl = medDelar(medTypsnitt(mall, typsnitt), andrat);
  const variantens = slotTexts(mall, variant);
  const own = Object.keys(egna).length ? { ...egna, ...variantens } : variantens;
  const texts = { ...textsFor(wm, {}), ...own };
  const opts = { icon: false, ornament: true, variant: "light" as const, canvas: true, ...(own ? { texts: own } : {}) };
  const H = Math.round(tpl.height);
  const hel = inkBox(await inkMask((await renderWordmark(tpl, wm, opts)).svg, 1000, H), 1000, H);
  const rutor = [...(hel ? [[hel.x0, hel.x1]] : []), ...(wm.logo ? tpl.layers.filter((l) => l.kind === "icon").map((l) => [l.box.x, l.box.x + l.box.w]) : [])];
  if (!rutor.length) return [];
  const bredd = Math.max(...rutor.map((r) => r[1])) - Math.min(...rutor.map((r) => r[0]));
  const ut = await Promise.all(
    tpl.layers.map(async (l) => {
      if (l.kind !== "text" || !texts[l.slot]?.trim()) return [];
      const b = inkBox(await inkMask((await renderWordmark({ ...tpl, layers: [l] }, wm, opts)).svg, 1000, H), 1000, H);
      return b ? [{ text: texts[l.slot].trim(), andel: (b.y1 - b.y0 + 1) / bredd }] : [];
    }),
  );
  return ut.flat();
}

let filerna: Promise<typeof import("@/lib/nwg/filer")> | undefined;
/** Laddas en gång, även när många klubbar bedöms samtidigt (lib/nwg/filer.ts läser i sin tur den här filen). */
const nwgFilerna = () => (filerna ??= import("@/lib/nwg/filer"));

/** Var motivet till en egen produkt kommer ifrån: designen ritad för bottnen, eller klubbens märke. */
const egnaKallor = (r: EgenRitning): Kallor => ({
  klubbfarger: clubColors(r.club.colors),
  design: async (botten, liten, px) => {
    if (r.design.type === "ordmall") return garmentWordmark(r.design.wordmark.template, r.club.id, botten, liten, px, r.design.variant, { profil: r.profil, typsnitt: r.design.typsnitt, delar: r.design.delar });
    const design = await designById(r.design.id);
    const art = design ? await designArt(design) : null;
    return art ? { png: await clubArtwork(art, r.club, botten, Math.max(px, 800), r.profil, r.design.delar?.stor) } : null;
  },
  marke: async () => {
    // Ett fel stoppar i stället för att byta till bilden: förhandsvisningen och produktionsfilen ska ha samma märke.
    const vektor = await (await nwgFilerna()).vektormarke(r.club.id, r.profil);
    if (vektor) return trimmed(await sharp(Buffer.from(vektor), { limitInputPixels: 80_000_000, density: 300 }).resize(2000, 2000, { fit: "inside" }).png().toBuffer());
    const fil = await crestFile(r.club, r.profil ? await sparadKlubb(r.club.id, r.profil) : null);
    return fil ? trimmed(await knockout(await sharp(fil).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).png().toBuffer())) : null;
  },
  texter: async (liten) => (r.design.type === "ordmall" ? texternasHojd(r.design.wordmark.template, r.club.id, liten, r.design.variant, { profil: r.profil, typsnitt: r.design.typsnitt, delar: r.design.delar }) : []),
});

/** Ytan, tekniken och reglerna för ritningen. Reglerna står i specifikationen; saknas de gäller de som är satta nu. */
function egetVal(r: EgenRitning) {
  const e = egenAvBas(r.product.baseId);
  const yta = e && egenYta(e.data, r.print.zone);
  if (!e || !yta) throw new VisaFel("Den egna produkten finns inte längre");
  return { e, yta, val: { teknik: yta.teknik, motiv: arMarkesval(r.print.zone) ? ("marke" as const) : ("design" as const), yta, botten: r.product.garment, regel: r.print.egen?.regel ?? regelFor(e.companyId, e.data.kategori, yta.teknik) } };
}

const bedomda = new Map<string, Promise<Bedomning>>();
/** Bedömningen av motivet i ytan, en gång per klubb och motiv: publiceringen använder den som förhandsvisningen gjorde. */
function bedomEget(r: EgenRitning, nyckel: unknown): Promise<Bedomning> {
  const { val } = egetVal(r);
  const key = JSON.stringify([r.product, r.print, r.club, r.profil ?? null, r.design, val.regel, nyckel]);
  let hit = bedomda.get(key);
  if (!hit) {
    hit = bedom(val, egnaKallor(r));
    bedomda.set(key, hit);
    if (bedomda.size > 4000) bedomda.delete(bedomda.keys().next().value!);
    hit.catch(() => bedomda.delete(key));
  }
  return hit;
}

/** Motivet på en egen produkt i exakt mått, som vektor och bild (lib/egna/motiv.ts). */
export const egetUnderlag = (r: EgenRitning): Promise<Underlag> => underlaget(egetVal(r).val, egnaKallor(r));

/** Designens plats på en egen produkt, med teknikens regler. Null när bara klubbmärket ligger på den, eller när den inte går att rita. */
export async function egenDelram(r: EgenRitning) {
  const { val } = egetVal(r);
  const ram = val.motiv === "design" ? await motivetsRam(val, egnaKallor(r)) : null;
  return ram && { ...ram, minTextMm: val.regel.minTextMm, enfargat: val.regel.enfargat };
}

/** Bilden av en egen produkt med motivet på. */
export async function egenProduktbild(r: EgenRitning, size: number): Promise<Buffer | null> {
  const { e, yta } = egetVal(r);
  return egenMockup(e.data, yta, r.product.garment, await egetUnderlag(r), size);
}

/** Bara motivet, som det ligger i produktionsfilen, på produktens färg: där syns det vad tekniken gjorde med detaljerna. */
export async function egetMotivbild(r: EgenRitning, size: number): Promise<Buffer> {
  const { png } = await egetUnderlag(r);
  const inre = Math.round(size * 0.86);
  const motiv = await sharp(png).resize(inre, inre, { fit: "inside" }).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 3, background: r.product.garment } }).composite([{ input: motiv }]).jpeg({ quality: 90 }).toBuffer();
}

/** Ritningen ur mockupens adress, eller null när artikeln inte är en egen produkt. `e` är produktens version och `r` reglerna. */
export function egenRitningUr(q: URLSearchParams, sku: string, klubb: { club: Pick<PocClub, "id" | "logo" | "colors">; profil?: string }, source: { template: string } | { design: Design }, garment: string, zon: string | undefined, variant?: VariantTexts, typsnitt?: TypsnittVal, delar?: Delar): EgenRitning | null {
  const nu = lasBasId(catalogProduct(sku)?.baseId ?? "");
  if (!nu) return null;
  const version = /^\d{1,6}$/.test(q.get("e") ?? "") ? Number(q.get("e")) : nu.version;
  const baseId = [`egen-${nu.id}.${version}`, `egen-${nu.id}.${nu.version}`].find((id) => egenAvBas(id))!;
  const regel = lasRegelParam(q.get("r"));
  return {
    club: { id: klubb.club.id, colors: klubb.club.colors, logo: klubb.club.logo },
    product: { baseId, garment },
    print: { zone: giltigtYtval(egenAvBas(baseId)!.data, zon), ...(regel ? { egen: { regel } } : {}) },
    design: "design" in source ? { id: source.design.id, name: source.design.name, type: "fil", ...(delar ? { delar } : {}) } : { id: "", name: "", type: "ordmall", wordmark: wordmarkSpec(source.template), ...(variant ? { variant: { ...variant, key: "" } } : {}), ...(typsnitt ? { typsnitt } : {}), ...(delar ? { delar } : {}) },
    ...(klubb.profil ? { profil: klubb.profil } : {}),
  };
}

/**
 * Den egna produktens färg när Craft inte valt den: en av klubbens färger, annars svart, vitt, grått eller marin – en
 * lila klubb ska inte få en röd mössa. Ligger motivet direkt på produkten ska det också synas mot färgen.
 */
function egenFargval(p: CatalogProduct, base: NwProduct, design: Design, colors: readonly string[], zon: string | undefined): GarmentColor {
  const rad = garmentColorRanking(p, base, design, colors);
  const e = egenAvBas(base.id);
  const yta = e && egenYta(e.data, giltigtYtval(e.data, zon));
  // Ett emblem har egen botten, och ett enfärgat motiv får en färg som syns.
  const direkt = yta && (yta.teknik === "dtf" || (yta.teknik === "broderi" && yta.form === "fri"));
  const gar = rad.filter((o) => !direkt || inkScore(inksOn(design, colors, o.hex), o.hex, colors).ok);
  const neutral = (hex: string) => ["#111111", "#FFFFFF", "#808080", "#C9CCD1", "#1D2A4D"].some((n) => deltaE(n, hex) < 14);
  return gar.find((o) => colors.some((c) => deltaE(c, o.hex) < 12)) ?? gar.find((o) => neutral(o.hex)) ?? rad[0];
}

/** Klubbprodukten på en egen produkt: motivet prövas mot teknikens regler innan något skapas. */
async function egetUtkast(design: Design, club: SpecClub, { p, base }: { p: CatalogProduct; base: NwProduct }, color: GarmentColor, common: Omit<ClubProductDraft, "mockupUrl" | "spec"> & { specDesign: SpecDesign }, zon: string | undefined, variant: SpecVariant | undefined, { profil, typsnitt, delar: designens }: Sparad & Andrat): Promise<ClubProductDraft | null> {
  const e = egenAvBas(base.id);
  if (!e) return null;
  const { specDesign, ...rad } = common;
  const zone = giltigtYtval(e.data, zon);
  const yta = egenYta(e.data, zone)!;
  // Med bara klubbmärket på produkten finns inget av designens tryck att ändra.
  const marke = arMarkesval(zone);
  const delar = marke ? undefined : designens;
  const regel = regelFor(e.companyId, e.data.kategori, yta.teknik);
  const spec: GarmentSpec = {
    v: 1,
    kind: "plagg",
    club,
    product: { sku: p.sku, baseId: base.id, name: base.name, garment: color.hex },
    color,
    print: { method: TEKNIKENS_METOD[yta.teknik], zone, sizeCm: yta.breddMm / 10, egen: { teknik: yta.teknik, motiv: marke ? "marke" : "design", breddMm: 0, hojdMm: 0, regel } },
    design: design.source.type === "ordmall" ? { ...specDesign, type: "ordmall", wordmark: wordmarkSpec(design.source.template), ...(variant ? { variant } : {}), ...(typsnitt ? { typsnitt } : {}), ...(delar ? { delar } : {}) } : { ...specDesign, type: "fil", ...(delar ? { delar } : {}) },
    ...(profil ? { profil } : {}),
  };
  const b = await bedomEget(spec, design.createdAt);
  Object.assign(spec.print, { sizeCm: Math.round(b.breddMm) / 10 || spec.print.sizeCm, egen: { ...spec.print.egen!, breddMm: b.breddMm, hojdMm: b.hojdMm, ...(b.anpassat.length ? { anpassat: b.anpassat } : {}) } });
  const matt = `${nf1(b.breddMm)} × ${nf1(b.hojdMm)} mm`;
  spec.review = { besked: b.stopp ? "stoppad" : "mått", yta: zoneLabel(base, zone), ...(b.stopp ? { skal: b.stopp } : {}), egen: { teknik: TEKNIK_NAMN[yta.teknik], matt, ...(b.anpassat.length ? { anpassat: b.anpassat } : {}), ...(b.forenklad ? { forenklad: true } : {}), ...(marke ? { marke: true } : {}) } };
  const url = garmentMockupUrl(design.source.type === "ordmall" ? { template: design.source.template } : { designId: design.id }, club.id, p.sku, color.hex, 800, variant, zone, null, profil, typsnitt, delar);
  return { ...rad, mockupUrl: `${url}&e=${e.version}&r=${regelParam(regel)}`, spec };
}

/** Produktionsfilerna för en egen produkt, efter ytans teknik (lib/egna/filer.ts). */
async function egnaProduktfiler(spec: GarmentSpec): Promise<Made> {
  const u = await egetUnderlag(spec);
  const variant = spec.design.type === "ordmall" ? spec.design.variant : undefined;
  const version = spec.design.id ? await designVersion(spec.design.id) : 1;
  const slug = [spec.club.name, spec.product.sku, variant ? variantLabel(variant) : ""].map((t) => fileSlug(t)).filter(Boolean).join("-");
  return egnaFiler(
    {
      basId: spec.product.baseId,
      zon: ytansId(spec.print.zone),
      garment: spec.product.garment,
      slug,
      rubrik: `${spec.club.name} · ${spec.product.name} · ${spec.color?.name ?? colorName(spec.product.garment)}`,
      design: `${spec.design.name}, version ${version}`,
      regler: spec.review?.havd ? [`Stoppet hävt av ${spec.review.havd.av}: ${spec.review.havd.motivering}`] : [],
    },
    u,
  );
}

// ── Halsduken ───────────────────────────────────────────────────────────────

type Stickad = Omit<KnitResult, "built"> & { built: { consent: string | null } };
/** `reserv`: varför wordmarket eller motivet inte stickades. `langt`: färger som ligger långt från sitt garn i paketet. */
type Knit = Stickad & { note?: string; reserv?: string; garner?: Paket["garner"]; farger?: string[]; /** Garnerna skiljer inte märkets färger åt. */ markesfel?: boolean };

/** Maskinens gränser: sju garner, och högst fyra per varv för full fart. Ett färgpaket kan ha egna (lib/halsduk/garn.ts). */
const MASKINENS: Granser = { perHalsduk: SCARF.maxColors, perVarv: FAST_COLORS };
/**
 * En halsduk ur halsduksagenten eller generatorn har samma gränser som där: maskinen klarar sju garner per varv, och med
 * fler än fyra går den långsammare (enkelsystem), vilket stickordern säger.
 */
const SPARADS: Granser = { perHalsduk: SCARF.maxColors, perVarv: SCARF.maxColors };
const granserna = (spec: ScarfSpec, paket: Paket | null): Granser => paket ?? (spec.pattern?.type === "sparad" ? SPARADS : MASKINENS);
/** Garnerna som faktiskt stickas. */
const anvandaGarner = (r: Stickad) => r.report.yarns.filter((y) => y.stitches > 0).length;
/** Halsduken klarar stickeriets regler: inga varningar i kontrollen och högst fyra garner per varv. */
const fine = (r: Stickad, g: Granser = MASKINENS) => r.report.ok && r.report.maxColorsPerRow <= g.perVarv && anvandaGarner(r) <= g.perHalsduk;

const nearestOf = (hex: string, list: string[]) => list.reduce((best, h) => (deltaE(h, hex) < deltaE(best, hex) ? h : best), list[0]);

/**
 * Stickar märket i sina egna färger när halsduken då ryms i fyra garner, annars i halsdukens garner (botten, text och
 * detalj) – så att inget varv behöver fler än fyra. Varnar kontrollen ändå provas halsdukens garner. `best` är null om
 * ingen variant klarar reglerna. `syns`: om märket syns i garnerna det får.
 */
async function knitWithin(club: Club, colors: ScarfIdea["colors"], make: (club: Club) => Promise<KnitResult>, g: Granser = MASKINENS, syns?: (garner: string[]) => Promise<boolean>): Promise<{ best: KnitResult | null; last: KnitResult; markesfel?: boolean }> {
  const ryms = Math.min(g.perVarv, g.perHalsduk);
  const own = [colors.ground, colors.ink, colors.accent].map((h) => h.toUpperCase());
  const yarns: string[] = [];
  for (const h of [...own, ...club.crestColors]) if (!yarns.some((y) => deltaE(y, h) < 12)) yarns.push(h);
  const shared = { ...club, crestColors: [...new Set(club.crestColors.map((h) => nearestOf(h, own)))] };
  const forst = yarns.length <= ryms ? club : shared;
  const first = await make(forst);
  const utan = syns && !(await syns(forst.crestColors)) ? { markesfel: true } : {};
  if (fine(first, g)) return { best: first, last: first, ...utan };
  if (yarns.length > ryms) return { best: null, last: first, ...utan };
  const second = await make(shared);
  return { best: fine(second, g) ? second : null, last: second, ...(syns && !(await syns(shared.crestColors)) ? { markesfel: true } : {}) };
}

/**
 * Märket i wordmarkets ruta för märket: på en platta i textens garn när märkets ytterkant annars har bottnens färg och
 * skulle försvinna i stickningen – som stickmotorn gör med märkena i ändarna.
 */
async function crestOnPlate(crest: Buffer, w: number, h: number, ground: string, plate: string): Promise<{ png: Buffer; w: number; h: number }> {
  const trimmedCrest = await sharp(crest).trim({ threshold: 8 }).png().toBuffer().catch(() => crest);
  const fit = async (bw: number, bh: number) => sharp(trimmedCrest).resize(Math.max(1, Math.round(bw)), Math.max(1, Math.round(bh)), { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const first = await fit(w, h);
  const { data, info } = first;
  const [cw, ch] = [info.width, info.height];
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < cw && y < ch && data[(y * cw + x) * 4 + 3] >= 128;
  // Kanten, och hela ytan: ett märke i bottnens färg med en tunn ljus kontur försvinner lika mycket som ett med mörk kant.
  let [edge, lostEdge, area, lostArea] = [0, 0, 0, 0];
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      if (!opaque(x, y)) continue;
      const i = (y * cw + x) * 4;
      const near = deltaE(rgbToHex([data[i], data[i + 1], data[i + 2]]), ground) < 25;
      area++;
      if (near) lostArea++;
      if (opaque(x - 1, y) && opaque(x + 1, y) && opaque(x, y - 1) && opaque(x, y + 1)) continue;
      edge++;
      if (near) lostEdge++;
    }
  const png = await sharp(data, { raw: { width: cw, height: ch, channels: 4 } }).png().toBuffer();
  if (lostEdge <= edge * 0.45 && lostArea <= area * 0.4) return { png, w: cw, h: ch };
  const m = Math.round(Math.min(cw, ch) * 0.08);
  const inner = await fit(cw - m * 2, ch - m * 2);
  const [iw, ih] = [inner.info.width, inner.info.height];
  const [pw, ph] = [iw + m * 2, ih + m * 2];
  const disc = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}"><rect width="${pw}" height="${ph}" rx="${Math.min(pw, ph) / 2}" fill="${plate}"/></svg>`);
  const out = await sharp(disc)
    .composite([{ input: await sharp(inner.data, { raw: { width: iw, height: ih, channels: 4 } }).png().toBuffer(), left: m, top: m }])
    .png()
    .toBuffer();
  return { png: out, w: pw, h: ph };
}

/**
 * Wordmarket som bild för halsduken: på mallens hela duk, med märket (stickmotorns egen bild av det) inlagt i mallens
 * ruta för märket, på en platta om det behövs. Beskuren till innehållet.
 */
async function scarfWordmark(template: Template, wm: WordmarkClub, crest: Buffer | null | undefined, ground: string, plate: string, texts?: Partial<Record<TextSlot, string>>): Promise<Buffer> {
  const SIZE = 1600;
  const rendered = await renderWordmark(template, wm, { icon: false, ornament: true, variant: "club", canvas: true, ...(texts ? { texts } : {}) });
  const k = SIZE / Math.max(rendered.width, rendered.height);
  const layers: { input: Buffer; left: number; top: number }[] = [];
  for (const l of crest ? template.layers : []) {
    if (l.kind !== "icon") continue;
    const c = await crestOnPlate(crest!, l.box.w * k, l.box.h * k, ground, plate);
    layers.push({ input: c.png, left: Math.round(l.box.x * k + (l.box.w * k - c.w) / 2), top: Math.round(l.box.y * k + (l.box.h * k - c.h) / 2) });
  }
  const png = await wordmarkPng(rendered, SIZE);
  const out = layers.length ? await sharp(png).composite(layers).png().toBuffer() : png;
  return sharp(out).trim({ threshold: 1 }).png().toBuffer().catch(() => out);
}

const garnlook = (l: { paper: string; ink: string; secondary: string }, paket: Paket) => {
  const paper = narmast(l.paper, paket.garner).hex;
  const ink = synligast(l.ink, paper, paket.garner).hex;
  const secondary = narmast(l.secondary, paket.garner).hex;
  return { paper, ink, secondary: secondary === paper || paket.perHalsduk < 3 ? ink : secondary };
};

/** Wordmarket på halsduken: ändränder, wordmarket i mitten av framsidan och klubbens namn på baksidan. */
async function knitWordmark(spec: ScarfSpec, pattern: Extract<ScarfPattern, { type: "ordmall" }>, club: Club, crest: Buffer | null | undefined, paket: Paket | null = null): Promise<KnitResult> {
  const [found, wm] = await Promise.all([findTemplate(pattern.template), spec.profil ? sparadKlubb(spec.club.id, spec.profil) : wordmarkClubOf(spec.club)]);
  if (!found) throw new Error(`Wordmarket ${pattern.template} finns inte`);
  const drop = new Set(pattern.drop ?? []);
  const template: Template = { ...found, layers: found.layers.filter((l) => l.kind !== "text" || !drop.has(l.slot)) };
  const valda = paletteFor(spec.yarns, "club");
  // I ett färgpaket: wordmarkets färger som paketets garner, med bokstäverna i ett garn som syns mot bottnen.
  const look = paket ? garnlook(valda, paket) : valda;
  const palette: string[] = [];
  const add = (hex: string, min = 12) => {
    const h = hex.toUpperCase();
    const at = palette.findIndex((p) => deltaE(p, h) < min);
    if (at >= 0) return at;
    if (palette.length >= SCARF.maxColors) return -1;
    palette.push(h);
    return palette.length - 1;
  };
  const [G, I] = [add(look.paper), add(look.ink)];
  const A = add(look.secondary);
  const crestYarns = crest ? [...new Set(club.crestColors.map((h) => add(h)).filter((i) => i >= 0))] : [];
  // Variantens texter hamnar i samma textfält som när halsduken provades mot maskorna (hela mallen, före `drop`).
  // I ett färgpaket ritas märket i wordmarket med samma garner som märkena i ändarna.
  const ikon = paket && crest ? await iGarnerna(crest, crestYarns.map((i) => palette[i])) : crest;
  const art = await scarfWordmark(template, { ...wm, colors: spec.yarns }, ikon, palette[G], palette[I], slotTexts(found, spec.variant));

  const solid = (yarn: number): Fill => ({ kind: "solid", yarn });
  const stripes = (...list: [number, number][]): Stripe[] => list.map(([yarn, mm]) => ({ yarn, mm }));
  const detail = (ground: number, ink: number) => (A === ground ? ink : A);
  const endBars = (ground: number, ink: number): Section => ({ mm: END_BARS_MM, fill: { kind: "bars", stripes: stripes([ink, 22], [ground, 8], [detail(ground, ink), 12], [ground, 8], [ink, 22]) } });
  const crestAt = (ground: number): Section[] => (crest ? [{ mm: CREST_MM, fill: solid(ground), content: { kind: "crest", yarns: crestYarns.length ? crestYarns : undefined, plate: ground === G ? I : G }, pad: [12, 15] }] : []);
  const up = (s: string) => s.trim().toLocaleUpperCase("sv-SE");
  const [bm, bs] = [up(spec.idea.back.main) || up(spec.club.name), up(spec.idea.back.sub)];
  const design: ScarfDesign = {
    palette,
    // Som den klassiska: ändränder och märket i båda ändar, och wordmarket i mitten i stället för namnet.
    // Wordmarket i bottnens, textens och detaljens garn – bottnens också, så att text urstansad i en platta (som i
    // Hjälmens kapsel) står kvar i bottnens färg.
    front: { sections: mirrored([endBars(G, I), ...crestAt(G)], [{ fill: solid(G), content: { kind: "art", yarns: [...new Set([G, I, A, ...(ikon && paket ? crestYarns : [])])] }, pad: ART_PAD }]) },
    back: {
      sections: mirrored([endBars(I, G), ...crestAt(I)], [{ fill: solid(I), content: { kind: "text", lines: [bm, bs].filter(Boolean), font: spec.idea.font, yarn: G, stretch: bm.length <= 8 } }]),
      edge: { stripes: stripes([-1, EDGE_MM], [detail(I, G), 3]), skip: 1 },
    },
    backReads: "hold-up",
  };
  let knit = await knitDesign(design, { crest, art });
  let report = inspect(knit);
  if (report.checks.some((c) => c.id === "loose" && c.level === "varning")) {
    const cleaned = await knitDesign(design, { crest, art }, { clean: true });
    const again = inspect(cleaned);
    if (again.checks.every((c) => c.id !== "loose" || c.level === "ok")) [knit, report] = [cleaned, again];
  }
  return {
    built: { design, uses: { crest: Boolean(crest), portrait: false, art: true }, consent: null },
    knit,
    report,
    front: `wordmarket ${found.name} med ${spec.variant ? variantLabel(spec.variant) : spec.club.name}`,
    back: [bm, bs].filter(Boolean).join(" / "),
  };
}

/** Crafts uppladdade fil i halsdukens garner: mörka partier i textens garn, ljusa i detaljens om det syns mot bottnen. */
async function scarfArt(spec: ScarfSpec) {
  const design = await designById(spec.design.id).catch(() => null);
  const art = design ? await designArt(design) : null;
  if (!art) return null;
  const { ground, ink, accent } = spec.idea.colors;
  const second = contrast(accent, ground) >= 60 && deltaE(accent, ink) > 20 ? accent : null;
  return (await tintArt(art, ink, second, 1200)).png;
}

/**
 * Klubben som stickas: som förut ur stickmotorns uppslag. Har klubben ett eget godkänt märke i klubbregistret, eller finns
 * den bara där, stickas märket och namnet som sparades med produkten.
 */
async function stickklubb(spec: ScarfSpec): Promise<Pick<ScarfClub, "club" | "crest"> | null> {
  const k = spec.profil ? await sparadKlubb(spec.club.id, spec.profil) : null;
  if (!k?.marke) return scarfClub(spec.knitRef);
  const png = await readAsset(loggaAdress(k.id, k.marke));
  if (!png) return null;
  const crest = await forKnitting(png);
  const farger = await crestColors(crest);
  const org = { id: k.id, name: k.name, city: k.ort ?? "", category: k.sports?.[0] || "Idrott", group: "idrott" as const, ...(k.founded ? { founded: k.founded } : {}) };
  return { club: clubOf(org, paletteOf(farger, [...k.colors]), farger), crest: png };
}

const MARKESFEL: Stickad["report"]["checks"][number] = { id: "marke", level: "varning", title: "Märket syns inte", note: "Färgpaketets garner skiljer inte märkets färger åt." };

/**
 * Stickar halsduken ur specifikationen: klubbens märke och märkets färger från stickmotorns klubbuppslag, garnerna från
 * klubbens färger. Wordmarket och filen faller tillbaka på den klassiska halsduken om de inte klarar stickeriets regler;
 * då står skälet i `note`.
 */
async function knitScarf(spec: ScarfSpec): Promise<Knit> {
  // En halsduk ur halsduksagenten eller generatorn stickas av deras egen väg, med sina egna garner.
  if (spec.pattern?.type === "sparad") return stickaSparad(spec.pattern.halsduk, spec.idea);
  const paket = spec.garn?.paket ? await paketversion(spec.garn.paket.id, spec.garn.paket.version) : null;
  if (spec.garn?.paket && !paket) throw new Error(`Färgpaketet ${spec.garn.paket.namn} finns inte längre`);
  if (!paket) return stickaMotivet(spec, null);
  const r = await stickaMotivet(spec, paket);
  // Bara paketets garner i stickfilen, och kontrollen på den som den blir.
  const knit = iPaketet(r.knit, paket.garner);
  const kontroll = knit === r.knit ? r.report : inspect(knit);
  const report = r.markesfel ? { ...kontroll, ok: false, checks: [MARKESFEL, ...kontroll.checks] } : kontroll;
  return { ...r, knit, report, garner: garnlistan(knit.palette, paket.garner) };
}

const senasteStickade = new Map<string, Promise<Knit>>();
/** Samma stickning till kontrollen och förhandsbilden, som begärs strax efter varandra. Stickfilen stickas alltid om. */
function knitScarfDelad(spec: ScarfSpec): Promise<Knit> {
  const { note, stopp: _stopp, ...utan } = spec;
  void _stopp;
  const nyckel = JSON.stringify(scarfKey(utan));
  let r = senasteStickade.get(nyckel);
  if (!r) {
    r = knitScarf(utan);
    senasteStickade.set(nyckel, r);
    if (senasteStickade.size > 8) senasteStickade.delete(senasteStickade.keys().next().value!);
    r.catch(() => senasteStickade.delete(nyckel));
  }
  return note ? r.then((k) => ({ ...k, note: k.reserv ?? note })) : r;
}

async function stickaMotivet(spec: ScarfSpec, paket: Paket | null): Promise<Knit> {
  const found = await stickklubb(spec);
  if (!found) throw new Error(`Hittar inte ${spec.club.name} för stickningen`);
  const colors = spec.idea.colors;
  // I ett färgpaket räknas färgerna i märket som stickas, så att de hamnar i varsitt garn när paketet har det.
  const marke = found.crest;
  const egna = paket && marke ? await markesfarger(marke) : [];
  const markets = egna.length ? egna : found.club.crestColors;
  const farger = [...new Set([...spec.club.colors, ...markets].map((h) => h.toUpperCase()))];
  const club = { ...found.club, palette: spec.yarns.map((hex) => ({ name: hex, hex })), ...(paket ? { crestColors: somGarner(markets, paket.garner) } : {}) };
  const syns = marke ? async (garner: string[]) => (await markesform(marke, garner)) >= MARKET_SYNS : undefined;
  // Den klassiska stickar märket i vitt och svart också, när halsduken har dem.
  const neutrala = Object.values(colors).filter((h) => deltaE(h, "#FFFFFF") < 8 || deltaE(h, "#0A0A0A") < 8);
  const synsKlassisk = syns ? (garner: string[]) => syns([...garner, ...neutrala]) : undefined;
  const granser = paket ?? MASKINENS;
  let note = spec.note;
  let reserv: string | undefined;
  const pattern = spec.pattern;
  if (pattern?.type === "ordmall") {
    const r = await knitWithin(club, colors, (c) => knitWordmark(spec, pattern, c, found.crest, paket), granser, syns).catch((e) => {
      console.error("poc/build halsduk wordmark", spec.club.id, e instanceof Error ? e.message : e);
      return null;
    });
    if (r?.best) return { ...r.best, farger, ...(r.markesfel ? { markesfel: true } : {}) };
    note = reserv = "Wordmarket klarade inte stickeriets kontroll på halsduken, så den stickas som klassisk klubbhalsduk.";
  } else if (pattern?.type === "fil") {
    const art = await scarfArt(spec);
    const r = art ? await knitWithin(club, colors, (c) => knitIdea(c, spec.idea, { crest: found.crest, art }), granser, synsKlassisk) : null;
    if (r?.best) return { ...r.best, farger, ...(r.markesfel ? { markesfel: true } : {}) };
    note = reserv = art ? "Motivet klarade inte stickeriets kontroll på halsduken, så den stickas som klassisk klubbhalsduk." : "Designens fil saknas, så halsduken stickas som klassisk klubbhalsduk.";
  }
  const idea: ScarfIdea = pattern?.type === "fil" ? { ...spec.idea, recipe: "klassisk", art: null, front: { main: spec.idea.front.main, sub: "" } } : spec.idea;
  const r = await knitWithin(club, colors, (c) => knitIdea(c, idea, { crest: found.crest }), granser, synsKlassisk);
  return { ...(r.best ?? r.last), farger, ...(r.markesfel ? { markesfel: true } : {}), ...(note ? { note } : {}), ...(reserv ? { reserv } : {}) };
}

/**
 * Halsdukens sida som den ser ut stickad, liggande på genomskinlig botten med fransarna, `bredd` px bred: motivet för
 * en stickad yta i bildmallarna (lib/bildmallar). Samma stickning som förhandsbilden och stickfilen.
 */
export async function scarfYta(spec: ScarfSpec, bredd: number, sida: 0 | 1 = 0): Promise<Buffer> {
  const { knit } = await knitScarfDelad(spec);
  return facePreview(knit.faces[sida] ?? knit.faces[0], knit.palette, bredd);
}

/** Förhandsbilden av klubbens halsduk: framsidan (eller med `sida` 1 baksidan) liggande, diagonalt i en kvadrat på ljus botten. */
export async function scarfPreview(spec: ScarfSpec, size: number, sida: 0 | 1 = 0): Promise<Buffer | null> {
  const { knit } = await knitScarfDelad(spec);
  const face = await facePreview(knit.faces[sida] ?? knit.faces[0], knit.palette, Math.round(size * 1.25));
  const turned = await sharp(face).rotate(-32, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const fitted = await sharp(turned).resize(Math.round(size * 0.92), Math.round(size * 0.92), { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  return sharp({ create: { width: size, height: size, channels: 3, background: "#F2F2F0" } })
    .composite([{ input: fitted.data, left: Math.round((size - fitted.info.width) / 2), top: Math.round((size - fitted.info.height) / 2) }])
    .jpeg({ quality: 86 })
    .toBuffer();
}

/**
 * Stick on demand (lib/poc/personlig.ts): den godkända halsduken med kundens namn och nummer, eller egna text, på baksidan. Framsidan,
 * märket, garnerna, typsnittet och mönstret är den godkända halsdukens; bara baksidans två rader byts.
 */
export function personligSpec(spec: ScarfSpec, p: { namn: string; nummer?: string; text?: string }): ScarfSpec {
  // Kundens egen text: den första raden stor, den andra under den, som namnet och numret.
  const [main, sub] = p.text ? p.text.split("\n") : [p.namn, p.nummer];
  return { ...spec, idea: { ...spec.idea, back: { main, sub: sub ?? "" } } };
}

/**
 * Stickeriets kontroll för en halsduk ur specifikationen, utan paketet: klarar den reglerna (inga varningar, högst fyra
 * garner per varv)? Samma stickning som stickfilen görs med (lib/poc/personlig.ts använder den för stick on demand).
 */
export async function scarfKontroll(spec: ScarfSpec): Promise<{ ok: boolean; garnerPerVarv: number; varningar: string[]; note?: string }> {
  const r = await knitScarfDelad(spec);
  const paket = spec.garn?.paket ? await paketversion(spec.garn.paket.id, spec.garn.paket.version) : null;
  const varningar = r.report.checks.filter((c) => c.level === "varning").map((c) => `${c.title}: ${c.note}`);
  return { ok: fine(r, granserna(spec, paket)), garnerPerVarv: r.report.maxColorsPerRow, varningar, ...(r.note ? { note: r.note } : {}) };
}

export type Stickkontroll = {
  ok: boolean;
  /** Varför den stoppas, som en mening. */
  skal?: string;
  garnerPerVarv: number;
  /** Garnerna som stickas: hex, och namn och kod ur färgpaketet. */
  garner: { hex: string; namn?: string; kod?: string }[];
  /** Klubbens och märkets färger som ligger långt från sitt garn i paketet. */
  langt: Avvikelse[];
  /** Utan färgpaket: klubbens egna garner skiljer inte märkets färger åt. Med ett paket stoppas halsduken i stället. */
  market?: boolean;
  note?: string;
};

const kontroller = new Map<string, Promise<Omit<Stickkontroll, "note"> & { reserv?: string }>>();
/**
 * Stickeriets kontroll av en halsduk i flödet, med ett skäl som går att visa. Samma halsduk stickas bara en gång för
 * kontrollen: beskedet sparas bredvid förhandsbilderna, och de räknas om när stickningen ändras (PREVIEW_VERSION).
 */
export async function stickkontroll(spec: ScarfSpec): Promise<Stickkontroll> {
  // Skälet till en klassisk halsduk (`note`) ändrar inte stickningen.
  const { note: _note, stopp: _stopp, ...utan } = spec;
  void [_note, _stopp];
  const nyckel = createHash("sha256").update(JSON.stringify([PREVIEW_VERSION, MOCKUP_VERSION, "stickkontroll", ...(spec.pattern?.type === "sparad" ? [SPARADS] : []), ...scarfKey(utan)])).digest("hex").slice(0, 40);
  let hit = kontroller.get(nyckel);
  if (!hit) {
    const fil = path.join(CACHE_DIR, `${nyckel}.json`);
    hit = (async () => {
      const sparad = await readFile(fil, "utf8").then((t) => JSON.parse(t) as Awaited<NonNullable<typeof hit>>).catch(() => null);
      if (sparad) return sparad;
      const r = await limited(() => knitScarfDelad(utan));
      const paket = spec.garn?.paket ? await paketversion(spec.garn.paket.id, spec.garn.paket.version) : null;
      const g = granserna(spec, paket);
      const varning = r.report.checks.find((c) => c.level === "varning");
      const skal = varning
        ? `${varning.title}. ${varning.note}`
        : r.report.maxColorsPerRow > g.perVarv
          ? `${r.report.maxColorsPerRow} garner på samma varv, och stickeriet tar högst ${g.perVarv}.`
          : anvandaGarner(r) > g.perHalsduk
            ? `${anvandaGarner(r)} garner, och färgpaketet tar högst ${g.perHalsduk}.`
            : undefined;
      const ut = {
        ok: fine(r, g),
        ...(skal ? { skal } : {}),
        garnerPerVarv: r.report.maxColorsPerRow,
        garner: r.report.yarns.flatMap((y, i) => (y.stitches > 0 ? [{ hex: y.hex, ...(r.garner?.[i] ? { namn: r.garner[i].namn, kod: r.garner[i].kod } : {}) }] : [])),
        langt: paket ? avvikelser(r.farger ?? [], paket.garner) : [],
        ...(!paket && r.markesfel ? { market: true } : {}),
        ...(r.reserv ? { reserv: r.reserv } : {}),
      };
      await mkdir(CACHE_DIR, { recursive: true });
      const tmp = `${fil}.${process.pid}.${Date.now()}`;
      await writeFile(tmp, JSON.stringify(ut));
      await rename(tmp, fil);
      return ut;
    })();
    kontroller.set(nyckel, hit);
    if (kontroller.size > 5000) kontroller.delete(kontroller.keys().next().value!);
    hit.catch(() => kontroller.delete(nyckel));
  }
  const { reserv, ...k } = await hit;
  const note = reserv ?? spec.note;
  return { ...k, ...(note ? { note } : {}) };
}

/** Det som avgör hur halsduken blir, för förhandsbildens cache: allt utom designens id och namn (utom för en fil). */
export const scarfKey = (spec: ScarfSpec) => [spec.club, spec.yarns, spec.idea, spec.pattern ?? null, spec.note ?? null, spec.pattern?.type === "fil" ? spec.design.id : null, spec.variant ?? null, ...(spec.profil ? [spec.profil] : []), ...(spec.garn ? [[spec.garn.paket?.id, spec.garn.paket?.version, spec.garn.niva?.ingar]] : [])];

// ── Förhandsbilder på disk ──────────────────────────────────────────────────

const CACHE_DIR = path.join(process.cwd(), ".data", "poc", "previews");
const pending = new Map<string, Promise<Buffer | null>>();
/** Högst tre bilder ritas samtidigt; en förhandsvisning av många klubbar köar resten. */
const PARALLEL = 3;
let running = 0;
const waiting: (() => void)[] = [];
async function limited<T>(job: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL) await new Promise<void>((go) => waiting.push(go));
  running++;
  try {
    return await job();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** Ritar en förhandsbild en gång per innehåll och sparar den; samtidiga anrop för samma bild väntar på samma ritning. */
export function cachedImage(parts: unknown[], make: () => Promise<Buffer | null>): Promise<Buffer | null> {
  const key = createHash("sha256").update(JSON.stringify([PREVIEW_VERSION, MOCKUP_VERSION, ...parts])).digest("hex").slice(0, 40);
  const hit = pending.get(key);
  if (hit) return hit;
  const file = path.join(CACHE_DIR, `${key}.jpg`);
  const run = (async () => {
    const saved = await readFile(file).catch(() => null);
    if (saved) return saved;
    const made = await limited(make);
    if (!made) return null;
    await mkdir(CACHE_DIR, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}`;
    await writeFile(tmp, made);
    await rename(tmp, file);
    return made;
  })().finally(() => pending.delete(key));
  pending.set(key, run);
  return run;
}

// ── Produktionsfilerna ──────────────────────────────────────────────────────

/** `fel` står på arbetsordern: produkterna vars filer inte gick att bygga (lib/poc/orders.ts larmar om dem). */
export type BuiltFile = { name: string; label: string; data: Buffer; /** Orderraderna filen hör till, när den inte gäller hela produkten: namn och nummer (lib/namn/filer.ts). */ lineIds?: string[]; fel?: { clubProductId: string; title: string; text: string }[] };
type Made = { files: BuiltFile[]; about: string[]; /** Något som saknas i filerna fast resten gick att bygga: ger ett larm, och filerna görs om nästa gång. */ fel?: string };

const SCARF_LABELS: [RegExp, string][] = [
  [/\.bmp$/, "Stickfil, BMP 240 × 1 210"],
  [/-korrektur\.png$/, "Korrektur"],
  [/^garn\.csv$/, "Garnlista"],
  [/^stickorder\.json$/, "Stickorder, maskinläsbar"],
  [/^stickorder\.pdf$/, "Stickorder"],
  [/\.txt$/i, "Läs mig"],
];

/** Stickpaketet för halsduken: stickfilen, korrekturen, garnlistan och stickordern. */
/** Designens version (krav 7.2): 1 för en design utan tidigare versioner. */
export async function designVersion(id: string): Promise<number> {
  const [r] = await query<{ version: number }>("SELECT version FROM designs WHERE id = $1", [id]).catch(() => []);
  return Number(r?.version ?? 1) || 1;
}

export async function scarfPackage(spec: ScarfSpec, date: string) {
  const [r, version] = await Promise.all([knitScarf(spec), spec.design.id ? designVersion(spec.design.id) : null]);
  const why = r.note ? `${spec.idea.why} ${r.note}` : spec.pattern?.type === "ordmall" ? `Crafts design ”${spec.design.name}” med klubbens namn i wordmarkets typografi.` : spec.idea.why;
  const pack = await buildPackage({ club: spec.club.name, title: spec.idea.title, why, front: r.front, back: r.back, consent: r.built.consent, knit: r.knit, report: r.report, date, pdf: htmlToPdf, ...(version && spec.design.name ? { version: `${spec.design.name}, version ${version}` } : {}), ...(r.garner && spec.garn?.paket ? { garner: { paket: spec.garn.paket.namn, lista: r.garner } } : {}) });
  return { r, pack };
}

async function scarfFiles(spec: ScarfSpec, date: string): Promise<Made> {
  // Stickordern ritas av serverns webbläsare. Startar den inte lämnas paketet utan PDF: ett försök till, annars ett larm.
  const harOrder = (p: Awaited<ReturnType<typeof scarfPackage>>) => p.pack.files.some((f) => f.name === "stickorder.pdf");
  let paket = await scarfPackage(spec, date);
  if (!harOrder(paket)) paket = await scarfPackage(spec, date);
  const { r, pack } = paket;
  return {
    ...(harOrder(paket) ? {} : { fel: "Stickordern (PDF) saknas" }),
    files: pack.files.map((f) => ({ name: f.name, label: SCARF_LABELS.find(([re]) => re.test(f.name))?.[1] ?? f.what, data: f.data })),
    about: [
      `Jacquardstickad halsduk, ${r.knit.palette.length} garner: ${r.garner ? r.garner.map((g) => `${g.namn}${g.kod ? ` ${g.kod}` : ""} (${g.hex})`).join(", ") : r.knit.palette.join(", ")}`,
      ...(r.garner && spec.garn?.paket ? [`Färgpaket: ${spec.garn.paket.namn}${spec.garn.niva?.namn ? `, nivå ${spec.garn.niva.namn}` : ""}`] : []),
      `Framsida: ${r.front}. Baksida: ${r.back}.`,
      ...(r.note ? [`Obs: ${r.note}`] : []),
      `Kontroll: ${r.report.ok ? "klar för stickning" : "se varningarna i LAS-MIG.txt"}, högst ${r.report.maxColorsPerRow} garner per varv`,
    ],
  };
}

/** Produktens egna produktionsfiler, som i en order: stickpaketet för en halsduk och tryckfilerna för ett plagg. */
export const produktionsfiler = async (spec: ProductSpec, date: string): Promise<{ name: string; data: Buffer }[]> => (spec.kind === "halsduk" ? await scarfFiles(spec, date) : await garmentFiles(spec)).files;

const describe = (job: MadeJob) => [
  `${job.methodLabel}, ${job.placement.toLowerCase()}, ${job.sizeMm.map((v) => Math.round(v)).join(" × ")} mm`,
  ...(job.inks.length ? [`Färger: ${job.inks.map((i) => `${i.name} ${i.hex} (${i.pantone})`).join(", ")}`] : []),
  ...job.notes,
];

/** Färgerna i ett wordmark som trycks: bokstävernas och formernas (inte bottnens) plus en för märket. */
function inkCount(svg: string, paper: string) {
  const fills = new Set([...svg.matchAll(/fill="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1].toUpperCase()).filter((c) => c !== paper.toUpperCase()));
  return fills.size + (svg.includes("<image") ? 1 : 0);
}

async function garmentFiles(spec: GarmentSpec): Promise<Made> {
  const base = baseById(spec.product.baseId);
  if (!base) throw new VisaFel(`Plagget ${spec.product.baseId} finns inte i katalogen`);
  if (spec.print.egen) return egnaProduktfiler(spec);
  const { method } = spec.print;
  const sizeCm = tryckCm(spec);
  const garment = spec.product.garment;
  if (spec.design.type === "ordmall") {
    const wm = spec.design.wordmark;
    const variant = spec.design.variant;
    const compact = sizeCm <= SMALL_PRINT_CM;
    const sparad = { profil: spec.profil, typsnitt: spec.design.typsnitt, delar: spec.design.delar };
    // En produkt som sparats med klubbens uppgifter eller typsnitt trycks alltid med dem, som i mockupen.
    const club = spec.profil ? await sparadKlubb(spec.club.id, spec.profil) : await ritklubb(spec.club.id).catch(() => null);
    const egen = Boolean(spec.profil || spec.design.typsnitt || spec.design.delar);
    if (club && (egen || (!wm.names?.[spec.club.id] && (variant || !standardLook(garment, club.colors))))) {
      // Plagg i en färg som inte är vit eller svart, eller en variant: wordmarket ritas för färgen och med variantens
      // texter, som i mockupen.
      const art = await garmentWordmark(wm.template, spec.club.id, garment, compact, 3543, variant, sparad);
      if (!art) throw new VisaFel(`Wordmarket ${wm.template} gick inte att rita för ${spec.club.name}`);
      const info = METHOD_INFO[method];
      const colors = info.fixedColors ?? Math.min(info.maxColors, Math.max(1, inkCount(art.svg, paletteFor(art.look.colors, art.look.variant).paper)));
      const meta = await sharp(art.png).metadata();
      const placement = fitPlacement(base, { method, colors, shape: "original" as const, zone: spec.print.zone, sizeCm }, (meta.width || 1) / (meta.height || 1));
      const slug = `${fileSlug(spec.club.name)}-${wm.template}${variant ? `-${fileSlug(variantLabel(variant))}` : ""}`;
      const job = await makeJob({ club: spec.club.name, palette: art.look.colors, product: base, color: garment, placement, art: art.png, slug });
      const texts = variant ? [`Texter: ${[variant.main && `huvudrad ”${variant.main}”`, variant.sub && `underrad ”${variant.sub}”`].filter(Boolean).join(", ")}`] : [];
      return { files: [...job.files.map((f) => ({ name: f.name, label: f.label, data: f.data })), { name: `${slug}-original.svg`, label: "Original, vektor", data: Buffer.from(art.svg) }], about: [...describe(job), ...texts] };
    }
    const names = wm.names?.[spec.club.id];
    const q = { template: wm.template, club: spec.club.id, name1: names?.name1, name2: names?.name2, team: wm.team, player: wm.player, number: wm.number, icon: wm.icon, ornament: wm.ornament, worn: Boolean(wm.worn), compact, variant: "light" as const, size: 3543, format: "png" as const };
    const w = await wordmarkJob(q, base, method, sizeCm, garment);
    if (!w) throw new VisaFel(`Wordmarket ${wm.template} gick inte att rita för ${spec.club.name}`);
    return { files: [...w.job.files.map((f) => ({ name: f.name, label: f.label, data: f.data })), { name: `${w.slug}-original.svg`, label: "Original, vektor", data: w.svg }], about: describe(w.job) };
  }
  const design = await designById(spec.design.id);
  const art = design ? await designArt(design) : null;
  if (!art) throw new VisaFel(`Konstverket i designen ${spec.design.name} saknas`);
  const club = await clubArtwork(art, spec.club, garment, 3000, spec.profil, spec.design.delar?.stor);
  const meta = await sharp(club).metadata();
  const colors = METHOD_INFO[method].fixedColors ?? Math.min(METHOD_INFO[method].maxColors, inksFor(spec.club.colors, garment)[1] ? 3 : 2);
  const placement = fitPlacement(base, { method, colors, shape: "original" as const, zone: spec.print.zone, sizeCm }, (meta.width || 1) / (meta.height || 1));
  const job = await makeJob({ club: spec.club.name, palette: spec.club.colors, product: base, color: garment, placement, art: club, slug: `${fileSlug(spec.club.name)}-${fileSlug(spec.design.name) || "design"}` });
  return { files: job.files.map((f) => ({ name: f.name, label: f.label, data: f.data })), about: describe(job) };
}

/**
 * Motivet som trycks, ritat för klubben och för plaggets färg: wordmarket som vektor och som bild, eller den uppladdade
 * filen som bild. Samma motiv som mockupen visar (`garmentMockup`), i tryckstorlek.
 */
/** Tryckets bredd i cm med justeringen: ytans bredd gånger skalan. Utan justering exakt som förut. */
export const tryckCm = (spec: GarmentSpec) => (spec.print.justering?.skala ? Math.round(spec.print.sizeCm * spec.print.justering.skala * 10) / 10 : spec.print.sizeCm);

export async function garmentArt(spec: GarmentSpec, size = 3543): Promise<{ png: Buffer; svg?: string } | null> {
  if (spec.print.egen) return egetUnderlag(spec);
  const garment = spec.product.garment;
  if (spec.design.type === "ordmall") {
    const art = await garmentWordmark(spec.design.wordmark.template, spec.club.id, garment, tryckCm(spec) <= SMALL_PRINT_CM, size, spec.design.variant, { profil: spec.profil, typsnitt: spec.design.typsnitt, delar: spec.design.delar });
    return art ? { png: art.png, svg: art.svg } : null;
  }
  const design = await designById(spec.design.id);
  const art = design ? await designArt(design) : null;
  return art ? { png: await clubArtwork(art, spec.club, garment, 3000, spec.profil, spec.design.delar?.stor) } : null;
}

const memo = new Map<string, Promise<BuiltFile[]>>();
const PRODUCER_LABEL = { tryckeri: "Tryckeriet", stickeri: "Stickeriet" } as const;

/**
 * Produktionsfilerna till ett jobb: en arbetsorder med raderna, och för varje klubbprodukt i jobbet dess filer –
 * stickpaketet (stickfil BMP 240 × 1 210, korrektur, garnlista) för halsdukar och tryckfilerna för plagg. Filnamnen
 * börjar med produktens nummer i jobbet ("01-…"), så att de är unika. Samma jobb byggs bara en gång åt gången.
 */
export function jobFiles(job: Pick<ProductionJob, "id" | "orderNumber" | "producer" | "lineIds" | "createdAt">, lines: OrderLine[], products: ClubProduct[]): Promise<BuiltFile[]> {
  const mine = job.lineIds.length ? lines.filter((l) => job.lineIds.includes(l.id)) : lines;
  const key = createHash("sha256")
    .update(JSON.stringify([job.id, job.orderNumber, job.createdAt, mine.map((l) => [l.id, l.clubProductId, l.size, l.qty, ...(l.personlig ? [l.personlig] : [])]), products.filter((p) => mine.some((l) => l.clubProductId === p.id)).map((p) => [p.id, p.spec])]))
    .digest("hex");
  let hit = memo.get(key);
  if (!hit) {
    hit = buildJobFiles(job, mine, products);
    memo.set(key, hit);
    if (memo.size > 12) memo.delete(memo.keys().next().value!);
    // Gick något inte att bygga sparas inte resultatet: nästa fråga försöker igen.
    hit.then((f) => f.some((x) => x.fel?.length) && memo.delete(key)).catch(() => memo.delete(key));
  }
  return hit;
}

/** En grupp per produkt, och för stick on demand en per namn: varje personifierad halsduk får sin egen stickfil. */
export const filgrupp = (l: Pick<OrderLine, "clubProductId" | "kind" | "personlig">) => `${l.clubProductId}${l.personlig && l.kind === "halsduk" ? `\n${JSON.stringify(l.personlig)}` : ""}`;

async function buildJobFiles(job: Pick<ProductionJob, "id" | "orderNumber" | "producer" | "createdAt">, lines: OrderLine[], products: ClubProduct[]): Promise<BuiltFile[]> {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date(job.createdAt));
  const byId = new Map(products.map((p) => [p.id, p]));
  const groups = [...new Set(lines.map(filgrupp))];
  const files: BuiltFile[] = [];
  const sheet: string[] = [];
  const fel: NonNullable<BuiltFile["fel"]> = [];
  for (const [i, grupp] of groups.entries()) {
    const nr = String(i + 1).padStart(2, "0");
    const mineLines = lines.filter((l) => filgrupp(l) === grupp);
    const cpId = mineLines[0].clubProductId;
    const personlig = mineLines[0].kind === "halsduk" ? mineLines[0].personlig : undefined;
    const product = byId.get(cpId);
    const title = `${product?.title ?? mineLines[0]?.title ?? cpId}${personlig ? ` · ${personligText(personlig)}` : ""}`;
    const qty = mineLines.reduce((n, l) => n + l.qty, 0);
    sheet.push("", `${nr}  ${title} (${mineLines[0]?.sku ?? product?.sku ?? ""}), ${qty} st`);
    for (const l of mineLines) sheet.push(`    ${l.qty} × ${l.size ?? "One size"}${l.personlig && !personlig ? `, ${[l.personlig.namn, l.personlig.nummer].filter(Boolean).join(" ")}` : ""}`);
    const grund = product ? readSpec(product.spec) : null;
    const spec = grund?.kind === "halsduk" && personlig ? personligSpec(grund, personlig) : grund;
    try {
      if (!spec) throw new Error("Produkten saknar produktionsunderlag");
      const made = spec.kind === "halsduk" ? await scarfFiles(spec, date) : await garmentFiles(spec);
      const base = spec.kind === "plagg" ? baseById(spec.product.baseId) : undefined;
      if (base && spec.kind === "plagg") sheet.push(`    ${spec.print.egen ? "Egen produkt" : "Plagg"}: ${base.name}, ${(spec.color?.name ?? colorName(spec.product.garment)).toLowerCase()} (${spec.product.garment}), ${zoneLabel(base, spec.print.zone).toLowerCase()}`);
      if (spec.design.id && spec.design.name) sheet.push(`    Design: ${spec.design.name}, version ${await designVersion(spec.design.id)}`);
      sheet.push(...made.about.map((a) => `    ${a}`));
      sheet.push("    Filer:");
      for (const f of made.files) {
        const name = `${nr}-${f.name}`;
        files.push({ name, label: `${title}: ${f.label}`, data: f.data });
        sheet.push(`      ${name}`);
      }
      if (made.fel) {
        sheet.push(`      ${made.fel}`);
        fel.push({ clubProductId: cpId, title: product?.title ?? mineLines[0]?.title ?? cpId, text: made.fel });
      }
    } catch (e) {
      console.error("poc/build jobFiles", cpId, e instanceof Error ? e.message : e);
      // Ett programfel säger inget för den som läser larmet; det står i serverns logg.
      const text = !(e instanceof Error) ? "okänt fel" : e instanceof TypeError ? "Produktens underlag går inte att läsa" : e.message;
      sheet.push(`    Filerna kunde inte byggas: ${text}`);
      // Felet sparas i larmet, som ligger kvar när kundens uppgifter gallras: produktens namn, utan kundens text.
      fel.push({ clubProductId: cpId, title: product?.title ?? mineLines[0]?.title ?? cpId, text });
    }
  }
  // Namn och nummer på plaggen: en tryckfil per person, och ett blad för hela ordern med vem som får vad.
  const medNamn = lines.flatMap((l) => (l.kind === "plagg" && l.personlig ? [{ id: l.id, title: l.title, size: l.size, qty: l.qty, spec: byId.get(l.clubProductId)?.spec, personlig: l.personlig, cp: l.clubProductId }] : []));
  if (medNamn.length) {
    const namn = await (await import("@/lib/namn/filer")).namnfiler(medNamn, `Order ${job.orderNumber} · ${date}`);
    sheet.push("", "Namn och nummer:", ...namn.filer.map((f) => `    ${f.name}`), ...namn.fel.map((f) => `    Filen kunde inte byggas: ${f.text}`));
    files.push(...namn.filer.map((f) => ({ name: f.name, label: f.label, data: f.data, lineIds: f.rad ? [f.rad] : medNamn.map((l) => l.id) })));
    for (const f of namn.fel) fel.push({ clubProductId: medNamn.find((l) => l.id === f.rad)!.cp, title: medNamn.find((l) => l.id === f.rad)!.title, text: f.text });
  }
  const head = [`Arbetsorder ${job.orderNumber}`, `${PRODUCER_LABEL[job.producer]} · jobb ${job.id} · ${date}`, "", `${lines.reduce((n, l) => n + l.qty, 0)} st i ${groups.length} ${groups.length === 1 ? "produkt" : "produkter"}:`];
  return [{ name: "arbetsorder.txt", label: "Arbetsorder", data: Buffer.from([...head, ...sheet, ""].join("\r\n")), ...(fel.length ? { fel } : {}) }, ...files];
}
