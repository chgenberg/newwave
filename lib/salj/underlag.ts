import { markningFor } from "@/lib/ai/bolag";
import { paSpraket } from "@/lib/ai/lage";
import { klubbensBilder } from "@/lib/bildmallar/korning";
import { klubbensHalsdukar, listaMallar } from "@/lib/bildmallar/mallar";
import { allaPriser, prisFor, type SortimentRad, sortiment, villkor } from "@/lib/b2b/order";
import { kanaler, lankUr } from "@/lib/koppling/kanaler";
import { intersportPath } from "@/lib/intersport";
import { nwgMiljo } from "@/lib/miljo";
import { SITE } from "@/lib/newwave/site";
import { kategori, type Kategori } from "@/lib/oversikt/kategori";
import { catalogProduct } from "@/lib/poc/catalog";
import { aiBilderna, crestOf, listDrafts, titelDe } from "@/lib/poc/content";
import { aiBildFormat, godkannandenFor } from "@/lib/poc/material";
import { listClubProducts } from "@/lib/poc/store";
import type { ClubProduct } from "@/lib/poc/types";
import { isNwgBase, nwgNr, nwgZon } from "@/lib/nwg/bas";
import { readSpec } from "@/lib/poc/build";
import { METHOD_INFO } from "@/lib/newwave/marking";
import { egenGrupp } from "@/lib/egna/lager";
import { TEKNIK_NAMN } from "@/lib/egna/typer";
import { plaggFor, type RadPlagg } from "@/lib/b2b/plagg";
import { prisIValutan, type Sprak, sprakFor, valutaFor } from "@/lib/sprak";
import { type Argument, argumenten, argumentNyckel } from "./argument";
import { klubbenFor } from "./bild";
import { alltFinns, kanVaraPa, type PaBilden, plaggenPa } from "./passar";
import { fargenPa, metodenPa, pristext, saljTexter, storlekstext, ytanPa } from "./texter";
import { leveranstiden, uppgifter } from "./uppgifter";
import type { Bildkalla } from "./yta";

/**
 * Allt som säljmaterialet visar, läst när det visas: klubbens publicerade produkter med New Waves artikelnummer, färg,
 * storlekar och tryck, priserna i det slag man valt, de godkända bilderna, säljargumenten och beställningsuppgifterna.
 * Bara det som är godkänt följer med, och det som inte är känt utelämnas – aldrig "0 kr", aldrig ett påhittat värde.
 * Partnerns egna priser, rabatten och lagret finns inte här: materialet går vidare till andra.
 */

/** Priserna: klubbshoppens (med moms), bolagets prislista (utan moms), eller inga. */
export const PRISSLAG = ["butik", "lista", "inga"] as const;
export type Prisslag = (typeof PRISSLAG)[number];
export const isPrisslag = (v: unknown): v is Prisslag => PRISSLAG.includes(v as Prisslag);
export const PRISSLAG_NAMN: Record<Prisslag, string> = { butik: "Shoppens priser", lista: "Prislistan, exkl. moms", inga: "Inga priser" };

export type Vara = {
  id: string;
  sku: string;
  artikelnr?: string;
  titel: string;
  designId: string;
  design: string;
  kategori: Kategori;
  farg?: string;
  storlekar: string;
  tryck?: string;
  /** Tillvalet namn och nummer, när det är påslaget och går på produkten: samma besked som i shoppen och beställningen. */
  tillval?: string;
  minst: number;
  pris: string | null;
  bild: Bildkalla | null;
  argument: string[];
};
export type Miljobild = { id: string; kalla: Bildkalla; alt: string; /** AI-märkningen, när den ska stå under bilden. */ under?: string; liggande: boolean; /** Visar något som inte är med i valet, eller som inte går att jämföra (./passar.ts): går att välja till, men föreslås inte. */ annat?: true };
export type Kollektion = { id: string; namn: string; argument: string[] };
export type KlubbUnderlag = { id: string; namn: string; ort: string; land?: string; farger: string[]; sprak: Sprak; marke: Bildkalla | null; lank: string | null; varor: Vara[]; kollektioner: Kollektion[]; bilder: Miljobild[] };
export type Kontakt = { namn: string; epost: string; telefon: string };
export type Bestallning = { kontakt: Kontakt; villkor: string; leverans: string };
export type Underlag = { klubbar: KlubbUnderlag[]; sprak: Sprak; prisslag: Prisslag; bestallning: Record<Sprak, Bestallning> };

const cm = (n: number, sprak: Sprak) => n.toLocaleString(sprak === "de" ? "de-DE" : "sv-SE", { maximumFractionDigits: 1 });

/** Trycket i klartext: var det sitter, hur det görs och hur stort det är. Tryckfilen och våra egna id:n nämns inte. */
export function trycket(t: RadPlagg["tryck"], sprak: Sprak): string | undefined {
  if (!t) return undefined;
  const [yta, metod] = [ytanPa(t.yta, sprak), metodenPa(t.metod, sprak)];
  const matt = t.breddCm && t.hojdCm ? `${cm(t.breddCm, sprak)}\u00a0×\u00a0${cm(t.hojdCm, sprak)}\u00a0cm` : t.storlekCm ? `${cm(t.storlekCm, sprak)} cm ${sprak === "de" ? "breit" : "brett"}` : undefined;
  return [yta, metod === yta ? undefined : metod, matt].filter(Boolean).join(", ") || undefined;
}

const argumentPa = (alla: Map<string, Argument>, slag: "kollektion" | "produkt", ref: string, sprak: Sprak) => alla.get(argumentNyckel(slag, ref))?.[sprak] ?? [];

const finnsMarke = async (id: string, profil?: string): Promise<Bildkalla | null> => {
  const k = await klubbenFor(id, profil);
  return k && (await crestOf(k).catch(() => null)) ? { k: "marke", klubb: id, ...(profil ? { profil } : {}) } : null;
};

/** Vad bilderna ur bolagets mallar visar, per mall. Ligger kvar i minnet en stund: i en katalog är de desamma för varje klubb. Rätten till fotona läses aldrig härifrån. */
const mallar = new Map<string, { at: number; svar: Promise<Map<string, PaBilden[]>> }>();
function mallarnasPlagg(companyId: string): Promise<Map<string, PaBilden[]>> {
  const hit = mallar.get(companyId);
  if (hit && Date.now() - hit.at <= 20_000) return hit.svar;
  const svar = listaMallar(companyId).then((lista) => {
    const alla = new Map(lista.map((m) => [m.id, m]));
    return new Map(lista.map((m) => [m.id, plaggenPa(m, alla)]));
  });
  mallar.set(companyId, { at: Date.now(), svar });
  svar.catch(() => mallar.delete(companyId));
  return svar;
}
export const glomKorningar = () => mallar.clear();

/** Så många av klubbens bilder ur bildmallarna går att välja bland, och dessutom de som redan är valda. */
const MALLBILDER = 12;

/**
 * De godkända bilderna ur bildmallarna för klubben: de som visar det som är valt först, och sedan de senaste. En bild som
 * visar något annat är `annat`. `valda`: körningarna vars bilder är med i dokumentet. De står kvar hur många som än kommer till.
 */
async function mallbilder(companyId: string, clubId: string, produkter: ClubProduct[], valda: ReadonlySet<string>): Promise<Miljobild[]> {
  const bilder = await klubbensBilder(companyId, clubId);
  if (!bilder.length) return [];
  const [plagg, halsdukar] = await Promise.all([mallarnasPlagg(companyId), produkter.some((p) => p.kind === "halsduk") ? klubbensHalsdukar(clubId, companyId) : []]);
  const med = bilder.map((b) => ({ b, passar: alltFinns(plagg.get(b.templateId) ?? [], b.design, produkter, kanVaraPa(halsdukar, b.skapad)) }));
  return [...med.filter((m) => m.passar), ...med.filter((m) => !m.passar)]
    .filter(({ b }, i) => i < MALLBILDER || valda.has(b.runId))
    .map(({ b, passar }) => ({ id: `mall-${b.runId}`, kalla: { k: "mall", run: b.runId, klubb: clubId, at: b.godkandAt }, alt: "", liggande: true, ...(passar ? {} : { annat: true as const }) }));
}

/** De godkända AI-bilderna av produkterna som är med, med märkningen under bilden när bolaget valt det. */
async function aiBilder(companyId: string, clubId: string, varor: Vara[], sprak: Sprak): Promise<Miljobild[]> {
  const med = new Set(varor.map((v) => v.id));
  const utkast = (await listDrafts({ bolag: companyId, klubbar: [clubId], limit: 60 })).filter((d) => d.products.some((p) => med.has(p.id)));
  if (!utkast.length) return [];
  const [bilder, { godkant }, m] = await Promise.all([aiBilderna(utkast), godkannandenFor(utkast), markningFor(companyId).then((x) => paSpraket(x, sprak))]);
  const ut = new Map<string, Miljobild>();
  for (const d of utkast)
    for (const b of bilder.get(d.id) ?? [])
      if (med.has(b.produkt.id) && godkant.get(d.id)?.has(aiBildFormat(b.kind, b.produkt.id))) ut.set(b.url, { id: `ai-${b.kind}-${b.produkt.id}`, kalla: { k: "ai", utkast: d.id, url: b.url }, alt: `${b.produkt.title}. ${m.text}`, liggande: false, ...(m.placering === "under" ? { under: m.text } : {}) });
  return [...ut.values()];
}

/**
 * Produktens namn som det läses av en kund: utan klubbens namn, som redan står överst på sidan, och utan underlagets
 * koder ("UM Hoodie (OCS-RCS) Regular Fit"). Artikelnumret står alltid för sig, så att plagget går att beställa.
 */
export function saljtitel(titel: string, klubb: string): string {
  const rest = (titel.toLocaleLowerCase("sv-SE").startsWith(`${klubb.toLocaleLowerCase("sv-SE")} `) ? titel.slice(klubb.length + 1) : titel)
    .replace(/^UM (?=\S)/, "")
    .replace(/\s*\((?:OCS|RCS|GOTS|GRS)[A-Z-]*\)/g, "")
    .replace(/(\d) ?gsm\b/i, "$1 g/m²")
    .trim();
  return rest ? rest.charAt(0).toLocaleUpperCase("sv-SE") + rest.slice(1) : titel;
}

const artikelnummer = (p: Pick<SortimentRad, "sku" | "nwNr" | "egen">) => p.nwNr ?? (p.egen ? p.sku : undefined);

export type Klubbval = { id: string; /** Produkterna som är med, i ordning. */ produkter: string[] };

async function klubbunderlag(companyId: string, val: Klubbval, prisslag: Prisslag, arg: Map<string, Argument>, shoppar: Awaited<ReturnType<typeof kanaler>>, valda: ReadonlySet<string>): Promise<KlubbUnderlag | null> {
  const [klubb, sort, produkter, marke] = await Promise.all([klubbenFor(val.id), sortiment(companyId, val.id), listClubProducts({ bolag: companyId, clubId: val.id, status: "publicerad" }), finnsMarke(val.id)]);
  const rader = new Map(sort.map((r) => [r.clubProductId, r]));
  const per = new Map(produkter.map((p) => [p.id, p]));
  const forsta = produkter.find((p) => val.produkter.includes(p.id));
  if (!klubb && !forsta) return null;
  const namn = klubb?.name ?? readSpec(forsta!.spec)?.club.name ?? val.id;
  const sprak = sprakFor(klubb?.land);
  const plagg = await plaggFor(val.produkter.filter((id) => rader.has(id)));
  const varor = val.produkter.flatMap((id): Vara[] => {
    const [r, p] = [rader.get(id), per.get(id)];
    if (!r || !p) return [];
    const butik = prisIValutan(p, klubb?.land);
    // Prislistan är i kronor. Euro räknas aldrig fram: en tysk klubb får shoppens europris eller inget.
    const pris = prisslag === "butik" && butik > 0 ? pristext(butik, valutaFor(klubb?.land)) : prisslag === "lista" && r.pris !== null && r.pris > 0 && valutaFor(klubb?.land) === "SEK" ? pristext(r.pris, "SEK") : null;
    return [
      {
        id,
        sku: r.sku,
        ...(artikelnummer(r) ? { artikelnr: artikelnummer(r) } : {}),
        titel: saljtitel(sprak === "de" ? titelDe(namn, r.title) : r.title, namn),
        designId: r.designId,
        design: r.designName,
        kategori: r.kategori,
        ...(fargenPa(r.farg?.namn, sprak) ? { farg: fargenPa(r.farg?.namn, sprak) } : {}),
        storlekar: storlekstext(r.storlekar.map((s) => s.size), sprak),
        ...(trycket(plagg.get(id)?.tryck, sprak) ? { tryck: trycket(plagg.get(id)?.tryck, sprak) } : {}),
        ...(r.personlig ? { tillval: saljTexter(sprak).medNamn(r.personlig) } : {}),
        minst: r.minQty,
        pris,
        bild: r.mockupUrl ? { k: "mockup", url: r.mockupUrl } : null,
        argument: argumentPa(arg, "produkt", r.sku, sprak),
      },
    ];
  });
  const kollektioner = [...new Map(varor.map((v) => [v.designId, v.design]))].map(([id, n]): Kollektion => ({ id, namn: n, argument: argumentPa(arg, "kollektion", id, sprak) }));
  const lank = varor[0] ? (lankUr(shoppar, varor[0].designId, val.id) ?? (nwgMiljo() ? null : `${SITE}${intersportPath(val.id)}`)) : null;
  const [ai, mall] = varor.length ? await Promise.all([aiBilder(companyId, val.id, varor, sprak), mallbilder(companyId, val.id, varor.flatMap((v) => per.get(v.id) ?? []), valda)]) : [[], []];
  return { id: val.id, namn, ort: klubb?.municipality ?? "", ...(klubb?.land ? { land: klubb.land } : {}), farger: klubb?.colors ?? ["#111111", "#FFFFFF"], sprak, marke, lank, varor, kollektioner, bilder: [...mall.map((b) => ({ ...b, alt: namn })), ...ai] };
}

/** Villkoren gäller prislistan. Visas shoppens priser, eller inga, följer meningen om priser utan moms inte med. */
export const villkorTill = (villkor: string, prisslag: Prisslag) => (prisslag === "lista" ? villkor : villkor.split(/(?<=[.!?])\s+(?=\p{Lu})/u).filter((m) => !/\b(exkl|exklusive|zzgl|zuzüglich)\b/i.test(m)).join(" ")).trim();

/** Den som gjort materialet. `egen`: kunden ska höra av sig till just den personen, som i ett förslag. */
export type Avsandare = { namn: string; epost: string; egen?: boolean };

/** Beställningsuppgifterna på båda språken. `avsandare` är kontakten när bolaget inte har en egen, eller när den är `egen`. */
export async function bestallning(companyId: string, prisslag: Prisslag, avsandare: Avsandare): Promise<Record<Sprak, Bestallning>> {
  const [u, v] = await Promise.all([uppgifter(companyId), villkor(companyId)]);
  const kontakt: Kontakt = !avsandare.egen && (u.kontakt || u.epost || u.telefon) ? { namn: u.kontakt, epost: u.epost, telefon: u.telefon } : { namn: avsandare.namn, epost: avsandare.epost, telefon: "" };
  return { sv: { kontakt, villkor: villkorTill(v.villkor, prisslag), leverans: leveranstiden(u, "sv") }, de: { kontakt, villkor: villkorTill(u.villkorDe, prisslag), leverans: leveranstiden(u, "de") } };
}

/** Underlaget för klubbarna, i deras ordning. En klubb utan någon av produkterna kvar utelämnas. `valda`: körningarna i bildmallarna vars bilder dokumentet har. */
export async function klubbarnasUnderlag(companyId: string, val: Klubbval[], prisslag: Prisslag, avsandare: Avsandare, valda: ReadonlySet<string> = new Set()): Promise<Underlag> {
  const [arg, shoppar, best] = await Promise.all([argumenten(companyId), kanaler(companyId), bestallning(companyId, prisslag, avsandare)]);
  const klubbar: KlubbUnderlag[] = [];
  // Några klubbar åt gången: en katalog kan ha en butiks alla klubbar.
  for (let i = 0; i < val.length; i += 6) klubbar.push(...(await Promise.all(val.slice(i, i + 6).map((k) => klubbunderlag(companyId, k, prisslag, arg, shoppar, valda)))).filter((k): k is KlubbUnderlag => Boolean(k?.varor.length)));
  return { klubbar, sprak: klubbar.length && klubbar.every((k) => k.sprak === "de") ? "de" : "sv", prisslag, bestallning: best };
}

// ── Förslag till en ny kund ─────────────────────────────────────────────────

/** En mockup i ett förslag, som den sparades (lib/forslag/nykund.ts). Den är aldrig en klubbprodukt. */
export type Forslagsvara = { id: string; designId: string; designNamn: string; /** Mallens namn i flödet, när designen är ett wordmark som inte är sparat. */ mall?: string; sku: string; titel: string; mockupUrl: string; spec: Record<string, unknown> };

/** Trycket i en mockup, ur dess specifikation. */
function mockupensTryck(spec: Record<string, unknown>, sprak: Sprak): { tryck?: string; farg?: string; artikelnr?: string } {
  const s = readSpec(spec);
  if (!s) return {};
  if (s.kind === "halsduk") return { tryck: metodenPa("Stickat", sprak) };
  const nr = isNwgBase({ id: s.product.baseId }) ? nwgNr(s.product.baseId) : undefined;
  const yta = s.review?.yta ?? (nr ? nwgZon(nr, s.print.zone)?.yta : undefined);
  const metod = s.print.egen ? TEKNIK_NAMN[s.print.egen.teknik] : METHOD_INFO[s.print.method]?.label;
  const tryck = trycket({ design: "", designId: "", yta, metod, ...(s.print.egen ? { breddCm: s.print.egen.breddMm / 10, hojdCm: s.print.egen.hojdMm / 10 } : {}) }, sprak);
  return { ...(tryck ? { tryck } : {}), ...(fargenPa(s.color?.name, sprak) ? { farg: fargenPa(s.color?.name, sprak) } : {}), artikelnr: nr ?? (s.print.egen ? s.product.sku : undefined) };
}

/** Underlaget för ett förslag med mockuper: samma uppgifter som för klubbens produkter, med priserna ur prislistan. */
export async function mockupUnderlag(companyId: string, f: { klubb: string; profil?: string; namn: string; varor: Forslagsvara[]; prisslag: Prisslag }, avsandare: Avsandare): Promise<Underlag> {
  const [klubb, marke, arg, best, priser, v] = await Promise.all([klubbenFor(f.klubb, f.profil), finnsMarke(f.klubb, f.profil), argumenten(companyId), bestallning(companyId, f.prisslag, avsandare), allaPriser(companyId), villkor(companyId)]);
  const sprak = sprakFor(klubb?.land);
  const lista = new Map(Object.entries(priser));
  const varor = f.varor.map((m): Vara => {
    const k = catalogProduct(m.sku);
    const p = prisFor(m.sku, k?.priceSek ?? 0, lista, v);
    const fakta = mockupensTryck(m.spec, sprak);
    return {
      id: m.id,
      sku: m.sku,
      ...(fakta.artikelnr ? { artikelnr: fakta.artikelnr } : {}),
      titel: saljtitel(sprak === "de" ? titelDe(f.namn, m.titel) : m.titel, f.namn),
      designId: m.designId,
      design: m.designNamn,
      kategori: egenGrupp(m.sku) ?? kategori(k?.kind ?? "plagg", k?.name ?? m.titel),
      ...(fakta.farg ? { farg: fakta.farg } : {}),
      storlekar: storlekstext(k?.sizes ?? [], sprak),
      ...(fakta.tryck ? { tryck: fakta.tryck } : {}),
      minst: p.minQty,
      pris: f.prisslag !== "inga" && p.pris !== null && p.pris > 0 && valutaFor(klubb?.land) === "SEK" ? pristext(p.pris, "SEK") : null,
      bild: { k: "mockup", url: m.mockupUrl, forslag: true },
      argument: argumentPa(arg, "produkt", m.sku, sprak),
    };
  });
  const kollektioner = [...new Map(varor.map((x) => [x.designId, x.design]))].map(([id, n]): Kollektion => ({ id, namn: n, argument: argumentPa(arg, "kollektion", id, sprak) }));
  return { klubbar: varor.length ? [{ id: f.klubb, namn: f.namn, ort: "", ...(klubb?.land ? { land: klubb.land } : {}), farger: klubb?.colors ?? ["#111111", "#FFFFFF"], sprak, marke, lank: null, varor, kollektioner, bilder: [] }] : [], sprak, prisslag: f.prisslag === "inga" ? "inga" : "lista", bestallning: best };
}
