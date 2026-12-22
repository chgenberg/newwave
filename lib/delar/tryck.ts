import { kontrast } from "@/lib/namn/tryck";
import { zonesFor } from "@/lib/newwave/marking";
import { type Lagerplats, paletteFor, saknadeTecken, textFill } from "@/lib/newwave/wordmark/render";
import type { ColorSlot, Layer, ShapeKind } from "@/lib/newwave/wordmark/schema";
import { SMALL_PRINT_CM } from "@/lib/newwave/wordmark/spec";
import { designArt, designById, egenDelram, filensDelar, garmentWordmark, type GarmentSpec, slotTexts, tryckCm } from "@/lib/poc/build";
import { baseById } from "@/lib/poc/catalog";
import { medTypsnitt } from "@/lib/register/typsnitt";
import { type Del, type Delar, type Delfarg, DELFARGER, delnycklar, medDelar, type Uppsattning } from "./regler";

/**
 * Tryckets delar på en klubbs plagg, till redigeringen (New Waves krav U2 3.3): motivet som det trycks, var varje del
 * ligger, färgerna klubben har, måtten i centimeter och det som inte går att tillverka. Samma ritning som mockupen och
 * tryckfilen (lib/poc/build.ts `garmentWordmark`).
 */

/** Text på plagg ska vara minst så här hög för att gå att trycka. En rad som är mindre i designen får inte krympa mer. */
export const MINSTA_TEXT_CM = 0.8;
/** Bokstäver mot det de ligger på, samma gräns som motorn har för en svag andrafärg; former får vara svagare. */
const TEXT_KONTRAST = 2.5;
const FORM_KONTRAST = 1.3;

export type Delvy = {
  nyckel: string;
  slag: "text" | "marke" | "form" | "motiv";
  /** Radens text, eller vad delen är. */
  namn: string;
  /** Platsen i bilden, i andelar av den. Saknas när delen är dold. */
  ruta?: { x: number; y: number; w: number; h: number };
  /** Färgen nu, och färgerna som går att välja. Saknas för märket och för grafik med egna färger. */
  hex?: string;
  farger?: { id: Delfarg; hex: string }[];
  hojdCm?: number;
  /** Radens egen text, tom när den är klubbens. Saknas när variantens text står på raden. */
  text?: string;
};
export type Delproblem = { nyckel: string; fel: string };
export type Dellage = {
  /** Motivet som data-adress. */
  bild: string;
  kvot: number;
  /** Plaggets färg. */
  bakgrund: string;
  /** Wordmarkets lilla version, för små tryck. */
  liten: boolean;
  breddCm: number;
  hojdCm: number;
  delar: Delvy[];
  problem: Delproblem[];
};

const FORMER: Record<ShapeKind, string> = { checker: "Rutorna", stripes: "Ränderna", stars: "Stjärnorna", rule: "Linjen", diamond: "Romben", banner: "Banderollen", ring: "Ringen", disc: "Cirkeln", swash: "Svängen", shield: "Skölden", pill: "Kapseln", plate: "Plattan", laurel: "Lagerkransen", burst: "Strålarna", pennant: "Vimpeln", tail: "Svansen", bars: "Strecken" };
/** Fyllda former som en del kan ligga på: då är det formens färg som delen ska synas mot. Kapseln är bara en ram. */
const YTOR = new Set<ShapeKind>(["banner", "disc", "shield", "plate", "diamond", "pennant"]);

const ett = (n: number) => Math.round(n * 10) / 10;
/** I millimeter: "0,8 cm hög, ska vara minst 0,8 cm" säger inget. */
const mmText = (cm: number) => ett(cm * 10).toLocaleString("sv-SE");

/** Tryckets största mått på ytan, och bredden motivet får med sina proportioner. */
function tryckmatt(spec: GarmentSpec, kvot: number) {
  const base = baseById(spec.product.baseId);
  const max = base ? zonesFor(base).find((z) => z.id === spec.print.zone)?.maxCm : undefined;
  const bredd = Math.min(tryckCm(spec), max ? max[1] * kvot : Infinity);
  return { breddCm: ett(bredd), hojdCm: ett(bredd / kvot), bredd };
}

type Ruta = { x: number; y: number; w: number; h: number };
/** Så stor del av den minsta rutan som två delar har gemensamt. */
function overlapp(a: Ruta, b: Ruta) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
}

/** Designens plats på en egen produkt (lib/egna): emblemets botten i stället för plagget, och teknikens minsta text. */
type Egenram = NonNullable<Awaited<ReturnType<typeof egenDelram>>>;

export async function delarnasLage(spec: GarmentSpec): Promise<Dellage | null> {
  const ram = spec.print.egen ? await egenDelram(spec) : undefined;
  if (ram === null) return null;
  return spec.design.type === "ordmall" ? wordmarketsDelar(spec, spec.design, ram) : filensLage(spec, spec.design.id, spec.design.delar, ram);
}

/**
 * Ett wordmarks delar för klubben på en färg, utan ett plagg: för bildmallarna, där motivet bara visas och inget mått
 * ska gå att trycka. `cm` är wordmarkets bredd på bilden.
 */
export function wordmarketsDelarPa(w: { template: string; clubId: string; garment: string; cm: number; stor?: Uppsattning }): Promise<Dellage | null> {
  const design = { id: "", name: "", type: "ordmall" as const, wordmark: { template: w.template, icon: true, ornament: true }, ...(w.stor ? { delar: { stor: w.stor } } : {}) };
  // Med ramen given läses bara klubben ur specifikationen.
  const spec = { club: { id: w.clubId }, product: { garment: w.garment }, profil: "nu" } as unknown as GarmentSpec;
  return wordmarketsDelar(spec, design, { botten: w.garment, breddMm: w.cm * 10, minTextMm: 0, liten: false, enfargat: false } as Egenram);
}

async function filensLage(spec: GarmentSpec, designId: string, delar: Delar | undefined, ram?: Egenram): Promise<Dellage | null> {
  const design = await designById(designId);
  const art = design ? await designArt(design) : null;
  if (!art) return null;
  const garment = ram?.botten ?? spec.product.garment;
  const r = await filensDelar(art, spec.club, garment, 900, spec.profil, delar?.stor ?? {});
  const farger: { id: Delfarg; hex: string }[] = [{ id: "primary", hex: r.farger.a }, ...(r.farger.b ? [{ id: "secondary" as const, hex: r.farger.b }] : []), { id: "ink", hex: r.farger.ink }];
  const ruta = (nyckel: string) => r.rutor.find((x) => x.nyckel === nyckel);
  const { breddCm, hojdCm } = ram ? { breddCm: ett(ram.breddMm / 10), hojdCm: ett(ram.breddMm / 10 / r.kvot) } : tryckmatt(spec, r.kvot);
  return {
    bild: `data:image/png;base64,${r.png.toString("base64")}`,
    kvot: r.kvot,
    bakgrund: garment,
    liten: false,
    breddCm,
    hojdCm,
    delar: [
      { nyckel: "marke", slag: "marke", namn: "Märket", ruta: ruta("marke") },
      { nyckel: "motiv", slag: "motiv", namn: "Motivet", ruta: ruta("motiv"), ...(ram?.enfargat ? {} : { farger }), hex: farger.find((f) => f.id === delar?.stor?.motiv?.farg)?.hex ?? r.farger.a },
    ],
    problem: [],
  };
}

async function wordmarketsDelar(spec: GarmentSpec, design: Extract<GarmentSpec["design"], { type: "ordmall" }>, ram?: Egenram): Promise<Dellage | null> {
  const garment = ram?.botten ?? spec.product.garment;
  const liten = ram?.liten ?? tryckCm(spec) <= SMALL_PRINT_CM;
  const rita = (delar: Delar | undefined) => garmentWordmark(design.wordmark.template, spec.club.id, garment, liten, 0, design.variant, { profil: spec.profil, typsnitt: design.typsnitt, delar });
  const [nu, grund] = await Promise.all([rita(design.delar), rita(undefined)]);
  if (!nu || !grund) return null;
  const u: Uppsattning = (liten ? design.delar?.liten : design.delar?.stor) ?? {};
  const mall = medTypsnitt(nu.mall, design.typsnitt);
  const nycklar = delnycklar(mall.layers);
  const palett = paletteFor(nu.look.colors, nu.look.variant);
  // Raden som klubbens variant har en text för (steget Texter) skrivs inte om här.
  const variantens = slotTexts(mall, design.variant) ?? {};
  // Lagren i den ändrade ritningen saknar de dolda: numren räknas om till mallens.
  const synliga = nycklar.flatMap((k, i) => (u[k]?.dold ? [] : [i]));
  const andrad = medDelar(mall, u).layers;
  const plats = new Map<number, Lagerplats>(nu.ritad.lager.map((l) => [synliga[l.index], l]));
  const forut = new Map<number, Lagerplats>(grund.ritad.lager.map((l) => [l.index, l]));
  const { width: W, height: H } = nu.ritad;
  // Måtten på det som syns, utan ramens tomma kanter.
  const synligt = ({ lager, width, height }: typeof nu.ritad) => (lager.length ? { w: Math.max(...lager.map((l) => l.x + l.w)) - Math.min(...lager.map((l) => l.x)), h: Math.max(...lager.map((l) => l.y + l.h)) - Math.min(...lager.map((l) => l.y)) } : { w: width, h: height });
  const syns = synligt(nu.ritad);
  // På en egen produkt är det som syns så brett som ytan tillåter, på ett plagg hela wordmarket.
  const bredden = (r: typeof nu.ritad) => (ram ? (ram.breddMm / 10) * (r.width / synligt(r).w) : tryckmatt(spec, r.width / r.height).bredd);
  const [matt, mattForut] = [{ bredd: bredden(nu.ritad) }, { bredd: bredden(grund.ritad) }];
  const minstaText = ram ? ram.minTextMm / 10 : MINSTA_TEXT_CM;

  const fargval = (l: Layer): Delvy["farger"] => {
    if (l.kind !== "text" && l.kind !== "shape") return undefined;
    const hex = (s: ColorSlot) => (l.kind === "text" ? textFill(palett, s) : palett[s]);
    return DELFARGER.map((id) => ({ id, hex: hex(id) })).filter((f, i, alla) => alla.findIndex((x) => x.hex === f.hex) === i);
  };
  const delar: Delvy[] = [];
  const problem: Delproblem[] = [];
  for (const [i, l] of mall.layers.entries()) {
    // En rad utan text för klubben (inget grundandeår) och ett märke som saknas ritas inte och går inte att ändra.
    const f = forut.get(i);
    if (!f) continue;
    const p = plats.get(i);
    const ny = p ? andrad[synliga.indexOf(i)] : undefined;
    const nyckel = nycklar[i];
    const d: Del = u[nyckel] ?? {};
    const visad = ny ?? l;
    const farg = visad.kind === "text" ? textFill(palett, visad.color) : visad.kind === "shape" ? palett[visad.colors[0]] : undefined;
    const text = p?.text ?? f.text;
    const namn = l.kind === "text" ? (text ?? "") : l.kind === "icon" ? "Märket" : l.kind === "shape" ? FORMER[l.shape] : "Grafiken";
    const hojd = p?.versal ? (p.versal / W) * matt.bredd : undefined;
    // Det som delen ligger på, och som färgen ska synas mot: plagget, en form under den eller bokstävernas kontur.
    const former = !p
      ? []
      : [...plats].flatMap(([j, r]) => {
          const form = j < i ? andrad[synliga.indexOf(j)] : null;
          const mitt = { x: p.x + p.w / 2, y: p.y + p.h / 2 };
          return form?.kind === "shape" && YTOR.has(form.shape) && mitt.x > r.x && mitt.x < r.x + r.w && mitt.y > r.y && mitt.y < r.y + r.h ? [palett[form.colors[0]]] : [];
        });
    const kontur = visad.kind === "text" ? [visad.outline ?? []].flat().find((o) => palett[o.color] !== farg) : undefined;
    const mot = kontur ? palett[kontur.color] : (former.at(-1) ?? garment);
    const grans = l.kind === "text" ? TEXT_KONTRAST : FORM_KONTRAST;
    delar.push({
      nyckel,
      slag: l.kind === "text" ? "text" : l.kind === "icon" ? "marke" : "form",
      namn,
      ...(p ? { ruta: { x: p.x / W, y: p.y / H, w: p.w / W, h: p.h / H } } : {}),
      // Bara färger som syns går att välja. Konturen byter plats med färgen den får, så där går alla.
      ...(farg ? { hex: farg, farger: ram?.enfargat ? undefined : fargval(l)?.filter((f) => kontur || f.hex === farg || kontrast(f.hex, mot) >= grans) } : {}),
      ...(hojd ? { hojdCm: ett(hojd) } : {}),
      ...(l.kind === "text" && !variantens[l.slot] ? { text: d.text ?? "" } : {}),
    });
    if (d.text && !d.dold && l.kind === "text" && !variantens[l.slot]) {
      const saknas = await saknadeTecken(l.font, l.case === "upper" ? d.text.toLocaleUpperCase("sv-SE") : d.text);
      if (saknas.length) problem.push({ nyckel, fel: `Typsnittet saknar ${saknas.join(" ")}.` });
    }
    if (!p || !ny) continue;
    if (hojd && f.versal) {
      const innan = (f.versal / grund.ritad.width) * mattForut.bredd;
      if (hojd < minstaText - 0.005 && hojd < innan - 0.02) problem.push({ nyckel, fel: `”${namn}” blir ${mmText(hojd)} mm hög. Texten ska vara minst ${mmText(Math.min(minstaText, innan))} mm.` });
    }
    if ((d.farg || d.x || d.y) && farg && kontrast(farg, mot) < grans) problem.push({ nyckel, fel: `${l.kind === "text" ? `”${namn}”` : namn} syns för dåligt. Välj en annan färg.` });
  }
  // Rader och märke som hamnat på varandra.
  const tunga = [...plats].filter(([i]) => mall.layers[i].kind === "text" || mall.layers[i].kind === "icon");
  for (const [n, [i, a]] of tunga.entries())
    for (const [j, b] of tunga.slice(n + 1)) {
      const [fa, fb] = [forut.get(i), forut.get(j)];
      const mer = overlapp(a, b) - (fa && fb ? overlapp(fa, fb) : 0);
      const flyttad = [i, j].find((x) => u[nycklar[x]]);
      if (mer > 0.12 && flyttad !== undefined) problem.push({ nyckel: nycklar[flyttad], fel: "Två delar ligger på varandra." });
    }
  if (!tunga.length) problem.push({ nyckel: "", fel: "Visa minst en rad eller märket." });
  return {
    bild: `data:image/svg+xml;base64,${Buffer.from(nu.svg).toString("base64")}`,
    kvot: W / H,
    bakgrund: garment,
    liten,
    breddCm: ett((syns.w / W) * matt.bredd),
    hojdCm: ett((syns.h / W) * matt.bredd),
    delar,
    problem,
  };
}
