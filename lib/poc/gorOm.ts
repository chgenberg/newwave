import { cleanText, kortnamn, ortOf, STANDARD_VARIANT, type TextChoice, type VariantChoice } from "@/components/poc/craft/variants";
import { beskedOk, valetForYta } from "@/lib/nwg/val";
import { godkandaProfiler } from "@/lib/register/profil";
import { type Aktuell, aktuellKlubb, type Falt, FALTEN, frystKlubb, type RitKlubb, skillnad } from "@/lib/register/ritklubb";
import { klubbensTypsnitt } from "@/lib/register/typsnitt";
import { CLUB_COLOR, clubColors, clubDark, clubProductDrafts, type DraftOptions, type GarmentSpec, godkandaUtkast, type ProductSpec, readSpec, type StoppatUtkast } from "./build";
import { baseProduct, catalogProduct, sellable } from "./catalog";
import { foljMedMaterialet } from "./content";
import { query } from "./db";
import { medSparadeJusteringar } from "./justering";
import { type Bolag, type ClubProductDraft, designensBolag, getDesign, setClubProducts, upsertClubProducts } from "./store";
import type { ClubProduct } from "./types";

/**
 * "Klubbens uppgifter har ändrats" (New Waves krav U2 2.2 och 4.2): en publicerad produkt ritas som klubben var när den
 * skapades. Rättas klubbens namn, färger, märke, smeknamn eller typsnitt i registret syns det här, och produkten görs om
 * när någon väljer det: samma design, plagg, färg, tryckyta, justering och pris, med klubbens nya uppgifter. Den går
 * samma väg som en publicering, så bildgranskaren ser den och underlaget till New Wave byggs om av kön. Materialet till
 * klubben som inte är skickat följer med (./content.ts foljMedMaterialet).
 */

type Rad = ClubProduct & { spec: Record<string, unknown> };
const variantAv = (s: ProductSpec) => (s.kind === "halsduk" ? s.variant : s.design.type === "ordmall" ? s.design.variant : undefined);

/** Klubben som produkten ritas med: den sparade, eller för en äldre produkt klubben utan registrets profil. */
async function daVar(p: Rad, s: ProductSpec, nu: Aktuell): Promise<Pick<RitKlubb, "name" | "names" | "colors" | "marke" | "smeknamn" | "kortnamn">> {
  if (s.profil) {
    const k = await frystKlubb(p.clubId, s.profil);
    if (k) return k;
  }
  // En uppladdad design, och en klubb som bara finns i registret, ritas med namnet och färgerna i specifikationen.
  const ritad = s.kind === "plagg" && s.design.type === "ordmall" && nu.forut;
  return ritad ? { name: ritad.name, names: ritad.names, colors: ritad.colors } : { name: s.club.name, names: nu.klubb.names, colors: s.club.colors };
}

async function andratSedan(p: Rad, s: ProductSpec, nu: Aktuell, bolag: string): Promise<Falt[]> {
  const da = await daVar(p, s, nu);
  const jamfor = s.profil || (s.kind === "plagg" && s.design.type === "ordmall" && nu.forut) ? nu.klubb : { ...nu.klubb, colors: clubColors(nu.klubb.colors) };
  const falt = skillnad(da, jamfor);
  const texter = [variantAv(s)?.main, variantAv(s)?.sub].filter(Boolean);
  const anvands = (t?: string) => Boolean(t && texter.includes(cleanText(t)));
  if (anvands(da.smeknamn) && da.smeknamn !== nu.klubb.smeknamn) falt.push("smeknamn");
  if (anvands(da.kortnamn) && da.kortnamn !== nu.klubb.kortnamn) falt.push("kortnamn");
  const typ = s.kind === "plagg" && s.design.type === "ordmall" ? s.design.typsnitt : undefined;
  if (typ && JSON.stringify(typ) !== JSON.stringify((await klubbensTypsnitt(nu.klubb.typsnitt, bolag)).val)) falt.push("typsnitt");
  return falt;
}

export type Andrad = { id: string; clubId: string; designId: string; title: string; falt: Falt[] };
export const faltText = (f: readonly Falt[]) => f.map((x) => FALTEN[x]).join(", ").replace(/, ([^,]+)$/, " och $1");

/** De publicerade produkterna vars klubb har fått andra uppgifter sedan de skapades. */
export async function andradeProdukter(f: { bolag: Bolag; clubId?: string; clubIds?: string[]; ids?: string[] }): Promise<Andrad[]> {
  const profiler = await godkandaProfiler();
  // Bara klubbar med en godkänd profil, och produkter som sparats med en, kan ha ändrats.
  const rader = await query(
    `SELECT p.id, p.design_id, p.club_id, p.sku, p.title, p.variant, p.spec, d.company_id FROM club_products p JOIN designs d ON d.id = p.design_id
     WHERE p.status = 'publicerad' AND (p.club_id = ANY($1) OR p.spec ? 'profil') AND ($2::text IS NULL OR p.club_id = $2) AND ($3::text[] IS NULL OR p.id = ANY($3))
       AND ($4::text IS NULL OR d.company_id = $4) AND ($5::text[] IS NULL OR p.club_id = ANY($5))
     ORDER BY p.club_id, p.created_at, p.id`,
    [[...profiler.keys()], f.clubId ?? null, f.ids ?? null, f.bolag, f.clubIds ?? null],
  );
  const klubbar = new Map<string, Promise<Aktuell | null>>();
  const ut: Andrad[] = [];
  for (const r of rader) {
    const s = readSpec(r.spec as Record<string, unknown>);
    const clubId = String(r.club_id);
    if (!klubbar.has(clubId)) klubbar.set(clubId, aktuellKlubb(clubId));
    const nu = await klubbar.get(clubId)!;
    if (!s || !nu) continue;
    const falt = await andratSedan({ clubId, spec: r.spec } as Rad, s, nu, String(r.company_id));
    if (falt.length) ut.push({ id: String(r.id), clubId, designId: String(r.design_id), title: String(r.title), falt });
  }
  return ut;
}

/**
 * Texten i en variant som ett val igen: kom den från klubbens namn, smeknamn eller förkortning och det har ändrats
 * hämtas den nya därifrån. Annars står texten kvar som den är.
 */
function valet(text: string | undefined, da: Awaited<ReturnType<typeof daVar>>, nu: RitKlubb): TextChoice {
  if (!text) return { from: "mall" };
  const lika = (t?: string) => Boolean(t && cleanText(t) === text);
  const nyttNamn = da.name !== nu.name;
  if (lika(da.smeknamn) && nu.smeknamn && nu.smeknamn !== da.smeknamn) return { from: "smeknamn" };
  if ((lika(da.kortnamn) || lika(kortnamn(da.name))) && (nyttNamn || da.kortnamn !== nu.kortnamn)) return { from: "kortnamn" };
  if (lika(da.name) && nyttNamn) return { from: "namn" };
  if (lika(ortOf({ name: da.name })) && nyttNamn) return { from: "ort" };
  return { from: "egen", text };
}

/** New Waves färger har räknats om till sRGB: samma färg kan ha en något annan nyans i en äldre produkt. */
const sammaPlaggfarg = (a: GarmentSpec, b: GarmentSpec) => a.product.garment.toUpperCase() === b.product.garment.toUpperCase() || Boolean(a.color?.name && a.color.name === b.color?.name);

/** Plaggets färg när produkten görs om: den valda, den nya klubbfärgen om plagget var i klubbens gamla, annars den det har. */
function fargVal(sku: string, g: GarmentSpec, da: readonly string[], sammaFarger: boolean): Pick<DraftOptions, "colors" | "behall"> {
  const p = catalogProduct(sku);
  const base = p && baseProduct(p);
  const iKlubbfarg = !sammaFarger && p && base && clubDark(p, base, da)?.hex === g.product.garment.toUpperCase();
  const val = iKlubbfarg ? CLUB_COLOR : g.product.garment;
  return { ...(g.color?.how === "vald" ? { colors: { [sku]: val } } : {}), behall: { [sku]: { garment: g.product.garment, zone: g.print.zone, klubbfarger: da } } };
}

export type GjordOm = {
  gjorda: number;
  klubbar: number;
  /** Designerna som fick minst en produkt omgjord. */
  designer: string[];
  /** Stoppade av bildgranskaren, med designen: de ligger kvar i shoppen som de var. */
  stoppade: (StoppatUtkast & { designId: string })[];
  /** Produkter som inte gick att göra om, t.ex. för att plagget inte säljs längre. */
  hoppade: number;
  /** Omgjorda som fick ett plagg i en annan färg, för att trycket inte syntes på det förra med klubbens nya färger. */
  annanFarg: number;
};

/**
 * Gör om produkterna med klubbens nuvarande uppgifter och publicerar dem. Får produkten andra texter (ett nytt smeknamn)
 * blir den en ny rad, och den gamla tas ur shoppen – men bara när den nya blev godkänd.
 */
export async function gorOm(ids: string[], bolag: Bolag): Promise<GjordOm> {
  const rader = await query(
    `SELECT * FROM club_products WHERE id = ANY($1) AND status = 'publicerad' AND ($2::text IS NULL OR design_id IN (SELECT id FROM designs WHERE company_id = $2)) ORDER BY club_id, created_at`,
    [ids, bolag],
  );
  const ut: GjordOm = { gjorda: 0, klubbar: 0, designer: [], stoppade: [], hoppade: 0, annanFarg: 0 };
  const omgjorda = new Map<string, { id: string; designId: string }[]>();
  for (const r of rader) {
    const p = { id: String(r.id), clubId: String(r.club_id), sku: String(r.sku), designId: String(r.design_id), variant: String(r.variant ?? ""), spec: r.spec } as Rad;
    const [s, design, nu] = [readSpec(p.spec), await getDesign(p.designId, bolag), await aktuellKlubb(p.clubId)];
    if (!s || !design || !nu || !sellable(p.sku)) {
      ut.hoppade++;
      continue;
    }
    const da = await daVar(p, s, nu);
    const v = variantAv(s);
    const variant: VariantChoice = v ? { main: valet(v.main, da, nu.klubb), sub: valet(v.sub, da, nu.klubb) } : STANDARD_VARIANT;
    const plagg = s.kind === "plagg" ? s : null;
    const sammaFarger = !(await andratSedan(p, s, nu, (await designensBolag(p.designId)) ?? "")).includes("farger");
    const [nytt] = await clubProductDrafts(design, [p.clubId], [p.sku], {
      variants: { [p.clubId]: [variant] },
      ...(plagg ? { ...fargVal(p.sku, plagg, clubColors(da.colors), sammaFarger), zones: { [p.sku]: valetForYta(plagg.print.zone) } } : {}),
      ...(plagg?.design.type === "ordmall" && plagg.design.typsnitt ? { klubbensTypsnitt: true } : {}),
    });
    // En färg som någon valt och som inte finns kvar byts inte i tysthet.
    const ny = nytt && readSpec(nytt.spec);
    if (!nytt || (sammaFarger && plagg?.color?.how === "vald" && ny?.kind === "plagg" && ny.color?.how !== "vald")) {
      ut.hoppade++;
      continue;
    }
    const { ok, stoppade } = godkandaUtkast([medHavning(nytt, plagg)]);
    ut.stoppade.push(...stoppade.map((x) => ({ ...x, designId: p.designId })));
    if (!ok.length) continue;
    // Det justerade trycket hör till den förra raden: slås upp på dess variant och flyttas till den nya.
    const [med] = (await medSparadeJusteringar([{ ...ok[0], variant: p.variant }])).utkast;
    const [sparad] = await upsertClubProducts([{ ...med, variant: ok[0].variant, status: "publicerad" }]);
    if (sparad.id !== p.id) {
      if (r.custom_price) await setClubProducts({ ids: [sparad.id], bolag }, { priceSek: Number(r.price_sek), customPrice: true });
      if (r.price_eur != null) await setClubProducts({ ids: [sparad.id], bolag }, { priceEur: Number(r.price_eur) });
      await setClubProducts({ ids: [p.id], bolag }, { status: "borttagen" });
    }
    ut.gjorda++;
    if (plagg && ny?.kind === "plagg" && !sammaPlaggfarg(plagg, ny)) ut.annanFarg++;
    omgjorda.set(p.clubId, [...(omgjorda.get(p.clubId) ?? []), { id: p.id, designId: p.designId }]);
  }
  for (const [clubId, produkter] of omgjorda)
    await foljMedMaterialet(clubId, produkter).catch((e) => console.error("poc/gorOm material", clubId, e instanceof Error ? e.message : e));
  ut.klubbar = omgjorda.size;
  ut.designer = [...new Set([...omgjorda.values()].flat().map((p) => p.designId))];
  return ut;
}

/**
 * Ett stopp som en person hävt gäller plagget, färgen och ytan: är de desamma följer hävningen med. En egen produkt
 * stoppas för klubbens motiv, så där ska skälet också vara detsamma.
 */
function medHavning(nytt: ClubProductDraft, da: GarmentSpec | null): ClubProductDraft {
  const s = readSpec(nytt.spec);
  if (!da?.review?.havd || s?.kind !== "plagg" || !s.review || beskedOk(s.review.besked) || s.review.regel) return nytt;
  const samma = s.product.garment === da.product.garment && s.print.zone === da.print.zone && (!s.review.egen || s.review.skal === da.review.skal);
  return samma ? { ...nytt, spec: { ...s, review: { ...s.review, havd: da.review.havd } } } : nytt;
}
