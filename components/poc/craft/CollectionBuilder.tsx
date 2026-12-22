"use client";

import { useFar } from "@/components/newwave/Behorighet";
import { Radera } from "@/components/newwave/Radera";
import { Handelser } from "./Handelser";
import { AnimatePresence } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Kryss, Punkter, Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import { KlubbMarke } from "@/components/newwave/register/KlubbMarke";
import { NyKlubb } from "@/components/newwave/register/NyKlubb";
import { Saknade } from "@/components/newwave/register/Saknade";
import { AgentLoader } from "@/components/newwave/shop/AgentLoader";
import { Produkt3D } from "@/components/nwg/Produkt3D";
import type { Tre } from "@/lib/nwg/tre";
import { Crest, fmtN } from "@/components/newwave/craft/parts";
import { summera, worthSeeing } from "@/components/newwave/craft/kontroll";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import type { ClubCheck } from "@/lib/newwave/wordmark/render";
import { wordmarkUrlNu } from "@/lib/newwave/wordmark/spec";
import { colorRef, productStock, type SkuStock, type StockLabel } from "@/lib/poc/hub/stock-rules";
import type { Ytval } from "@/lib/egna/typer";
import type { CatalogProduct } from "@/lib/poc/types";
import { type Land, LAND_NAMN, type Typ, TYP_NAMN } from "@/lib/register/typer";
import { KOLLEKTION_STEG, Stegrad, type StegId } from "./Stegrad";
import { VariantRows } from "./VariantRows";
import { NamnNummer } from "./NamnNummer";
import { TryckDelar } from "./TryckDelar";
import { type VersionBytt, Versioner } from "./Versioner";
import { type ClubFacts, crowded, distribute, STANDARD_VARIANT, sameChoice, usable, type VariantChoice, variantKey, variantLabel, variantTexts } from "./variants";

/**
 * Klubbkollektionen: Craft gör en eller flera designer en gång och publicerar dem som varje vald klubbs egna i
 * klubbarnas Intersport-shoppar – med klubbens namn, färger och märke. Flera designer fördelas så att klubbar i samma
 * kommun får olika design, och wordmarkens texter kan bli varianter per klubb (smeknamn, ort, stadsdel).
 *
 * Stegen är flikar, ett i taget: design, produkter (med plaggets färg och tryckets plats vid varje plagg), klubbar,
 * texter och fördelning, förhandsvisning. I förhandsvisningen syns bildgranskarens besked om varje tryck, och varje
 * plagg går att vrida i 3D. När Craft godkänner skapas produkterna och sidan Sociala medier öppnas (steg 6).
 */

export type TemplateOption = { id: string; name: string; style: string; own: boolean };
/**
 * `colorOptions` är färgerna plagget kan få, `clubColor` att klubbens mörkaste färg också går (tryckkedjan klarar den).
 * `stock` är lagret i New Waves hubb; saknas det säljs plagget obegränsat.
 */
export type ProductOption = CatalogProduct & { photo?: string; method?: string; colorOptions?: { name: string; hex: string; photo?: string }[]; clubColor?: boolean; stock?: SkuStock; nwg?: boolean; /** Bolagets egen produkt (lib/egna). */ egen?: boolean; zones?: PrintZoneOption[] };
/**
 * En yta trycket kan ligga i på ett av New Waves blankplagg. `kalla` säger var regeln kommer ifrån: New Waves API,
 * lånad från systerplagget (120-serien saknar ytor i API:et), speglad, eller vårt eget förslag.
 */
/** `utokad`: ytan är högre än New Waves rekommenderade – bredden och läget är deras, höjden vårt tak för bröstmärket. */
export type PrintZoneOption = {
  id: "mitt" | "vanster" | "rygg" | "arm" | Ytval;
  yta: string;
  breddCm?: number;
  hojdCm?: number;
  kalla: "api" | "lånad" | "härledd" | "förslag" | "egen";
  utokad?: boolean;
  /** Plaggets foto i ytans vy (fram, bak eller sidan) och ytans ruta i den kvadratiska bilden, i andelar av den. */
  foto?: Ytfoto;
  /** En egen produkt (lib/egna): ytan i varje färgs eget foto, per färgkod, och tekniken i ytan. */
  fotoPerFarg?: Record<string, Ytfoto>;
  teknik?: string;
};
type Ytfoto = { url: string; vy: "fram" | "bak" | "vanster" | "hoger" | "sida"; x: number; y: number; w: number; h: number };
/** Bildgranskarens besked om tryckets yta på plagget i färgen (lib/nwg/val.ts). */
type Review = { besked: "godkänd" | "flyttad" | "stoppad" | "ogranskad" | "mått"; yta: string; skal?: string; snoren?: boolean; regel?: boolean; /** En egen produkt (lib/egna): tekniken, måttet och det som anpassades. */ egen?: { teknik: string; matt: string; anpassat?: string[]; forenklad?: boolean; marke?: boolean }; /** Det ändrade trycket går inte att tillverka på plagget: det rättas i Ändra trycket. */ tryckdel?: boolean; /** Stickeriets kontroll av halsduken, i stället för bildgranskaren. */ stickat?: boolean };
/** Halsdukens garner ur bolagets färgpaket, och klubbens färger som ligger långt från sitt närmaste garn. */
type Garnval = { paket: string; niva?: string; garner: { hex: string; namn?: string; kod?: string }[]; langt: { farg: string; garn: string }[] };
const reviewOk = (r?: Review) => !r || r.besked === "godkänd" || r.besked === "flyttad" || r.besked === "mått";

/** Lagret för produkten i alla färger, eller i en färg: "Slut i M och L", "Få kvar i S", "Tillfälligt slut". */
export function stockLabelOf(p: Pick<ProductOption, "stock" | "sizes" | "colors">, color?: { name?: string; hex?: string } | null): StockLabel | null {
  if (!p.stock?.tracked) return null;
  return productStock(p.stock, p.sizes, color ? colorRef(color, p.colors) : undefined).label;
}

/** Lagrets text i Crafts vyer, röd när något är slut och gul när det är lite kvar. */
export function StockNote({ label, className = "" }: { label: StockLabel | null; className?: string }) {
  if (!label) return null;
  return <span className={`${label.tone === "slut" ? "text-[var(--m-danger)]" : "text-[var(--m-orange)]"} ${className}`}>{label.text}</span>;
}
/** `published` och `clubs`: hur många produkter och klubbshoppar designen finns i nu. */
export type SavedDesign = { id: string; name: string; type: "ordmall" | "fil"; template?: string; art?: string; createdAt: string; published?: number; clubs?: number; /** En sparad halsduk (lib/halsduk/lager.ts): den ändras på sidan Halsdukar. */ halsduk?: boolean };
/** Säsongen klubbkollektionen öppnades från (lib/poc/seasons.ts): id, namn, datum och budskap. */
export type PresetSeason = { id: string; label?: string; date?: string; hook?: string };
/** Förval ur adressen (se docs/poc-flode.md, kontraktet mellan D och E). */
/** `clubIds`: klubbarna som redan är valda, t.ex. efter att ett eget märke gjorts till en design för dem. */
export type Preset = { templates?: string[]; designIds?: string[]; name?: string; skus?: string[]; /** Plaggens färger, per artikelnummer. */ colors?: Record<string, string>; clubIds?: string[]; sport?: string; county?: string; municipality?: string; season?: PresetSeason };

/** En rad ur klubbregistret: id, namn, län, kommun, sport, färger med komma emellan, märkets version, grundandeåret och "1" när märket är godkänt som vektor. */
type Row = [string, string, string, string, string, string, string, string?, string?, string?, string?, Typ?, Land?, string?, string?];
/** Varför en klubb inte går att välja: märket väntar på granskning, eller filen gick inte att göra till vektor. */
type Lage = "vantar" | "bild";
type Klubblista = { clubs: Row[]; vantar?: Row[]; lage?: Record<string, Lage> };
/** `vector`: klubbens märke är vektoriserat och godkänt. Bara sådana klubbar går att välja än så länge. */
type Club = { id: string; name: string; county: string; municipality: string; sport: string; colors: string[]; logo: string; founded?: number; vector: boolean; text: string; nickname?: string; typ: Typ; land: Land; shortName?: string; /** Klubbens typsnitt: finns, saknas hos oss, eller inget angivet. */ typsnitt: "finns" | "saknas" | ""; lage?: Lage };
type PreviewItem = { /** Halsdukens egna garner skiljer inte märkets färger åt. */ market?: boolean; clubId: string; sku: string; kind: string; title: string; priceSek: number; mockupUrl: string; variant: string; label: string; color?: { name: string; hex: string; how: "auto" | "vald" }; note?: string; review?: Review; garn?: Garnval; /** En sparad halsduk som är gjord för en annan klubb. */ gjordFor?: string; /** Färgpaketet som en sparad halsduk inte följer. */ utanforPaketet?: string; tre?: Tre | null };
/** En vald design: ett wordmark som sparas när den publiceras (`template`), eller en sparad design (`designId`). */
type Chosen = { key: string; name: string; type: "ordmall" | "fil"; template?: string; designId?: string; art?: string };
type Group = { key: string; name: string; type: "ordmall" | "fil"; template?: string; designId?: string; clubIds: string[]; done: number };
/** En publicering i omgångar, design för design: hur långt den kommit, så att den kan fortsätta efter ett fel. */
type Run = {
  groups: Group[];
  skus: string[];
  colors: Record<string, string>;
  zones: Record<string, string>;
  variants: Record<string, VariantChoice[]>;
  /** Klubbens typsnitt i stället för wordmarkets. */
  klubbensTypsnitt?: boolean;
  content: boolean;
  published: number;
  /** Produkter som inte skapades: bildgranskaren stoppade tryckets yta i plaggets färg. */
  stopped: number;
  okClubs: string[];
  okSkus: string[];
  drafts: number;
  draftsKnown: boolean;
  contentFailed: boolean;
  /** Klubbar per anrop i den här publiceringen. */
  batch: number;
  /** Bildgranskarens stopp som hävdes i förhandsvisningen. */
  hav?: { motivering: string; stopp: HavtStopp[] };
};
/** Ett stopp: plagget i en färg och en yta (samma för alla klubbar som får det så). */
type HavtStopp = { sku: string; farg: string; yta: string; klubb?: string };
/** En egen produkt stoppas för klubbens motiv och hävs bara för den; New Waves plagg hävs för färgen och ytan. */
const stoppet = (i: PreviewItem): HavtStopp => ({ sku: i.sku, farg: i.color?.hex ?? "", yta: i.review?.yta ?? "", ...(i.review?.egen ? { klubb: i.clubId } : {}) });
const sammaStopp = (a: HavtStopp, b: HavtStopp) => a.sku === b.sku && a.farg === b.farg && a.yta === b.yta && a.klubb === b.klubb;
type Removal = { designId: string; name: string; ids: string[]; clubs: number; undone?: boolean };

const PREVIEW_MAX = 24;
/** Så många av de valda klubbarna visas överst i klubbvalet, de senast valda först. */
const VALDA_VISAS = 12;
/** Så många klubbar hämtas samtidigt till förhandsvisningen. */
const PREVIEW_SAMTIDIGT = 4;
/** Klubbar per anrop när Craft publicerar: tusentals klubbar går i omgångar, med förlopp. Också högst så många per innehållsanrop. */
const BATCH = 250;
/** Med halsduken färre: varje klubbs halsduk stickas för stickeriets kontroll innan den skapas. */
const BATCH_HALSDUK = 40;
/** Publiceringen delas i ungefär så här många omgångar, så att förloppet rör sig också för en liten kollektion. */
const OMGANGAR = 20;
const PAGE = 40;
/** Klubbar i fördelningen innan Craft vill se fler. */
const DIST_PAGE = 60;
/** Wordmarken som syns innan Craft vill se alla: två rader. */
const TEMPLATES_SHOWN = 10;
/** Förvalda produkter: de två första plaggen och halsduken. */
/** New Waves t-shirt och hoodie (de med mått och ytor ur API:et) när sortimentet är hämtat; annars de två första plaggen och halsduken. */
const NWG_FORVAL = ["3410010", "3440010"];
const defaultSkus = (products: ProductOption[]) => {
  const nwg = NWG_FORVAL.filter((sku) => products.some((p) => p.sku === sku));
  return nwg.length ? nwg : [...products.filter((p) => p.kind === "plagg").slice(0, 2), ...products.filter((p) => p.kind === "halsduk")].map((p) => p.sku);
};
/** Klubben som wordmarken visas med innan någon klubb är vald. */
const SAMPLE = "storvreta-ibk";

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const toClub = ([id, name, county, municipality, sport, colors, v, founded, vector, nickname, logo, typ, land, shortName, typsnitt]: Row): Club => ({
  id,
  name,
  county,
  municipality,
  sport,
  colors: colors.split(","),
  logo: logo || (v ? `/api/v1/newwave/registry/${id}/logo.png?v=${v}` : ""),
  nickname: nickname || undefined,
  founded: Number(founded) || undefined,
  vector: vector === "1",
  typ: typ ?? "klubb",
  land: land ?? "SE",
  shortName: shortName || undefined,
  typsnitt: typsnitt === "1" ? "finns" : typsnitt === "0" ? "saknas" : "",
  text: fold(`${name} ${municipality} ${county} ${sport} ${nickname ?? ""} ${shortName ?? ""}`),
});
/** Registret som klubbar att välja bland, och de som väntar på granskning efter dem. */
const tillKlubbar = ({ clubs, vantar = [], lage = {} }: Klubblista): Club[] => [...clubs, ...vantar].map((r) => ({ ...toClub(r), ...(lage[r[0]] ? { lage: lage[r[0]] } : {}) }));
const factsOf = (c: Club | undefined): ClubFacts | undefined => (c ? { name: c.name, municipality: c.municipality, sport: c.sport, founded: c.founded, nickname: c.nickname, shortName: c.shortName } : undefined);

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Något gick fel.");
  return json;
}

/** Antalet utkast i svaret från innehållsroutinen (del E): ett tal eller en lista under något av de vanliga namnen. */
function draftCount(json: unknown): number | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  for (const k of ["created", "count", "drafts", "utkast", "items"]) {
    if (typeof j[k] === "number") return j[k] as number;
    if (Array.isArray(j[k])) return (j[k] as unknown[]).length;
  }
  return null;
}

/** Stegen i guiden, i ordning. Det sjätte – sociala medier – är sidan som öppnas när kollektionen är godkänd. */
const ORDER = KOLLEKTION_STEG.slice(0, 5).map((s) => s.id) as StegId[];
const TITLE = Object.fromEntries(KOLLEKTION_STEG.map((s) => [s.id, s.title])) as Record<StegId, string>;
const cm = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");
const reviewLabel = (r: Review) => (r.stickat ? (r.besked === "stoppad" ? "Går inte att sticka" : "✓ Går att sticka") : REVIEW_LABEL[r.besked]);
const REVIEW_LABEL: Record<Review["besked"], string> = { godkänd: "✓ Granskad", flyttad: "✓ Flyttad", mått: "✓ Mått", stoppad: "Stoppad", ogranskad: "Inte granskad" };
/** Detaljer togs bort ur motivet på en egen produkt för att tekniken ska klara det: någon ska titta på bilden. */
const forenklad = (r: Review) => reviewOk(r) && Boolean(r.egen?.forenklad);
/** Bildgranskarens besked som en mening. */
function reviewText(r: Review, color?: string): string {
  if (r.stickat) return r.besked === "stoppad" ? `${r.skal ?? "Halsduken går inte att sticka."} Produkten skapas inte.` : "Halsduken klarar stickeriets kontroll.";
  const i = color ? ` i ${color}` : "";
  if (r.besked === "godkänd" && r.snoren) return `${r.yta} är godkänd${i} – trycket ligger fritt från fickor och sömmar. Snörena hänger ovanpå trycket, som på det färdiga plagget.`;
  // Bröstmärkets högre yta gick inte fri i färgen: trycket hålls inom New Waves egen yta på samma sida.
  if (r.besked === "godkänd" && r.skal) return `${r.yta} är godkänd${i}, inom New Waves egen yta. Den högre ytan gick inte fri: ${r.skal}`;
  if (r.besked === "godkänd") return `${r.yta} är godkänd${i} – trycket ligger fritt från snören, dragkedja, fickor och sömmar.`;
  if (r.besked === "flyttad") return `Trycket ligger i ${r.yta.toLowerCase()}${i}. ${r.skal ?? "Den första ytan var stoppad i den här färgen."}`;
  if (r.egen && r.besked === "mått") return `${r.egen.teknik}, ${r.yta.toLowerCase()}, ${r.egen.matt}.${r.egen.anpassat?.length ? ` Anpassat: ${r.egen.anpassat.join("; ").toLowerCase()}.` : ""}${forenklad(r) ? " Titta på bilden innan produkten skapas." : ""}`;
  if (r.besked === "mått") return `${r.yta} är kontrollerad mot plaggets mått. Bildgranskaren är avstängd här.`;
  if (r.besked === "ogranskad") return `${r.yta} kunde inte granskas just nu. Produkten skapas inte förrän granskningen är gjord.`;
  if (r.tryckdel) return `${r.skal ?? "Trycket går inte att tillverka."} Produkten skapas inte.`;
  // En egen produkt prövas mot teknikens regler, inte mot plaggets färg.
  if (r.egen) return `Stoppad: ${r.skal ?? "motivet går inte att tillverka."} Produkten skapas inte – välj en annan yta eller design.`;
  return `Stoppad${i}: ${r.skal ?? `trycket får inte plats i ${r.yta.toLowerCase()}`} Produkten skapas inte – välj en annan färg eller yta i steg 2.`;
}

/** Ett valbart piller (mallen): ifyllt när det är valt. */
const chip = (on: boolean) =>
  `inline-flex h-8 shrink-0 items-center rounded-full px-3 text-[12.5px] font-semibold transition-colors ${on ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line-2)] hover:bg-[var(--m-hov)]"}`;
/** Ett kort att välja (wordmark, design, produkt): en ring i bläck när det är valt. */
const tile = (on: boolean) => `m-kort relative w-full p-2 text-left transition-shadow ${on ? "shadow-[inset_0_0_0_2px_var(--m-ink)]" : "hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`;
/** Valen i verktygsraden (sport, län, kommun, design per klubb): samma form som sökfältet. */
const valjare = "h-[42px] w-full appearance-none truncate rounded-full bg-[var(--m-surface)] pl-4 pr-9 text-[14px] font-medium text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line)] outline-none focus:shadow-[inset_0_0_0_2px_var(--m-accent)]";
const small = (url: string) => url.replace("&s=800", "&s=480");
const plural = (n: number, one: string, many: string) => `${fmtN(n)} ${n === 1 ? one : many}`;
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} och ${names.at(-1)}` : (names[0] ?? ""));
const isStandard = (v: VariantChoice[]) => v.length === 1 && sameChoice(v[0], STANDARD_VARIANT);

/**
 * Ett steg i guiden. Stegets namn står i stegraden; här står bara verktygsraden (`sub` säger ett läge, `aside` har
 * stegets knappar) och innehållet.
 */
function Step({ show, title, sub, children, aside }: { show: boolean; title: string; sub?: React.ReactNode; children: React.ReactNode; aside?: React.ReactNode }) {
  if (!show) return null;
  return (
    <section className="m-upp grid min-w-0 gap-[14px]" aria-label={title}>
      <h2 className="sr-only">{title}</h2>
      {sub || aside ? (
        <div className="m-verktyg">
          <div className="m-dam mr-auto min-w-0">{sub}</div>
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Tick({ on }: { on: boolean }) {
  return (
    <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full ${on ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "bg-[var(--m-surface)] shadow-[inset_0_0_0_1.5px_var(--m-line-2)]"}`} aria-hidden>
      {on ? (
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <path d="m2.5 6.2 2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </span>
  );
}

function Swatches({ colors }: { colors: string[] }) {
  return (
    <span className="flex shrink-0 gap-0.5" aria-hidden>
      {colors.slice(0, 4).map((c) => (
        <span key={c} className="h-3 w-3 rounded-full" style={{ background: c, boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.12)" }} />
      ))}
    </span>
  );
}

function Select({ label, value, onChange, options, all, namn }: { label: string; value: string; onChange: (v: string) => void; options: { name: string; n: number }[]; all: string; /** Valens namn, när värdet är en kod. */ namn?: Record<string, string> }) {
  return (
    <label className="relative min-w-[calc(50%-4px)] flex-1 sm:w-[190px] sm:min-w-0 sm:max-w-[240px]">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={valjare}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.name} value={o.name}>
            {namn?.[o.name] ?? o.name} ({fmtN(o.n)})
          </option>
        ))}
      </select>
      <Chevron />
    </label>
  );
}

export function Chevron() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--m-muted)]" aria-hidden>
      <path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const facet = (clubs: Club[], key: "sport" | "county" | "municipality" | "typ" | "land") => {
  const m = new Map<string, number>();
  for (const c of clubs) if (c[key]) m.set(c[key], (m.get(c[key]) ?? 0) + 1);
  return [...m].map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name, "sv"));
};

/** Säsongen överst när klubbkollektionen öppnas från en säsong (`?sasong=`). */
function SeasonBanner({ season }: { season: PresetSeason }) {
  const when = season.date && !Number.isNaN(Date.parse(season.date)) ? new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "long", year: "numeric" }).format(new Date(season.date)) : season.date;
  return (
    <div className="m-kort flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3.5">
      <span className="m-oga">Säsong</span>
      <span className="text-[15px] font-bold">{season.label ?? season.id}</span>
      {when ? <span className="m-dam">{when}</span> : null}
      {season.hook ? <span className="m-dam w-full sm:w-auto">”{season.hook}”</span> : null}
      <Link href="/newwave/craft/sasonger" className="m-lank ml-auto">
        Säsongerna
      </Link>
    </div>
  );
}

/**
 * Tre punkter vid en sparad design: rutan med versionerna, AI:n, händelserna och uppgifterna, och – för en design som
 * finns i klubbarnas shoppar – knappen som tar bort den ur alla (frågan före ställs av `onTaBort`).
 */
function FlerVal({ name, clubs, published, busy, onTaBort, design, templates, onBytt }: { name: string; clubs: number; published: number; busy: boolean; onTaBort: () => void; design: SavedDesign; templates: TemplateOption[]; onBytt: (b: VersionBytt) => void }) {
  const far = useFar();
  return (
    <Ruta knapp={{ label: <Punkter />, className: "m-rund", aria: `Fler val för ${name}` }} titel={name} bred>
      {design.halsduk ? null : (
        <>
          <Versioner design={design} templates={templates} onBytt={onBytt} />
          <div className="mb-8">
            <NamnNummer designId={design.id} />
          </div>
        </>
      )}
      <Handelser designId={design.id} />
      <dl className="m-uppgifter mb-6">
        <div>
          <dt>Klubbshoppar</dt>
          <dd>{fmtN(clubs)}</dd>
        </div>
        <div>
          <dt>Produkter</dt>
          <dd>{fmtN(published)}</dd>
        </div>
      </dl>
      {far.publicera && published ? <TaBortOverallt clubs={clubs} busy={busy} onTaBort={onTaBort} /> : null}
      <div className="mt-3">
        <Radera omfang={{ typ: "design", designId: design.id }} etikett="Radera designen" onKlar={(p) => p.design && window.location.reload()} />
      </div>
    </Ruta>
  );
}

/** Färgen och tryckytan för ett valt plagg, med lagret per färg när något är slut eller har få kvar. */
function PlaggVal({ p, farg, onFarg, yta, onYta }: { p: ProductOption; farg: string; onFarg: (v: string) => void; yta: PrintZoneOption["id"]; onYta: (id: PrintZoneOption["id"]) => void }) {
  const vald = (p.colorOptions ?? []).find((c) => c.hex === farg);
  const zone = p.zones?.find((x) => x.id === yta) ?? p.zones?.[0];
  const low = (p.colorOptions ?? []).flatMap((c) => {
    const label = stockLabelOf(p, c);
    return label ? [{ name: c.name, label }] : [];
  });
  const varde = "font-[family-name:var(--m-sans)] text-[12.5px] normal-case tracking-normal text-[var(--m-ink)]";
  return (
    <div className="grid gap-2.5">
      <p className="m-oga-utan flex flex-wrap items-baseline gap-x-1.5">
        Färg
        {vald ? <span className={varde}>{vald.name}</span> : farg === "klubb" ? <span className={varde}>klubbens mörkaste</span> : null}
      </p>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Färg på ${p.name}`}>
        <button type="button" onClick={() => onFarg("auto")} aria-pressed={farg === "auto"} className={chip(farg === "auto")}>
          Automatiskt
        </button>
        {(p.colorOptions ?? []).map((c) => (
          <button
            key={c.hex}
            type="button"
            onClick={() => onFarg(c.hex)}
            aria-pressed={farg === c.hex}
            aria-label={c.name}
            title={c.name}
            className={`h-7 w-7 rounded-full transition-shadow ${farg === c.hex ? "ring-2 ring-[var(--m-ink)] ring-offset-2" : "hover:ring-1 hover:ring-[var(--m-line-2)] hover:ring-offset-1"}`}
            style={{ background: c.hex, boxShadow: farg === c.hex ? undefined : "inset 0 0 0 1px rgba(0,0,0,0.18)" }}
          />
        ))}
        {p.clubColor ? (
          <button type="button" onClick={() => onFarg("klubb")} aria-pressed={farg === "klubb"} className={chip(farg === "klubb")}>
            Klubbens mörkaste
          </button>
        ) : null}
      </div>
      {low.length ? (
        <p className="m-dam text-[12.5px]">
          Lager:{" "}
          {low.map((l, i) => (
            <span key={l.name}>
              {i ? " · " : ""}
              {l.name} – <StockNote label={{ ...l.label, text: l.label.text.charAt(0).toLowerCase() + l.label.text.slice(1) }} />
            </span>
          ))}
        </p>
      ) : null}
      {zone && p.zones ? (
        <>
          <p className="m-oga-utan mt-3 flex flex-wrap items-baseline gap-x-1.5">
            {zone.teknik ?? "Tryck"}
            {zone.breddCm && zone.hojdCm ? (
              <span className={varde}>
                högst {cm(zone.breddCm)} × {cm(zone.hojdCm)} cm
              </span>
            ) : null}
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Tryckets plats på ${p.name}`}>
            {p.zones.map((x) => (
              <button key={x.id} type="button" onClick={() => onYta(x.id)} aria-pressed={zone.id === x.id} className={chip(zone.id === x.id)}>
                {x.yta}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function TaBortOverallt({ clubs, busy, onTaBort }: { clubs: number; busy: boolean; onTaBort: () => void }) {
  const stang = useStangRuta();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        stang();
        onTaBort();
      }}
      className="m-knapp-tyst m-bred m-fara"
    >
      {busy ? "Tar bort…" : `Ta bort designen ur alla klubbar (${fmtN(clubs)})`}
    </button>
  );
}

/**
 * `catalogNote` säger var produkterna kommer ifrån (New Waves hubb, Crafts produktdata eller platshållarna).
 */
export function CollectionBuilder({
  templates,
  products,
  designs: initialDesigns,
  preset = {},
  catalogNote = "plaggen är platshållare tills Crafts produktdata finns",
  demo = false,
}: {
  templates: TemplateOption[];
  products: ProductOption[];
  designs: SavedDesign[];
  preset?: Preset;
  catalogNote?: string;
  /** Demoläget: kollektionen märks som demo, så att klubbarnas fotografier återanvänds i stället för att göras om. */
  demo?: boolean;
}) {
  // 1. Designerna
  const [mode, setMode] = useState<"ordmall" | "fil" | "sparad">(preset.designIds?.length && !preset.templates?.length ? "sparad" : "ordmall");
  // En förvald mall längre ner i listan syns direkt.
  const [allTemplates, setAllTemplates] = useState(() => (preset.templates ?? []).some((id) => templates.findIndex((t) => t.id === id) >= TEMPLATES_SHOWN));
  const [designs, setDesigns] = useState(initialDesigns);
  const [chosen, setChosen] = useState<Chosen[]>(() => {
    const fromTemplates = (preset.templates ?? []).flatMap((id): Chosen[] => {
      const t = templates.find((x) => x.id === id);
      return t ? [{ key: `t:${t.id}`, name: (preset.templates!.length === 1 && preset.name) || t.name, type: "ordmall", template: t.id }] : [];
    });
    const fromSaved = (preset.designIds ?? []).flatMap((id): Chosen[] => {
      const d = initialDesigns.find((x) => x.id === id);
      return d ? [{ key: `d:${d.id}`, name: d.name, type: d.type, template: d.template, designId: d.id, art: d.art }] : [];
    });
    return [...fromTemplates, ...fromSaved];
  });
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  // 2. Produkterna
  const [skus, setSkus] = useState<string[]>(() => {
    const own = (preset.skus ?? []).filter((s) => products.some((p) => p.sku === s));
    return own.length ? own : defaultSkus(products);
  });
  /** Plaggets färg per artikelnummer: "auto", "klubb" eller en färg. */
  const [colors, setColors] = useState<Record<string, string>>(preset.colors ?? {});
  /** Tryckets plats per artikelnummer på New Waves plagg; saknas = mitt på bröstet. */
  const [zones, setZones] = useState<Record<string, PrintZoneOption["id"]>>({});
  /** Plagget vars färg och tryckyta visas i panelen (en ruta på mindre skärmar): det senast valda, eller det första. */
  const [aktiv, setAktiv] = useState("");
  const [valRuta, setValRuta] = useState(false);
  const harVal = (p: ProductOption) => p.kind === "plagg" && Boolean(p.colorOptions?.length || p.clubColor);
  const valbara = products.filter((p) => skus.includes(p.sku) && harVal(p));
  const aktivP = valbara.find((p) => p.sku === aktiv) ?? valbara[0];
  /** Färger som saknar foto i en vy ("artikel färg vy"): då visas plaggets första färg i den vyn. */
  const [utanVy, setUtanVy] = useState<string[]>([]);
  /** Det kontrollen av texterna såg i förhandsvisningen, för just de valen (`key`). */
  const [textKoll, setTextKoll] = useState<{ key: string; rows: { id: string; name: string; design: string; text: string }[] } | null>(null);
  // 3. Klubbarna
  const [clubs, setClubs] = useState<Club[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [q, setQ] = useState("");
  const [sport, setSport] = useState(preset.sport ?? "");
  const [county, setCounty] = useState(preset.county ?? "");
  const [municipality, setMunicipality] = useState(preset.municipality ?? "");
  const [typ, setTyp] = useState("");
  const [land, setLand] = useState("");
  /** Klubben vars märke läggs till eller granskas i rutan. */
  const [markeFor, setMarkeFor] = useState<Club | null>(null);
  const [onlyPicked, setOnlyPicked] = useState(false);
  const [picked, setPicked] = useState<string[]>(preset.clubIds ?? []);
  const [limit, setLimit] = useState(PAGE);
  // 4. Texterna och fördelningen
  const [variants, setVariants] = useState<VariantChoice[]>([STANDARD_VARIANT]);
  const [clubVariants, setClubVariants] = useState<Record<string, VariantChoice[]>>({});
  /** Klubbens typsnitt i stället för wordmarkets, för klubbarna som har ett. */
  const [typsnitt, setTypsnitt] = useState(false);
  const [fixed, setFixed] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [distLimit, setDistLimit] = useState(DIST_PAGE);
  // 5–6. Förhandsvisning och publicering
  /**
   * Förhandsvisningen, klubb för klubb allt eftersom den hämtas. `total` är antalet klubbar som hämtas, och `visad` att
   * laddningsbannern har stått klart på 100 % och lämnat plats åt beskedet.
   */
  const [preview, setPreview] = useState<{ key: string; perKlubb: Record<string, PreviewItem[]>; total: number; visad: boolean } | null>(null);
  /** Förhandsvisningen som senast hämtades färdigt: den hämtas inte om när steget öppnas igen utan att något ändrats. */
  const previewKlar = useRef("");
  const [content, setContent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  /** Kollektionen är godkänd och sidan Sociala medier öppnas. */
  const [leaving, setLeaving] = useState(false);
  /** Steget som visas. Med en förvald design börjar guiden på produkterna – utom i demoläget, där varje steg ska visas. */
  const [steg, setSteg] = useState<StegId>(() => (!chosen.length || demo ? "design" : initialDesigns.some((d) => d.halsduk) ? "klubbar" : "produkter"));
  const [seen, setSeen] = useState<StegId[]>([]);
  /** Produkten som visas stor, med foto och 3D. */
  const [view, setView] = useState<(PreviewItem & { clubName: string }) | null>(null);
  /** Plagget vars tryck ändras del för del (./TryckDelar.tsx). */
  const [tryck, setTryck] = useState<PreviewItem | null>(null);
  /** Höjs för att fråga bildgranskaren igen när ett besked saknades. */
  const [again, setAgain] = useState(0);
  // Bildgranskarens stopp kan hävas av en person med en motivering (leverantörssvaret 2.2, 5.5.3); det loggas.
  // Hävningen gäller stoppen som visades (plagg, färg och yta) och valen de visades för (`key`): ändras något granskas det på nytt.
  const far = useFar();
  const [hav, setHav] = useState<{ key: string; motivering: string; stopp: HavtStopp[] } | null>(null);
  const [havUtkast, setHavUtkast] = useState("");
  const [havOppen, setHavOppen] = useState(false);
  const router = useRouter();

  /** Läser klubbvalet, och igen när en klubb lagts till eller godkänts. */
  const lasKlubbar = useCallback(async () => {
    const res = await fetch("/api/v1/craft/clubs?v=4");
    if (!res.ok) throw new Error();
    const list = tillKlubbar(await res.json());
    setClubs(list);
    // Förvalda klubbar som inte finns i registret, eller vars märke inte är godkänt än, faller bort.
    const known = new Set(list.filter((c) => c.vector).map((c) => c.id));
    setPicked((p) => (p.every((id) => known.has(id)) ? p : p.filter((id) => known.has(id))));
    return known;
  }, []);
  useEffect(() => {
    lasKlubbar().catch(() => setLoadError(true));
  }, [lasKlubbar]);
  /** En klubb som just godkänts väljs direkt. */
  const godkand = async (id: string, valbar: boolean) => {
    setMarkeFor(null);
    const known = await lasKlubbar().catch(() => null);
    if (valbar && known?.has(id)) setPicked((p) => (p.includes(id) ? p : [...p, id]));
  };

  const byId = useMemo(() => new Map((clubs ?? []).map((c) => [c.id, c])), [clubs]);
  const pickedSet = useMemo(() => new Set(picked), [picked]);

  // Varje filter räknas med de andra, så att siffrorna visar vad ett val ger.
  const words = fold(q).split(/\s+/).filter(Boolean);
  const all = clubs ?? [];
  const base = all.filter((c) => (!onlyPicked || pickedSet.has(c.id)) && words.every((w) => c.text.includes(w)));
  const bySport = (c: Club) => !sport || c.sport === sport;
  const byCounty = (c: Club) => !county || c.county === county;
  const byTown = (c: Club) => !municipality || c.municipality === municipality;
  // De valbara först: klubbar utan vektoriserat märke visas gråa efter dem.
  const byTyp = (c: Club) => !typ || c.typ === typ;
  const byLand = (c: Club) => !land || c.land === land;
  const matching = base.filter((c) => bySport(c) && byCounty(c) && byTown(c) && byTyp(c) && byLand(c));
  // Bland dem kommer de som väntar på granskning först.
  const filtered = [...matching.filter((c) => c.vector), ...matching.filter((c) => !c.vector && c.lage), ...matching.filter((c) => !c.vector && !c.lage)];
  const selectable = filtered.filter((c) => c.vector);
  const slag = base.filter((c) => byTyp(c) && byLand(c));
  const sports = facet(slag.filter((c) => byCounty(c) && byTown(c)), "sport");
  const counties = facet(slag.filter((c) => bySport(c) && byTown(c)), "county");
  const towns = facet(slag.filter((c) => bySport(c) && byCounty(c)), "municipality");
  // Typen och landet visas när registret har mer än en att välja på.
  const flerTyper = Boolean(typ) || new Set(all.map((c) => c.typ)).size > 1;
  const flerLander = Boolean(land) || new Set(all.map((c) => c.land)).size > 1;
  const flerSlag = flerTyper || flerLander;
  const typer = facet(base.filter((c) => byLand(c) && bySport(c) && byCounty(c) && byTown(c)), "typ");
  const lander = facet(base.filter((c) => byTyp(c) && bySport(c) && byCounty(c) && byTown(c)), "land");
  const allFiltered = selectable.length > 0 && selectable.every((c) => pickedSet.has(c.id));
  const filtering = Boolean(q.trim() || sport || county || municipality || typ || land || onlyPicked);

  const toggleClub = (id: string) => byId.get(id)?.vector && setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const pickFiltered = () => {
    if (allFiltered) {
      const out = new Set(selectable.map((c) => c.id));
      setPicked((p) => p.filter((id) => !out.has(id)));
    } else setPicked((p) => [...new Set([...p, ...selectable.map((c) => c.id)])]);
  };

  const toggleChosen = (c: Chosen) => setChosen((list) => (list.some((x) => x.key === c.key) ? list.filter((x) => x.key !== c.key) : [...list, c]));
  const chosenKeys = chosen.map((c) => c.key);
  const chosenBy = new Map(chosen.map((c) => [c.key, c]));
  const sample = picked[0] ?? SAMPLE;
  const sampleFacts = factsOf(byId.get(sample));

  // Fördelningen: klubbar i samma kommun får olika designer så långt det går; Crafts egna val per klubb räknas med.
  const pickedClubs = useMemo(() => picked.map((id) => ({ id, municipality: byId.get(id)?.municipality ?? "" })), [picked, byId]);
  const assigned = useMemo(() => distribute(pickedClubs, chosenKeys, fixed), [pickedClubs, chosenKeys.join("|"), fixed]); // eslint-disable-line react-hooks/exhaustive-deps
  const crowd = chosen.length ? crowded(pickedClubs, assigned) : [];
  const variantsOf = (id: string) => clubVariants[id] ?? variants;
  const appliesTo = (id: string) => chosenBy.get(assigned[id])?.type === "ordmall";
  const anyWordmark = chosen.some((c) => c.type === "ordmall");

  // Klubbarna som har ett eget typsnitt, de vars typsnitt vi saknar, och de som ska få sitt smeknamn men inte har något.
  const medTypsnitt = picked.filter((id) => appliesTo(id) && byId.get(id)?.typsnitt === "finns");
  const utanTypsnitt = picked.filter((id) => appliesTo(id) && byId.get(id)?.typsnitt === "saknas");
  const villHaSmeknamn = (v: VariantChoice) => v.main.from === "smeknamn" || v.sub.from === "smeknamn";
  const utanSmeknamn = picked.filter((id) => appliesTo(id) && !byId.get(id)?.nickname && usable(variantsOf(id)).some(villHaSmeknamn));

  /** Klubbens varianter med texterna ifyllda, utan dubbletter – som servern gör dem. */
  const resolved = (id: string) => {
    if (!appliesTo(id)) return [{ key: "", label: "" }];
    const facts = factsOf(byId.get(id));
    if (!facts) return [{ key: "", label: "" }];
    const out = new Map<string, string>();
    for (const v of usable(variantsOf(id))) {
      const t = variantTexts(v, facts);
      out.set(variantKey(t), variantLabel(t));
    }
    return [...out].map(([key, label]) => ({ key, label }));
  };
  const productCount = picked.reduce((n, id) => n + resolved(id).length * skus.length, 0);

  // Förhandsvisningen: de första klubbarna, en förfrågan per design.
  const previewClubs = picked.slice(0, PREVIEW_MAX);
  const chosenColors = Object.fromEntries(Object.entries(colors).filter(([sku, c]) => c !== "auto" && skus.includes(sku)));
  const chosenZones = Object.fromEntries(Object.entries(zones).filter(([sku, z]) => z !== "mitt" && skus.includes(sku) && products.find((p) => p.sku === sku)?.zones?.some((x) => x.id === z)));
  const variantPayload = (ids: string[]) => Object.fromEntries(ids.filter((id) => appliesTo(id) && !isStandard(variantsOf(id))).map((id) => [id, variantsOf(id)]));
  const previewBodies = chosen.length && skus.length && previewClubs.length
    ? chosen.flatMap((c) => {
        const ids = previewClubs.filter((id) => assigned[id] === c.key);
        return ids.length ? [{ designId: c.designId, template: c.designId ? undefined : c.template, clubIds: ids, skus, colors: chosenColors, zones: chosenZones, variants: variantPayload(ids), ...(typsnitt && medTypsnitt.length ? { klubbensTypsnitt: true } : {}) }] : [];
      })
    : [];
  const valKey = JSON.stringify(previewBodies);
  const havNu = hav?.key === valKey ? hav : null;
  // Förhandsvisningen hämtas först när steget öppnas: då granskar bildgranskaren varje plagg, färg och yta.
  const previewKey = previewBodies.length && steg === "forhandsvisning" ? JSON.stringify([again, previewBodies]) : "";

  useEffect(() => {
    if (!previewKey || previewKlar.current === previewKey) return;
    let live = true;
    type Body = { clubIds: string[]; variants: Record<string, VariantChoice[]> } & Record<string, unknown>;
    // En förfrågan per klubb, några åt gången: klubbarna fylls i allt eftersom, och förloppet i bannern är det verkliga.
    const bodies = (JSON.parse(previewKey) as [number, Body[]])[1].flatMap((b) => b.clubIds.map((id) => ({ ...b, clubIds: [id], variants: b.variants[id] ? { [id]: b.variants[id] } : {} })));
    const t = setTimeout(() => {
      setPreview({ key: previewKey, perKlubb: {}, total: bodies.length, visad: false });
      let next = 0;
      const arbeta = async () => {
        while (live && next < bodies.length) {
          const body = bodies[next++];
          const items = await post<{ items: PreviewItem[] }>("/api/v1/craft/preview", body).then((r) => r.items).catch(() => [] as PreviewItem[]);
          if (!live) return;
          setPreview((v) => (v?.key === previewKey ? { ...v, perKlubb: { ...v.perKlubb, [body.clubIds[0]]: items } } : v));
        }
      };
      void Promise.all(Array.from({ length: Math.min(PREVIEW_SAMTIDIGT, bodies.length) }, arbeta)).then(() => {
        if (!live) return;
        previewKlar.current = previewKey;
        // Bannern står kvar på 100 % ett ögonblick innan beskedet tar över.
        setTimeout(() => setPreview((v) => (v?.key === previewKey ? { ...v, visad: true } : v)), 900);
      });
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [previewKey]);

  useEffect(() => {
    if (!view) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setView(null);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [view]);

  // Rätten att använda filen bekräftas innan den laddas upp (leverantörssvaret 5.4).
  const [ratt, setRatt] = useState<string | null>(null);
  const chooseFile = (f: File | undefined) => {
    if (!f) return;
    setError("");
    setFile(f);
    setFileName(f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 60));
  };
  const upload = async () => {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const form = new FormData();
      form.set("name", fileName.trim() || "Egen design");
      form.set("file", file);
      if (ratt) form.set("ratt", ratt);
      const res = await fetch("/api/v1/craft/designs", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { design?: SavedDesign; error?: string };
      if (!res.ok || !json.design) throw new Error(json.error ?? "Kunde inte ladda upp filen.");
      const d = json.design;
      setDesigns((list) => [d, ...list]);
      setChosen((list) => [...list, { key: `d:${d.id}`, name: d.name, type: "fil", designId: d.id, art: d.art }]);
      setFile(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte ladda upp filen.");
    } finally {
      setUploading(false);
    }
  };

  /** Tar bort en sparad design ur alla klubbars shoppar, eller lägger tillbaka det som togs bort. */
  const removeEverywhere = async (d: SavedDesign, undo?: Removal) => {
    if (!undo && !window.confirm(`Ta bort ”${d.name}” ur ${plural(d.clubs ?? 0, "klubbshop", "klubbshoppar")}? Produkterna försvinner ur shopparna men finns kvar i ordrarna som redan gjorts.`)) return;
    setRemoving(d.id);
    setError("");
    try {
      const res = await post<{ removed?: number; restored?: number; ids: string[]; clubs: number }>(`/api/v1/craft/designs/${d.id}/remove`, undo ? { restore: undo.ids } : {});
      setDesigns((list) => list.map((x) => (x.id === d.id ? { ...x, published: undo ? (x.published ?? 0) + res.ids.length : 0, clubs: undo ? res.clubs : 0 } : x)));
      setRemoval(undo ? { ...undo, undone: true } : { designId: d.id, name: d.name, ids: res.ids, clubs: res.clubs });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte ta bort designen.");
    } finally {
      setRemoving(null);
    }
  };

  /** Publicerar design för design, klubbarna i omgångar om BATCH; efter ett fel fortsätter `resume` där publiceringen stannade. */
  const publish = async (resume?: Run) => {
    if (!resume && (!chosen.length || !skus.length || !picked.length)) return;
    setBusy(true);
    setError("");
    let job =
      resume ??
      ({
        groups: chosen.flatMap((c) => {
          const ids = picked.filter((id) => assigned[id] === c.key);
          return ids.length ? [{ key: c.key, name: c.name, type: c.type, template: c.template, designId: c.designId, clubIds: ids, done: 0 }] : [];
        }),
        skus: [...skus],
        colors: chosenColors,
        zones: chosenZones,
        variants: variantPayload(picked),
        ...(typsnitt && medTypsnitt.length ? { klubbensTypsnitt: true } : {}),
        content,
        published: 0,
        stopped: 0,
        okClubs: [],
        okSkus: [],
        drafts: 0,
        draftsKnown: true,
        contentFailed: false,
        ...(havNu ? { hav: { motivering: havNu.motivering, stopp: havNu.stopp } } : {}),
        batch: Math.min(skus.some((sku) => products.find((p) => p.sku === sku)?.kind === "halsduk") ? BATCH_HALSDUK : BATCH, Math.max(1, Math.ceil(picked.length / OMGANGAR))),
      } satisfies Run);
    setRun(job);
    try {
      for (let g = 0; g < job.groups.length; g++) {
        let group = job.groups[g];
        if (!group.designId) {
          const made = await post<{ design: SavedDesign }>("/api/v1/craft/designs", { name: group.name.slice(0, 60), template: group.template, ...(demo ? { demo: true } : {}) });
          group = { ...group, designId: made.design.id };
          job = { ...job, groups: job.groups.map((x, i) => (i === g ? group : x)) };
          setRun(job);
          setDesigns((d) => [made.design, ...d]);
          setChosen((list) => list.map((c) => (c.key === group.key ? { ...c, designId: made.design.id } : c)));
        }
        while (group.done < group.clubIds.length) {
          const part = group.clubIds.slice(group.done, group.done + job.batch);
          const vars = Object.fromEntries(part.filter((id) => job.variants[id]).map((id) => [id, job.variants[id]]));
          const res = await post<{ published: number; clubIds: string[]; skus: string[]; stoppadeAntal?: number }>(`/api/v1/craft/designs/${group.designId}/publish`, {
            clubIds: part,
            skus: job.skus,
            colors: job.colors,
            ...(Object.keys(job.zones).length ? { zones: job.zones } : {}),
            ...(Object.keys(vars).length ? { variants: vars } : {}),
            ...(job.klubbensTypsnitt ? { klubbensTypsnitt: true } : {}),
            ...(job.hav ? { havStopp: job.hav } : {}),
          });
          group = { ...group, done: group.done + part.length };
          job = { ...job, groups: job.groups.map((x, i) => (i === g ? group : x)), published: job.published + res.published, stopped: job.stopped + (res.stoppadeAntal ?? 0), okClubs: [...new Set([...job.okClubs, ...res.clubIds])], okSkus: [...new Set([...job.okSkus, ...res.skus])] };
          // Innehåll och mejlutkast till klubbarna i omgången (del E). Går det inte står publiceringen ändå kvar.
          if (job.content && res.clubIds.length) {
            const made = await fetch("/api/v1/craft/innehall", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId: group.designId, clubIds: res.clubIds, ...(preset.season ? { season: preset.season.id } : {}) }) })
              .then(async (r) => (r.ok ? { n: draftCount(await r.json().catch(() => null)) } : null))
              .catch(() => null);
            job = made ? { ...job, drafts: job.drafts + (made.n ?? 0), draftsKnown: job.draftsKnown && made.n !== null } : { ...job, contentFailed: true };
          }
          setRun(job);
        }
        job = { ...job, groups: job.groups.map((x, i) => (i === g ? group : x)) };
      }
      if (!job.published) throw new Error(job.stopped ? "Inget skapades: alla produkter stoppades. Se varför i förhandsvisningen." : "Inget skapades.");
      // Steg 6: det som skapats, klubb för klubb – fotografier, produkterna i 3D, story, affisch och texter.
      const ids = job.groups.flatMap((x) => (x.designId ? [x.designId] : []));
      setRun(null);
      setLeaving(true);
      router.push(`/newwave/craft/klubbkollektion/sociala-medier?design=${ids.map(encodeURIComponent).join(",")}${job.stopped ? `&stoppade=${job.stopped}` : ""}${job.content && !job.contentFailed ? "" : "&utan=1"}`);
    } catch (e) {
      setRun(job);
      const why = e instanceof Error ? e.message : "Kunde inte publicera.";
      const total = job.groups.reduce((n, x) => n + x.clubIds.length, 0);
      const doneN = job.groups.reduce((n, x) => n + x.done, 0);
      setError(total > BATCH || job.groups.length > 1 ? `${why.replace(/\.$/, "")} – ${fmtN(doneN)} av ${fmtN(total)} klubbar är publicerade.` : why);
    } finally {
      setBusy(false);
    }
  };

  // Kontrollen av texterna: varje wordmark ritas för sina klubbar, utan AI, och det som blir för litet eller står på
  // två rader räknas – samma kontroll som i designstudion. Klubbar med egna texter (varianter) hoppas över.
  const textPar = steg === "forhandsvisning" ? chosen.flatMap((c) => (c.type === "ordmall" && c.template ? [{ template: c.template, design: c.name, clubs: previewClubs.filter((id) => assigned[id] === c.key && resolved(id).every((k) => !k.key)) }] : [])).filter((x) => x.clubs.length) : [];
  const textKey = JSON.stringify(textPar);
  useEffect(() => {
    const par = JSON.parse(textKey) as typeof textPar;
    if (!par.length) return;
    let live = true;
    Promise.all(
      par.map(async (x) => {
        const res = await fetch("/api/v1/newwave/wordmark/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ template: x.template, clubs: x.clubs.slice(0, 60) }) });
        if (!res.ok) return [];
        const { checked } = (await res.json()) as { checked: ClubCheck[] };
        return summera(checked).flagged.map((c) => ({ id: c.id, name: c.name, design: x.design, text: worthSeeing(c.notes)[0]?.text ?? "" }));
      }),
    )
      .then((rows) => live && setTextKoll({ key: textKey, rows: rows.flat() }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [textKey]);
  const textRader = textKoll?.key === textKey ? textKoll.rows : [];
  const previewNow = preview?.key === previewKey ? preview : null;
  const previewDone = Boolean(previewNow && Object.keys(previewNow.perKlubb).length >= previewNow.total);
  // Beskeden gäller allt som visas, så de räknas först när alla klubbar är hämtade – i klubbarnas ordning.
  const previewItems = previewNow && previewDone ? previewClubs.flatMap((id) => previewNow.perKlubb[id] ?? []) : null;
  /** Klubbarna i förhandsvisningen vars halsduk inte kan bära wordmarket. */
  const classic = [...new Map((previewItems ?? []).filter((i) => i.note).map((i) => [i.clubId, i])).values()];
  const annanKlubb = [...new Map((previewItems ?? []).filter((i) => i.gjordFor).map((i) => [i.clubId, i])).values()];
  const utanforPaketet = (previewItems ?? []).find((i) => i.utanforPaketet)?.utanforPaketet;
  const langtIfran = [...new Map((previewItems ?? []).filter((i) => i.garn?.langt.length).map((i) => [i.clubId, i])).values()];
  const markesfel = [...new Map((previewItems ?? []).filter((i) => i.market).map((i) => [i.clubId, i])).values()];
  const ready = Boolean(chosen.length && skus.length && picked.length);
  const at = ORDER.indexOf(steg);
  /** Ett steg går att öppna när stegen före det har det som krävs: en design, en produkt och en klubb. */
  const open5 = (id: StegId | undefined) => {
    const i = id ? ORDER.indexOf(id) : -1;
    return i >= 0 && (i < 1 || chosen.length > 0) && (i < 2 || skus.length > 0) && (i < 3 || picked.length > 0);
  };
  const go = (id: StegId) => {
    if (!open5(id) || busy || leaving || id === steg) return;
    setSeen((s) => (s.includes(steg) ? s : [...s, steg]));
    setSteg(id);
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const was = (id: StegId) => seen.includes(id) || ORDER.indexOf(id) < at;
  const stegrad = KOLLEKTION_STEG.map((s) => {
    const id = s.id as StegId;
    if (id === "sociala-medier") return { ...s, locked: true };
    const note =
      id === "design" ? (chosen.length === 1 ? chosen[0].name : chosen.length ? `${chosen.length} designer` : undefined) : id === "produkter" ? (skus.length ? plural(skus.length, "produkt", "produkter") : undefined) : id === "klubbar" ? (picked.length ? plural(picked.length, "klubb", "klubbar") : undefined) : undefined;
    const done = id === "design" ? chosen.length > 0 : id === "produkter" ? skus.length > 0 && was(id) : id === "klubbar" ? picked.length > 0 : id === "texter" ? was(id) : false;
    return { ...s, note, done, locked: !open5(id) };
  });
  /** Det som står i raden nederst: vad som är valt i steget, eller vad som saknas. */
  const missing =
    steg === "design"
      ? chosen.length ? list(chosen.map((c) => c.name)) : "Välj minst en design"
      : steg === "produkter"
        ? skus.length ? plural(skus.length, "produkt vald", "produkter valda") : "Välj minst en produkt"
        : steg === "klubbar"
          ? picked.length ? plural(picked.length, "klubb vald", "klubbar valda") : "Välj minst en klubb"
          : "Välj designer, produkter och klubbar";
  // Bildgranskarens besked om det som visas: allt som inte är godkänt stoppas innan något skapas.
  const reviewing = steg === "forhandsvisning" && Boolean(previewKey) && !previewItems;
  const reviewed = (previewItems ?? []).filter((i) => i.review);
  // Bildgranskaren tittar på New Waves plagg. En egen produkt prövas mot teknikens mått och regler.
  const tryckta = reviewed.filter((i) => !i.review?.stickat);
  const stickade = reviewed.length - tryckta.length;
  const trycktText = !tryckta.some((i) => i.review?.egen)
    ? `Bildgranskaren har godkänt ${tryckta.length === 1 ? "trycket" : `alla ${fmtN(tryckta.length)} tryck`}`
    : tryckta.length === 1
      ? "Motivet går att tillverka"
      : `Alla ${fmtN(tryckta.length)} motiv går att tillverka`;
  const stickText = stickade === 1 ? "alsduken går att sticka" : `alla ${fmtN(stickade)} halsdukar går att sticka`;
  const godkandText = !stickade ? trycktText : tryckta.length ? `${trycktText}, och ${stickade === 1 ? "h" : ""}${stickText}` : stickade === 1 ? `H${stickText}` : `A${stickText.slice(1)}`;
  const allaStopp = reviewed.filter((i) => i.review?.besked === "stoppad");
  const arHavd = (i: PreviewItem) => Boolean(havNu?.stopp.some((s) => sammaStopp(s, stoppet(i))));
  const havda = allaStopp.filter(arHavd);
  const stopped = allaStopp.filter((i) => !arHavd(i));
  // New Waves egna regler går inte att häva: där går det inte att trycka.
  const havbara = stopped.filter((i) => !i.review?.regel);
  const unreviewed = reviewed.filter((i) => i.review?.besked === "ogranskad");
  const moved = reviewed.filter((i) => i.review?.besked === "flyttad");
  const forenklade = reviewed.filter((i) => i.review && forenklad(i.review));
  // Antalet i nedersta raden: det som faktiskt skapas. Förhandsvisningen visar bara de första klubbarna, så med fler
  // klubbar än så är antalet ett tak – resten granskas när kollektionen skapas.
  const blocked = stopped.length + unreviewed.length;
  const createCount =
    steg === "forhandsvisning" && blocked
      ? picked.length <= previewClubs.length
        ? plural(Math.max(0, productCount - blocked), "produkt", "produkter")
        : `högst ${plural(productCount, "produkt", "produkter")}`
      : plural(productCount, "produkt", "produkter");
  const creatable = !previewItems || !previewItems.length || previewItems.some((i) => reviewOk(i.review) || arHavd(i));
  // Medan bildgranskaren arbetar visar laddningsbannern vid knapparna förloppet; beskedet står här när den är klar.
  const reviewNote = !ready || reviewing ? null : stopped.length || havda.length || unreviewed.length ? (
    <div className="grid gap-1.5 rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-5 py-3.5 text-[13.5px] text-[var(--m-danger)]" role="alert">
      {havda.length && havNu ? (
        <p>
          <span className="font-bold">Stoppet är hävt</span> för {plural(havda.length, "produkt", "produkter")}: ”{havNu.motivering}”.{" "}
          <button type="button" onClick={() => setHav(null)} className="font-bold underline underline-offset-4">
            Ångra
          </button>
        </p>
      ) : null}
      {stopped.length ? (
        <div className="grid gap-2">
          <p>
            <span className="font-bold">{plural(stopped.length, "produkt skapas inte", "produkter skapas inte")}.</span> {stopped[0].review?.skal ?? "Trycket ligger över ett hinder."} {stopped[0].review?.stickat && designs.some((d) => d.halsduk) ? "Ändra den på sidan Halsdukar." : stopped[0].review?.stickat ? "Välj ett annat wordmark i steg 1 eller andra texter i steg 4." : stopped[0].review?.tryckdel ? "Öppna plagget och ändra trycket." : stopped[0].review?.egen ? "Välj en annan yta i steg 2 eller en annan design." : "Välj en annan färg eller yta i steg 2."}{" "}
            {far.godkanna && !far.hinder.shoppar && havbara.length ? (
              <button type="button" onClick={() => setHavOppen((v) => !v)} className="font-bold underline underline-offset-4" data-hav>
                Häv stoppet
              </button>
            ) : null}
          </p>
          {havOppen ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid min-w-[240px] flex-1 gap-1 text-[12.5px] font-semibold">
                Motivering
                <input value={havUtkast} onChange={(e) => setHavUtkast(e.target.value)} maxLength={300} className="m-in min-h-10 bg-[var(--m-surface)] text-[var(--m-ink)]" data-hav-motivering />
              </label>
              <button
                type="button"
                className="m-knapp m-liten"
                disabled={havUtkast.trim().length < 5}
                onClick={() => {
                  setHav({ key: valKey, motivering: havUtkast.trim(), stopp: [...(havNu?.stopp ?? []), ...havbara.map(stoppet)].filter((s, i, l) => l.findIndex((x) => sammaStopp(x, s)) === i) });
                  setHavOppen(false);
                }}
              >
                Häv
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {unreviewed.length ? (
        <p>
          {plural(unreviewed.length, "produkt kunde inte granskas", "produkter kunde inte granskas")} just nu.{" "}
          <button type="button" onClick={() => setAgain((n) => n + 1)} className="font-bold underline underline-offset-4">
            Granska igen
          </button>
        </p>
      ) : null}
    </div>
  ) : reviewed.length ? (
    <p className="flex items-center gap-2.5 text-[14px] font-semibold" role="status">
      <Tick on />
      <span>
        {godkandText}
        {moved.length ? ` · ${fmtN(moved.length)} i en annan yta` : ""}
        {forenklade.length ? <span className="text-[var(--m-orange)]"> · {plural(forenklade.length, "är förenklat", "är förenklade")}, titta på {forenklade.length === 1 ? "bilden" : "bilderna"}</span> : null}
      </span>
    </p>
  ) : null;
  const files = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  const thumb = (c: Pick<Chosen, "art" | "template">) => c.art ?? (c.template ? wordmarkUrlNu({ template: c.template, icon: true, ornament: true }, sample, "light", 480) : undefined);
  const perDesign = chosen.map((c) => ({ c, n: picked.filter((id) => assigned[id] === c.key).length }));
  // Fördelningen kommun för kommun, så att grannarna står bredvid varandra.
  const distRows = [...picked].sort((a, b) => (byId.get(a)?.municipality ?? "").localeCompare(byId.get(b)?.municipality ?? "", "sv") || (byId.get(a)?.name ?? a).localeCompare(byId.get(b)?.name ?? b, "sv"));
  const totalClubs = run ? run.groups.reduce((n, x) => n + x.clubIds.length, 0) : 0;
  const doneClubs = run ? run.groups.reduce((n, x) => n + x.done, 0) : 0;
  // Laddningsbannern, samma som när ett eget märke tolkas: från 0 till 100 % medan bildgranskaren tittar på plaggen i
  // förhandsvisningen, och sedan medan kollektionen skapas. Den står ovanför knapparna, där den alltid syns.
  const reviewDone = previewNow ? Object.keys(previewNow.perKlubb).length : 0;
  const reviewTotal = previewNow?.total ?? previewClubs.length;
  const banner =
    (busy && run) || leaving ? (
      <AgentLoader
        key="skapandet"
        inline
        title="Godkänd – öppnar sociala medier…"
        doneText=""
        stages={["Bildgranskaren tittar på varje tryck…", "Skapar produkterna…", ...(run?.content ? ["Gör inläggen till klubbarna…"] : [])]}
        done={doneClubs}
        total={totalClubs}
        complete={leaving}
        sub={`${fmtN(doneClubs)} av ${plural(totalClubs, "klubb klar", "klubbar klara")}`}
        seconds={Math.max(20, totalClubs * 5)}
      />
    ) : steg === "forhandsvisning" && ready && previewKey && !previewNow?.visad ? (
      <AgentLoader
        key={`granskningen ${previewKey}`}
        inline
        title="Granskningen är klar"
        doneText={
          stopped.length || unreviewed.length
            ? "Alla tryck gick inte igenom – se överst i steget."
            : reviewed.length
              ? `${godkandText}.`
              : ""
        }
        stages={["Gör designen till varje klubbs egen…", "Bildgranskaren tittar på plaggen…", "Lägger trycken på plaggen…"]}
        done={reviewDone}
        total={reviewTotal}
        complete={previewDone}
        sub={`${fmtN(reviewDone)} av ${plural(reviewTotal, "klubb klar", "klubbar klara")}`}
        seconds={Math.max(8, reviewTotal * 2)}
      />
    ) : null;

  return (
    <div className="grid min-w-0 gap-[14px]">
      {preset.season ? <SeasonBanner season={preset.season} /> : null}
      <div className="m-verktyg min-w-0 [&>nav]:max-w-full">
        <Stegrad steg={stegrad} aktivt={steg} onValj={(id) => go(id as StegId)} />
      </div>
      <Step
        show={steg === "design"}
        title="Designerna"
        sub={
          <div className="m-filter" role="group" aria-label="Designens källa">
            {(
              [
                ["ordmall", "Wordmark"],
                ["fil", "Egen fil"],
                ["sparad", "Sparade"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setMode(id)} aria-pressed={mode === id}>
                {label}
                {id === "sparad" && designs.length ? <small>{designs.length}</small> : null}
              </button>
            ))}
          </div>
        }
        aside={
          mode === "ordmall" ? (
            <Link href="/newwave/craft/designa/ordmarken?flik=import" className="m-knapp-tyst m-liten">
              Ladda upp ett wordmark
            </Link>
          ) : null
        }
      >
        {mode === "ordmall" ? (
          <>
            <ul className="grid grid-cols-2 gap-[14px] sm:grid-cols-3 xl:grid-cols-5">
              {(allTemplates ? templates : templates.slice(0, TEMPLATES_SHOWN)).map((t) => {
                const on = chosenBy.has(`t:${t.id}`);
                return (
                  <li key={t.id}>
                    <button type="button" onClick={() => toggleChosen({ key: `t:${t.id}`, name: t.name, type: "ordmall", template: t.id })} aria-pressed={on} className={tile(on)}>
                      <span className="m-bild aspect-[4/3]">
                        {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern för klubben */}
                        <img src={wordmarkUrlNu({ template: t.id, icon: true, ornament: true }, sample, "light", 480)} alt="" loading="lazy" className="absolute inset-0 p-[10%]" />
                      </span>
                      <span className="mt-1 block truncate px-1.5 text-[14px] font-bold tracking-[-0.01em]">{t.name}</span>
                      <span className="m-dam block truncate px-1.5 pb-1 text-[12.5px]">{t.own ? "Egen" : t.style}</span>
                      {on ? (
                        <span className="absolute right-3.5 top-3.5">
                          <Tick on />
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            {templates.length > TEMPLATES_SHOWN ? (
              <button type="button" onClick={() => setAllTemplates((v) => !v)} className="m-knapp-tyst m-liten justify-self-start">
                {allTemplates ? "Visa färre" : `Visa alla ${templates.length} wordmarks`}
              </button>
            ) : null}
          </>
        ) : mode === "fil" ? (
          <div
            className={`m-kort p-3 transition-shadow sm:p-4 ${drag ? "shadow-[inset_0_0_0_2px_var(--m-ink)]" : ""}`}
            onDragEnter={(e) => files(e) && setDrag(true)}
            onDragOver={(e) => {
              if (!files(e)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDrag(false)}
            onDrop={(e) => {
              if (!files(e)) return;
              e.preventDefault();
              setDrag(false);
              chooseFile(e.dataTransfer.files[0]);
            }}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
              <div className="grid aspect-[4/3] w-full shrink-0 place-items-center rounded-[var(--m-r-sm)] bg-[var(--m-falt)] shadow-[inset_0_0_0_1px_var(--m-line)] sm:w-[240px]">
                <span className="m-dam px-4 text-center">{file ? file.name : "Släpp en fil här"}</span>
              </div>
              <div className="grid min-w-0 flex-1 gap-3">
                <p className="m-oga-utan">PNG, JPG, WEBP eller SVG · högst 10 MB</p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="m-knapp-tyst cursor-pointer">
                    {file ? "Välj en annan fil" : "Välj fil"}
                    <input type="file" accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => chooseFile(e.target.files?.[0])} />
                  </label>
                  {file ? (
                    <>
                      <input value={fileName} onChange={(e) => setFileName(e.target.value)} maxLength={60} placeholder="Designens namn" aria-label="Designens namn" className="m-in w-auto min-w-0 flex-1 sm:max-w-[260px]" />
                      <button type="button" disabled={uploading || !ratt} title={ratt ? undefined : "Bekräfta rätten först"} onClick={upload} className="m-knapp">
                        {uploading ? "Laddar upp…" : "Ladda upp"}
                      </button>
                    </>
                  ) : null}
                </div>
                {file ? (
                  <label className="flex max-w-[60ch] cursor-pointer items-start gap-3 text-[13.5px] leading-snug">
                    <input type="checkbox" checked={Boolean(ratt)} onChange={(e) => setRatt(e.target.checked ? new Date().toISOString() : null)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" data-ratt />
                    <span>Vi har rätt att använda designen – den är vår egen, beställarens eller klubbens, eller köpt med licens för tryck.</span>
                  </label>
                ) : null}
              </div>
            </div>
          </div>
        ) : designs.length ? (
          <ul className="grid grid-cols-2 gap-[14px] sm:grid-cols-3 xl:grid-cols-5">
            {designs.map((d) => {
              const on = chosenBy.has(`d:${d.id}`);
              const img = thumb(d);
              return (
                <li key={d.id}>
                  <button type="button" onClick={() => toggleChosen({ key: `d:${d.id}`, name: d.name, type: d.type, template: d.template, designId: d.id, art: d.art })} aria-pressed={on} className={tile(on)}>
                    <span className="m-bild aspect-[4/3]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern */}
                      {img ? <img src={img} alt="" loading="lazy" className="absolute inset-0 p-[10%]" /> : null}
                    </span>
                    <span className="mt-1 block truncate px-1.5 text-[14px] font-bold tracking-[-0.01em]">{d.name}</span>
                    <span className="m-dam block truncate px-1.5 pb-1 text-[12.5px]">
                      {d.type === "fil" ? "Egen fil" : "Wordmark"} · {d.published ? `i ${plural(d.clubs ?? 0, "shop", "shoppar")}` : new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short" }).format(new Date(d.createdAt))}
                    </span>
                    {on ? (
                      <span className="absolute right-3.5 top-3.5">
                        <Tick on />
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-kort m-dam px-6 py-5">Inga sparade designer än.</p>
        )}

        {chosen.length ? (
          <Kort rubrik="Valda" slut={<span className="m-antal">{chosen.length}</span>}>
            <ul aria-label="Valda designer">
              {chosen.map((c) => {
                const saved = c.designId ? designs.find((d) => d.id === c.designId) : undefined;
                const img = thumb(c);
                return (
                  <li key={c.key} className="m-rad min-h-[60px] grid-cols-[56px_minmax(0,1fr)_auto] py-2 pl-4 sm:grid-cols-[56px_minmax(0,1fr)_auto_auto] sm:pl-6">
                    <span className="m-bild h-10 w-14 shadow-[inset_0_0_0_1px_var(--m-line)]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern */}
                      {img ? <img src={img} alt="" className="absolute inset-0 p-1" /> : null}
                    </span>
                    {c.designId ? (
                      <span className="min-w-0 truncate font-semibold">{c.name}</span>
                    ) : (
                      <label className="min-w-0">
                        <span className="sr-only">Designens namn</span>
                        <input value={c.name} onChange={(e) => setChosen((l) => l.map((x) => (x.key === c.key ? { ...x, name: e.target.value } : x)))} maxLength={60} placeholder="Designens namn" className="m-in h-9 min-h-9 px-3 font-semibold" />
                      </label>
                    )}
                    <span className="m-dam hidden sm:inline">{saved?.halsduk ? "Sparad halsduk" : c.type === "fil" ? "Egen fil" : "Wordmark"}</span>
                    <span className="flex items-center gap-2">
                      {saved ? (
                        <FlerVal
                          name={saved.name}
                          clubs={saved.clubs ?? 0}
                          published={saved.published ?? 0}
                          busy={removing === saved.id}
                          onTaBort={() => removeEverywhere(saved)}
                          design={saved}
                          templates={templates}
                          onBytt={(b) =>
                            setDesigns((list) => [
                              ...(b.ny ? [b.ny] : []),
                              ...list.map((x) =>
                                x.id === saved.id
                                  ? { ...x, published: Math.max(0, (x.published ?? 0) - b.borttagna), clubs: b.klubbarKvar }
                                  : x.id === b.id
                                    ? { ...x, published: (x.published ?? 0) + b.publicerade, clubs: (x.clubs ?? 0) + b.klubbar }
                                    : x,
                              ),
                            ])
                          }
                        />
                      ) : null}
                      <button type="button" onClick={() => toggleChosen(c)} aria-label={`Ta bort ${c.name} ur valet`} className="m-rund m-kryss">
                        <Kryss />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </Kort>
        ) : null}
        {removal ? (
          <p className="text-[13.5px]" role="status">
            {removal.undone ? `”${removal.name}” är tillbaka i shopparna.` : `”${removal.name}” är borttagen ur ${plural(removal.clubs, "klubbshop", "klubbshoppar")} (${plural(removal.ids.length, "produkt", "produkter")}). Ordrarna som redan gjorts påverkas inte.`}{" "}
            {!removal.undone ? (
              <button
                type="button"
                onClick={() => {
                  const d = designs.find((x) => x.id === removal.designId);
                  if (d) void removeEverywhere(d, removal);
                }}
                className="m-lank underline underline-offset-4"
              >
                Ångra
              </button>
            ) : null}
          </p>
        ) : null}
      </Step>

      <Step show={steg === "produkter"} title="Produkterna" sub={catalogNote}>
        <div className={aktivP ? "grid items-start gap-[14px] xl:grid-cols-[minmax(0,1fr)_300px]" : ""}>
        <ul className={`grid grid-cols-2 items-start gap-[14px] sm:grid-cols-3 ${aktivP ? "" : "xl:grid-cols-4"}`}>
          {products.map((p) => {
            const on = skus.includes(p.sku);
            const stock = stockLabelOf(p);
            const value = colors[p.sku] ?? "auto";
            const shown = (p.colorOptions ?? []).find((c) => c.hex === value);
            const zone = p.zones?.find((x) => x.id === (zones[p.sku] ?? "mitt")) ?? p.zones?.[0];
            // Med ett valt plagg visas fotot i tryckytans vy (ryggen för ryggtryck, sidan för ärmen) i den valda färgen,
            // med ytan inritad. Saknar färgen det fotot visas plaggets första färg.
            const zonFoto = on ? ((shown && zone?.fotoPerFarg?.[shown.hex]) ?? zone?.foto) : undefined;
            const zonUrl = zonFoto && zone?.fotoPerFarg ? zonFoto.url : zonFoto ? ((shown?.photo && !utanVy.includes(`${p.sku} ${shown.hex} ${zonFoto.vy}`) ? shown.photo.replace(/-fram\.jpg/, `-${zonFoto.vy}.jpg`) : null) ?? zonFoto.url) : null;
            const photo = zonUrl ?? ((on && shown?.photo) || p.photo);
            return (
              <li key={p.sku} className={`${tile(on)} flex min-w-0 flex-col`}>
                <button type="button" onClick={() => {
                    setSkus((s) => (on ? s.filter((x) => x !== p.sku) : [...s, p.sku]));
                    if (!on) setAktiv(p.sku);
                  }} aria-pressed={on} className="relative w-full text-left">
                  <span className="m-bild aspect-square">
                    {photo ? (
                      /* eslint-disable-next-line @next/next/no-img-element -- produktfoto */
                      <img
                        src={photo}
                        alt=""
                        loading="lazy"
                        className="absolute inset-0"
                        onError={zonFoto && shown && photo !== zonFoto.url ? () => setUtanVy((u) => [...u, `${p.sku} ${shown.hex} ${zonFoto.vy}`]) : undefined}
                      />
                    ) : (
                      <ScarfIcon />
                    )}
                    {/* Tryckytan på plagget: en streckad ruta där trycket får ligga, i New Waves mått. */}
                    {zonFoto ? (
                      <span
                        aria-hidden
                        data-tryckyta={zone?.id}
                        className="pointer-events-none absolute rounded-[3px] border-[1.5px] border-dashed border-[#0A84FF] bg-[#0A84FF]/10 shadow-[0_0_0_1px_rgba(255,255,255,0.75)]"
                        style={{ left: `${zonFoto.x * 100}%`, top: `${zonFoto.y * 100}%`, width: `${zonFoto.w * 100}%`, height: `${zonFoto.h * 100}%` }}
                      />
                    ) : null}
                  </span>
                  <span className="mt-1 line-clamp-2 min-h-[2.5em] px-1.5 text-[14px] font-bold leading-[1.25] tracking-[-0.01em] sm:line-clamp-1 sm:min-h-0">{p.name}</span>
                  <span className="m-dam block truncate px-1.5 pb-1 text-[12.5px]">
                    {p.egen ? ["Egen produkt", ...(p.priceSek > 0 ? [`${p.priceSek} kr`] : [])].join(" · ") : p.priceSek > 0 ? `${p.priceSek} kr` : "Pris från New Wave"} · {p.kind === "halsduk" ? "Stickeriet" : p.method}
                  </span>
                  {stock ? <StockNote label={stock} className="block truncate px-1.5 pb-1 text-[12px] font-semibold" /> : null}
                  {on ? (
                    <span className="absolute right-1.5 top-1.5">
                      <Tick on />
                    </span>
                  ) : null}
                </button>
                {on && harVal(p) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAktiv(p.sku);
                      setValRuta(!window.matchMedia("(min-width: 1280px)").matches);
                    }}
                    aria-label={`Färg och tryck på ${p.name}`}
                    className={`mt-1 flex min-h-9 items-center gap-2 rounded-[var(--m-r-sm)] px-2 text-left text-[12.5px] font-semibold ${aktivP?.sku === p.sku ? "xl:bg-[var(--m-hov)]" : ""} hover:bg-[var(--m-hov)]`}
                    data-plaggval={p.sku}
                  >
                    {shown ? <span className="h-3.5 w-3.5 shrink-0 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: shown.hex }} aria-hidden /> : null}
                    <span className="min-w-0 flex-1 truncate">
                      {shown?.name ?? (value === "klubb" ? "Klubbens mörkaste" : "Färg automatiskt")}
                      {zone && p.zones ? ` · ${zone.yta}` : ""}
                    </span>
                    <span className="shrink-0 underline underline-offset-4">Ändra</span>
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {aktivP ? (
          <aside className="m-kort sticky top-6 hidden p-5 xl:block" aria-label={`Färg och tryck på ${aktivP.name}`}>
            <h3 className="m-rubrik2 mb-4 truncate">{aktivP.name}</h3>
            <PlaggVal key={aktivP.sku} p={aktivP} farg={colors[aktivP.sku] ?? "auto"} onFarg={(v) => setColors((c) => ({ ...c, [aktivP.sku]: v }))} yta={zones[aktivP.sku] ?? "mitt"} onYta={(id) => setZones((z) => ({ ...z, [aktivP.sku]: id }))} />
          </aside>
        ) : null}
        </div>
        {aktivP ? (
          <Ruta titel={aktivP.name} oppen={valRuta} onStang={() => setValRuta(false)}>
            <PlaggVal key={aktivP.sku} p={aktivP} farg={colors[aktivP.sku] ?? "auto"} onFarg={(v) => setColors((c) => ({ ...c, [aktivP.sku]: v }))} yta={zones[aktivP.sku] ?? "mitt"} onYta={(id) => setZones((z) => ({ ...z, [aktivP.sku]: id }))} />
            <button type="button" className="m-knapp m-bred mt-6" onClick={() => setValRuta(false)}>
              Klar
            </button>
          </Ruta>
        ) : null}
      </Step>

      <Step show={steg === "klubbar"} title="Klubbarna">
        <div className="m-verktyg">
          {/* Med typen och landet är väljarna så många att sökfältet får en egen rad. */}
          <div className={flerSlag ? "w-full" : "w-full sm:w-auto sm:flex-1"}>
            <SearchBox mall value={q} onChange={setQ} placeholder="Sök klubb, ort eller sport" />
          </div>
          {flerTyper ? <Select label="Typ" value={typ} onChange={setTyp} options={typer} all="Alla typer" namn={TYP_NAMN} /> : null}
          {flerLander ? <Select label="Land" value={land} onChange={setLand} options={lander} all="Alla länder" namn={LAND_NAMN} /> : null}
          <Select label="Sport" value={sport} onChange={setSport} options={sports} all="Alla sporter" />
          <Select
            label="Län"
            value={county}
            onChange={(v) => {
              setCounty(v);
              setMunicipality("");
            }}
            options={counties}
            all="Alla län"
          />
          <Select label="Kommun" value={municipality} onChange={setMunicipality} options={towns} all="Alla kommuner" />
        </div>
        <div className="m-verktyg">
          <p className="m-dam mr-auto">
            {clubs ? (
              <>
                <span className="font-bold tabular-nums text-[var(--m-ink)]">{fmtN(selectable.length)}</span> {selectable.length === 1 ? "klubb" : "klubbar"} att välja
                {filtered.length > selectable.length ? ` · ${fmtN(filtered.length - selectable.length)} utan godkänt märke` : ""}
              </>
            ) : loadError ? (
              <span className="m-fel" role="alert">
                Klubbregistret gick inte att läsa.
              </span>
            ) : (
              "Läser klubbregistret…"
            )}
          </p>
          {picked.length ? (
            <button type="button" onClick={() => setOnlyPicked((v) => !v)} aria-pressed={onlyPicked} className={chip(onlyPicked)}>
              Bara valda
            </button>
          ) : null}
          {filtering ? (
            <button
              type="button"
              onClick={() => {
                setQ("");
                setSport("");
                setCounty("");
                setMunicipality("");
                setTyp("");
                setLand("");
                setOnlyPicked(false);
              }}
              className={chip(false)}
            >
              Rensa filtret
            </button>
          ) : null}
          {picked.length ? (
            <button type="button" onClick={() => setPicked([])} className={chip(false)}>
              Rensa valet
            </button>
          ) : null}
          <button type="button" disabled={!selectable.length} onClick={pickFiltered} className="m-lank m-dam px-1 text-[12.5px] underline underline-offset-4 disabled:opacity-50">
            {allFiltered ? "Avmarkera alla" : `Välj alla ${fmtN(selectable.length)}`}
          </button>
          {far.register ? <NyKlubb knapp="m-knapp-tyst m-liten" etikett="Lägg till klubb" onAndrad={() => void lasKlubbar().catch(() => null)} onGodkand={godkand} /> : null}
        </div>
        <Ruta titel={markeFor?.name ?? ""} bred oppen={Boolean(markeFor)} onStang={() => setMarkeFor(null)}>
          {markeFor ? <KlubbMarke id={markeFor.id} onAndrad={() => void lasKlubbar().catch(() => null)} onGodkand={(valbar) => godkand(markeFor.id, valbar)} /> : null}
        </Ruta>
        {picked.length ? (
          <section className="m-kort px-5 py-4" aria-label="Valda klubbar">
            <p className="m-oga-utan mb-2.5">
              {plural(picked.length, "vald klubb", "valda klubbar")}
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {picked.slice(-VALDA_VISAS).reverse().map((id) => {
                const c = byId.get(id);
                return (
                  <li key={id} className="min-w-0">
                    <button type="button" onClick={() => toggleClub(id)} aria-label={`Ta bort ${c?.name ?? id} ur valet`} className="flex h-9 max-w-[240px] items-center gap-2 rounded-full pl-1.5 pr-3 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--m-line-2)] hover:bg-[var(--m-hov)]" data-vald-klubb={id}>
                      <Crest name={c?.name ?? id} logo={c?.logo} colors={[c?.colors[0] ?? "#111111", c?.colors[1] ?? "#FFFFFF"]} size={24} />
                      <span className="truncate">{c?.name ?? id}</span>
                      <span className="h-3 w-3 shrink-0 text-[var(--m-muted)] [&>svg]:h-3 [&>svg]:w-3">
                        <Kryss />
                      </span>
                    </button>
                  </li>
                );
              })}
              {picked.length > VALDA_VISAS ? (
                <li>
                  <button type="button" onClick={() => setOnlyPicked(true)} className={`${chip(false)} h-9`}>
                    och {fmtN(picked.length - VALDA_VISAS)} till
                  </button>
                </li>
              ) : null}
            </ul>
          </section>
        ) : null}
        <section className="m-kort m-lista" aria-label="Klubbarna i registret">
          <ul>
            {filtered.slice(0, limit).map((c, i) => {
              const on = pickedSet.has(c.id);
              const forst = i === 0 ? "border-t-0" : "";
              // Bara klubbar med godkänt märke går att välja: de övriga visas gråa, med skälet och vägen till ett märke.
              if (!c.vector)
                return (
                  <li key={c.id}>
                    <div className={`m-rad min-h-[58px] grid-cols-[34px_minmax(0,1fr)_auto] py-2 ${forst}`} data-gra={c.id}>
                      <span className="opacity-35 grayscale">
                        <Crest name={c.name} logo={c.logo} colors={[c.colors[0], c.colors[1] ?? "#FFFFFF"]} size={34} />
                      </span>
                      <span className="min-w-0 opacity-60">
                        <span className="block truncate font-semibold text-[var(--m-muted)]">{c.name}</span>
                        <span className="m-dam block truncate text-[12.5px]">{c.lage === "vantar" ? "Märket väntar på granskning" : c.lage === "bild" ? "Märket gick inte att göra till vektor" : "Saknar godkänt märke"}</span>
                      </span>
                      {far.register || (far.godkanna && c.lage === "vantar") ? (
                        <button type="button" onClick={() => setMarkeFor(c)} aria-haspopup="dialog" className="m-knapp-tyst m-liten">
                          {c.lage === "vantar" ? (far.godkanna ? "Granska" : "Visa") : "Lägg till märke"}
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => toggleClub(c.id)} aria-pressed={on} className={`m-rad m-rad-klick min-h-[58px] grid-cols-[34px_minmax(0,1fr)_auto_20px] py-2 ${on ? "shadow-[inset_3px_0_0_var(--m-accent)]" : ""} ${forst}`}>
                    <Crest name={c.name} logo={c.logo} colors={[c.colors[0], c.colors[1] ?? "#FFFFFF"]} size={34} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{c.name}</span>
                      <span className="m-dam block truncate text-[12.5px]">{[c.municipality, c.sport].filter(Boolean).join(" · ")}</span>
                    </span>
                    <Swatches colors={c.colors} />
                    <Tick on={on} />
                  </button>
                </li>
              );
            })}
          </ul>
          {clubs && !filtered.length ? <p className="m-tomt border-t-0">Inga klubbar matchar.</p> : null}
          {!clubs ? <div className={`h-[58px] ${loadError ? "" : "m-vanta"}`} aria-hidden /> : null}
          {filtered.length > limit ? (
            <div className="border-t border-[var(--m-line)] px-6 py-4">
              <button type="button" onClick={() => setLimit((n) => n + PAGE * 2)} className="m-knapp-tyst m-liten">
                Visa fler ({fmtN(filtered.length - limit)} till)
              </button>
            </div>
          ) : null}
        </section>
      </Step>

      <Step show={steg === "texter"} title="Texterna och fördelningen">
        {anyWordmark ? (
          <Kort rubrik="Wordmarkets texter" slut={sampleFacts ? <span className="m-dam hidden min-w-0 truncate sm:block">Exempel: {sampleFacts.name}</span> : null}>
            <div className="grid gap-2 px-6 pb-6">
              {sampleFacts ? <p className="m-dam -mt-1 truncate sm:hidden">Exempel: {sampleFacts.name}</p> : null}
              <VariantRows value={variants} onChange={setVariants} sample={sampleFacts} empty="Skrivs per klubb nedan" />
              {medTypsnitt.length || utanTypsnitt.length ? (
                <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 pt-2">
                  <span id="kollektion-typsnitt" className="text-[14px] font-semibold">
                    Klubbens typsnitt{" "}
                    <span className="m-dam font-normal">
                      {fmtN(medTypsnitt.length)} av {plural(picked.filter(appliesTo).length, "klubb", "klubbar")}
                    </span>
                  </span>
                  <button type="button" role="switch" aria-checked={typsnitt && medTypsnitt.length > 0} aria-labelledby="kollektion-typsnitt" disabled={!medTypsnitt.length} onClick={() => setTypsnitt((v) => !v)} className="m-brytare" data-klubbens-typsnitt />
                </div>
              ) : null}
              {typsnitt && utanTypsnitt.length ? <Saknade vad="typsnitt" klubbar={utanTypsnitt.map((id) => ({ id, namn: byId.get(id)?.name ?? id }))} onAndrad={() => void lasKlubbar().catch(() => null)} /> : null}
              {utanSmeknamn.length ? <Saknade vad="smeknamn" klubbar={utanSmeknamn.map((id) => ({ id, namn: byId.get(id)?.name ?? id }))} onAndrad={() => void lasKlubbar().catch(() => null)} /> : null}
            </div>
          </Kort>
        ) : chosen.length ? (
          <p className="m-kort m-dam px-6 py-5">En egen fil trycks som den är.</p>
        ) : null}

        {!chosen.length || !picked.length ? (
          <p className="m-kort m-dam px-6 py-5">{!chosen.length ? "Välj minst en design." : "Välj minst en klubb."}</p>
        ) : (
          <Kort
            rubrik="Fördelning"
            slut={
              Object.keys(fixed).length ? (
                <button type="button" onClick={() => setFixed({})} className="m-knapp-tyst m-liten">
                  Fördela om automatiskt
                </button>
              ) : null
            }
          >
            <div className="flex flex-wrap items-center gap-1.5 px-6 pb-4">
              {perDesign.map(({ c, n }) => (
                <span key={c.key} className="inline-flex h-9 items-center gap-2 rounded-full pl-1 pr-3.5 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--m-line-2)]">
                  <span className="relative h-7 w-9 overflow-hidden rounded-full bg-[var(--m-bild)]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern */}
                    {thumb(c) ? <img src={thumb(c)} alt="" className="absolute inset-0 h-full w-full object-contain p-0.5" /> : null}
                  </span>
                  <span className="max-w-[160px] truncate">{c.name}</span>
                  <span className="tabular-nums text-[var(--m-muted)]">{fmtN(n)}</span>
                </span>
              ))}
            </div>
            {chosen.length > 1 && crowd.length ? (
              <p className="px-6 pb-4 text-[13px] font-semibold text-[var(--m-orange)]">
                {crowd
                  .slice(0, 2)
                  .map((x) => `I ${x.municipality} har ${fmtN(x.most)} av ${fmtN(x.clubs)} klubbar samma design`)
                  .join(", ")}
                {crowd.length > 2 ? ` och i ${plural(crowd.length - 2, "kommun", "kommuner")} till` : ""}.
              </p>
            ) : null}
            <ul>
              {distRows.slice(0, distLimit).map((id, i, rows) => {
                const c = byId.get(id);
                const town = c?.municipality ?? "";
                const head = i === 0 || (byId.get(rows[i - 1])?.municipality ?? "") !== town;
                const design = chosenBy.get(assigned[id]);
                const labels = resolved(id);
                const own = Boolean(clubVariants[id]);
                const isOpen = open === id;
                return (
                  <li key={id}>
                    {head ? (
                      <p className="m-rad m-th border-t border-[var(--m-line)] bg-[var(--m-falt)]">
                        {town || "Utan kommun"} · {fmtN(picked.filter((x) => (byId.get(x)?.municipality ?? "") === town).length)}
                      </p>
                    ) : null}
                    <div className="m-rad min-h-[58px] grid-cols-[28px_minmax(0,1fr)] gap-y-2 py-2.5 sm:grid-cols-[28px_minmax(0,1fr)_auto]">
                      <Crest name={c?.name ?? id} logo={c?.logo} colors={[c?.colors[0] ?? "#111111", c?.colors[1] ?? "#FFFFFF"]} size={28} />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{c?.name ?? id}</span>
                        <span className="m-dam block truncate text-[12.5px]">{labels.map((l) => l.label || "Som i designen").join(" + ")}</span>
                      </span>
                      <span className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-3">
                        {chosen.length > 1 ? (
                          <label className="relative shrink-0">
                            <span className="sr-only">Design för {c?.name ?? id}</span>
                            <select
                              value={assigned[id]}
                              onChange={(e) => setFixed((f) => ({ ...f, [id]: e.target.value }))}
                              className={`h-8 max-w-[170px] appearance-none truncate rounded-full pl-3 pr-8 text-[12.5px] font-semibold outline-none focus:shadow-[inset_0_0_0_2px_var(--m-accent)] sm:max-w-[200px] ${fixed[id] ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`}
                            >
                              {chosen.map((x) => (
                                <option key={x.key} value={x.key}>
                                  {x.name}
                                </option>
                              ))}
                            </select>
                            <Chevron />
                          </label>
                        ) : null}
                        {design?.type === "ordmall" ? (
                          <button type="button" onClick={() => setOpen(isOpen ? null : id)} aria-expanded={isOpen} className={chip(isOpen || own)}>
                            Texter{own ? " ✓" : ""}
                          </button>
                        ) : null}
                      </span>
                    </div>
                    {isOpen ? (
                      <div className="grid gap-3 border-t border-[var(--m-line)] bg-[var(--m-falt)] px-6 py-4">
                        <p className="m-oga-utan">{own ? `Egna texter för ${c?.name ?? id}` : "Samma texter som kollektionen"}</p>
                        <VariantRows value={variantsOf(id)} onChange={(v) => setClubVariants((m) => ({ ...m, [id]: v }))} sample={factsOf(c)} empty="Utan text blir det ingen produkt" />
                        {own ? (
                          <button
                            type="button"
                            onClick={() =>
                              setClubVariants((m) => {
                                const { [id]: _drop, ...rest } = m;
                                void _drop;
                                return rest;
                              })
                            }
                            className="m-knapp-tyst m-liten justify-self-start"
                          >
                            Samma texter som kollektionen
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {distRows.length > distLimit ? (
              <div className="border-t border-[var(--m-line)] px-6 py-4">
                <button type="button" onClick={() => setDistLimit((n) => n + DIST_PAGE * 2)} className="m-knapp-tyst m-liten">
                  Visa fler ({fmtN(distRows.length - distLimit)} till)
                </button>
              </div>
            ) : null}
          </Kort>
        )}
      </Step>

      <Step show={steg === "forhandsvisning"} title="Förhandsvisning" sub={picked.length > PREVIEW_MAX ? `${PREVIEW_MAX} av ${fmtN(picked.length)} klubbar visas` : undefined}>
        {reviewNote}
        {ready && !reviewing && textRader.length ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--m-r-sm)] bg-[var(--m-orange-bg)] px-5 py-3.5 text-[13.5px] text-[var(--m-orange)]" role="status" data-textkontroll={textRader.length}>
            <p className="min-w-0 flex-1">
              <span className="font-bold">{plural(textRader.length, "klubb får en text som bör ses över", "klubbar får en text som bör ses över")}:</span>{" "}
              {textRader
                .slice(0, 4)
                .map((r) => `${r.name}${chosen.length > 1 ? ` (${r.design})` : ""}`)
                .join(", ")}
              {textRader.length > 4 ? ` och ${fmtN(textRader.length - 4)} till` : ""}.
            </p>
            <Ruta knapp={{ label: "Visa", className: "font-bold underline underline-offset-4" }} titel="Texter att se över">
              <dl className="m-uppgifter">
                {textRader.slice(0, 12).map((r) => (
                  <div key={`${r.id} ${r.design}`}>
                    <dt>{r.name}</dt>
                    <dd>{r.text}</dd>
                  </div>
                ))}
              </dl>
            </Ruta>
          </div>
        ) : null}
        {!chosen.length || !skus.length || !picked.length ? (
          <p className="m-kort m-dam px-6 py-5">{!chosen.length ? "Välj en design först." : !skus.length ? "Välj minst en produkt." : "Välj minst en klubb."}</p>
        ) : (
          <ul className="grid gap-[14px] sm:grid-cols-2">
            {previewClubs.map((id, n) => {
              const c = byId.get(id);
              // Klubbens plagg visas så snart just den klubben är hämtad.
              const mine = previewNow?.perKlubb[id] ?? null;
              const keys = resolved(id);
              return (
                <li key={id} className="m-kort m-upp min-w-0 p-3" style={{ "--i": Math.min(n, 8) } as React.CSSProperties}>
                  <div className="flex items-center gap-3 px-1.5 pb-3 pt-1.5">
                    <Crest name={c?.name ?? id} logo={c?.logo} colors={[c?.colors[0] ?? "#111111", c?.colors[1] ?? "#FFFFFF"]} size={30} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-bold tracking-[-0.01em]">{c?.name ?? id}</span>
                      {chosen.length > 1 ? <span className="m-dam block truncate text-[12.5px]">{chosenBy.get(assigned[id])?.name}</span> : null}
                    </span>
                    {c ? <Swatches colors={c.colors} /> : null}
                  </div>
                  <div className="grid gap-3">
                    {keys.map((k) => {
                      const items: (Partial<PreviewItem> & Pick<PreviewItem, "sku" | "title" | "mockupUrl">)[] = mine ? mine.filter((i) => (i.variant ?? "") === k.key) : skus.map((sku) => ({ sku, title: "", mockupUrl: "" }));
                      return (
                        <div key={k.key}>
                          {keys.length > 1 || k.label ? <p className="m-oga-utan mb-1.5 truncate px-1">{k.label || "Som i designen"}</p> : null}
                          {/* Plaggen fyller kortets bredd: två plagg blir två stora bilder, fler blir tre i bredd. */}
                          <div className={`grid gap-2 ${items.length <= 1 ? "max-w-[260px] grid-cols-1" : items.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
                            {items.map((i) => (
                              <figure key={i.sku} className="min-w-0">
                                <button
                                  type="button"
                                  disabled={!i.mockupUrl}
                                  onClick={() => setView({ clubId: id, kind: "plagg", priceSek: 0, variant: "", label: "", ...i, clubName: c?.name ?? id })}
                                  aria-label={i.title ? `Visa ${i.title} större${i.tre ? " och i 3D" : ""}` : undefined}
                                  className={`m-bild aspect-square w-full outline outline-1 -outline-offset-1 outline-[var(--m-line)] transition-[outline-color] hover:outline-[var(--m-line-2)] ${i.mockupUrl ? "" : "m-vanta"} ${reviewOk(i.review) ? "" : "opacity-50"}`}
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element -- mockup ritad av servern */}
                                  {i.mockupUrl ? <img src={small(i.mockupUrl)} alt={i.title} loading="lazy" className="absolute inset-0" /> : null}
                                </button>
                                {i.title ? (
                                  <figcaption className="mt-1.5 truncate px-0.5 text-[12px] font-semibold" title={i.note ?? (i.color ? (i.color.how === "auto" ? `${i.color.name}, vald efter kontrasten mot trycket` : `${i.color.name}, vald av Craft`) : undefined)}>
                                    {(products.find((p) => p.sku === i.sku)?.name ?? i.sku).replace(/^Stickad klubbhalsduk$/, "Halsduk")}
                                    {i.color ? <span className="font-normal text-[var(--m-muted)]"> · {i.color.name}</span> : i.note ? <span className="font-normal text-[var(--m-muted)]"> · klassisk</span> : null}
                                  </figcaption>
                                ) : null}
                                {i.review ? (
                                  <div className={`truncate px-0.5 text-[11.5px] ${reviewOk(i.review) && !forenklad(i.review) ? "text-[var(--m-muted)]" : i.review.besked === "ogranskad" || forenklad(i.review) ? "font-semibold text-[var(--m-orange)]" : "font-semibold text-[var(--m-danger)]"}`} title={reviewText(i.review, i.color?.name)}>
                                    {forenklad(i.review) ? "Förenklat motiv" : reviewLabel(i.review)}
                                    {i.review.besked === "flyttad" ? ` till ${i.review.yta.toLowerCase()}` : ""}
                                  </div>
                                ) : null}
                                {i.market ? <div className="truncate px-0.5 text-[11.5px] font-semibold text-[var(--m-orange)]">Märket syns dåligt</div> : null}
                                {i.garn?.langt.length ? <div className="truncate px-0.5 text-[11.5px] font-semibold text-[var(--m-orange)]">Garnet ligger långt från färgen</div> : null}
                              </figure>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {classic.length ? (
          <p className="text-[13.5px] font-semibold text-[var(--m-orange)]" title={classic[0].note} data-klassisk>
            Halsduken blir klassisk för {list(classic.slice(0, 4).map((i) => byId.get(i.clubId)?.name ?? i.clubId))}
            {classic.length > 4 ? ` och ${fmtN(classic.length - 4)} till` : ""}: {classic.length === 1 ? classic[0].note : "designen går inte att sticka läsbart där."}
          </p>
        ) : null}
        {annanKlubb.length ? (
          <p className="text-[13.5px] font-semibold text-[var(--m-orange)]" data-annan-klubb>
            Halsduken är gjord för {annanKlubb[0].gjordFor}, inte för {list(annanKlubb.slice(0, 4).map((i) => byId.get(i.clubId)?.name ?? i.clubId))}
            {annanKlubb.length > 4 ? ` och ${fmtN(annanKlubb.length - 4)} till` : ""}.
          </p>
        ) : null}
        {utanforPaketet ? (
          <p className="text-[13.5px] font-semibold text-[var(--m-orange)]" data-utanfor-paketet>
            Halsduken stickas i sina egna garner, inte i färgpaketet {utanforPaketet}.
          </p>
        ) : null}
        {markesfel.length ? (
          <p className="text-[13.5px] font-semibold text-[var(--m-orange)]" data-markesfel>
            Märket syns dåligt på halsduken i klubbens egna garner för {list(markesfel.slice(0, 4).map((i) => byId.get(i.clubId)?.name ?? i.clubId))}
            {markesfel.length > 4 ? ` och ${fmtN(markesfel.length - 4)} till` : ""}.
          </p>
        ) : null}
        {langtIfran.length ? (
          <p className="text-[13.5px] font-semibold text-[var(--m-orange)]" data-garn-langt>
            Garnet ligger långt från klubbens färg för {plural(langtIfran.length, "klubb", "klubbar")} av {fmtN(previewClubs.length)}: {list(langtIfran.slice(0, 4).map((i) => byId.get(i.clubId)?.name ?? i.clubId))}
            {langtIfran.length > 4 ? ` och ${fmtN(langtIfran.length - 4)} till` : ""}.
          </p>
        ) : null}
        <div className="m-kort flex items-center justify-between gap-4 px-5 py-3.5">
          <span id="kollektion-inlagg" className="text-[14px] font-semibold">
            Skapa inlägg och mejl till klubbarna
          </span>
          <button type="button" role="switch" aria-checked={content} aria-labelledby="kollektion-inlagg" onClick={() => setContent((v) => !v)} className="m-brytare" />
        </div>
      </Step>

      <div className="sticky bottom-[max(12px,env(safe-area-inset-bottom))] z-10 grid gap-2">
        <AnimatePresence>{banner}</AnimatePresence>
        <div className="m-kort overflow-hidden rounded-[28px] shadow-[inset_0_0_0_1px_var(--m-line),0_24px_50px_-30px_var(--m-djup)]">
          <div className="flex items-center justify-between gap-2 p-2 sm:gap-3">
            {at > 0 ? (
              <button type="button" disabled={busy || leaving} onClick={() => go(ORDER[at - 1])} className="m-knapp-tyst shrink-0 max-sm:px-4">
                Tillbaka
              </button>
            ) : null}
            <div className={`m-dam min-w-0 flex-1 truncate ${at > 0 ? "" : "pl-3 sm:pl-4"}`} aria-live="polite">
              {leaving ? (
                <span className="text-[var(--m-ink)]">Godkänd – öppnar sociala medier…</span>
              ) : busy && run ? (
                <span className="text-[var(--m-ink)]">
                  Skapar {fmtN(Math.min(doneClubs + run.batch, totalClubs))} av {fmtN(totalClubs)} {totalClubs === 1 ? "klubb" : "klubbar"}…
                </span>
              ) : error ? (
                <span className="font-semibold text-[var(--m-danger)]">{error}</span>
              ) : ready ? (
                at < 3 ? missing : far.hinder.shoppar && steg === "forhandsvisning" ? far.hinder.shoppar : `${plural(chosen.length, "design", "designer")} · ${plural(picked.length, "klubb", "klubbar")} = ${createCount}`
              ) : (
                missing
              )}
            </div>
            {steg !== "forhandsvisning" ? (
              <button type="button" disabled={!open5(ORDER[at + 1])} onClick={() => go(ORDER[at + 1])} className="m-knapp shrink-0 max-sm:px-5">
                <span className="sm:hidden">Nästa</span>
                <span className="hidden sm:inline">Nästa: {TITLE[ORDER[at + 1]]}</span>
              </button>
            ) : run && !busy && !leaving ? (
              <>
                <button type="button" onClick={() => setRun(null)} className="m-lank m-dam shrink-0 px-1 underline underline-offset-4">
                  Avbryt
                </button>
                <button type="button" onClick={() => publish(run)} className="m-knapp shrink-0">
                  Fortsätt ({fmtN(totalClubs - doneClubs)} kvar)
                </button>
              </>
            ) : (
              <button type="button" disabled={!!far.hinder.shoppar || !ready || busy || leaving || reviewing || !creatable} title={far.hinder.shoppar ?? undefined} onClick={() => publish()} className="m-knapp shrink-0 max-sm:px-5">
                {busy || leaving ? (
                  "Godkänner…"
                ) : (
                  <>
                    <span className="sm:hidden">Godkänn</span>
                    <span className="hidden sm:inline">Godkänn och skapa</span>
                  </>
                )}
              </button>
            )}
          </div>
          {/* Medan skapandet pågår visar bannern förloppet; den tunna stapeln står kvar när det har stannat och kan fortsätta. */}
          {run && !busy ? (
            <div className="h-1 bg-[var(--m-tint)]" role="progressbar" aria-label="Skapandet" aria-valuemin={0} aria-valuemax={totalClubs} aria-valuenow={doneClubs}>
              <div className="h-full origin-left bg-[var(--m-ink)] transition-transform duration-500" style={{ transform: `scaleX(${totalClubs ? doneClubs / totalClubs : 0})` }} />
            </div>
          ) : null}
        </div>
      </div>

      {view
        ? createPortal(
            <>
              <div className="m-skugga" aria-hidden onClick={() => setView(null)} />
              <div role="dialog" aria-modal="true" aria-label={view.title} className="m-ruta m-ruta-bred">
                <div className="m-rut-huvud items-start">
                  <div className="min-w-0">
                    <h2 className="m-rut-titel text-[20px] [overflow-wrap:anywhere] sm:text-[24px]">{view.title}</h2>
                    <p className="m-dam mt-1.5 truncate">{[view.clubName, view.color?.name, view.review?.yta].filter(Boolean).join(" · ")}</p>
                  </div>
                  <button type="button" onClick={() => setView(null)} aria-label="Stäng" className="m-rund m-kryss">
                    <Kryss />
                  </button>
                </div>
                {view.tre ? (
                  <Produkt3D tre={view.tre} bild={view.mockupUrl} alt={view.title} />
                ) : (
                  <div className="m-bild aspect-square w-full outline outline-1 -outline-offset-1 outline-[var(--m-line)]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- mockup ritad av servern */}
                    <img src={view.mockupUrl} alt={view.title} className="absolute inset-0" />
                  </div>
                )}
                {view.review ? (
                  <p className={`mt-4 text-[13.5px] leading-snug ${reviewOk(view.review) ? "text-[var(--m-muted)]" : "font-semibold text-[var(--m-danger)]"}`}>
                    <span className="font-bold text-[var(--m-ink)]">{view.review.stickat ? "Stickeriet:" : view.review.tryckdel ? "Trycket:" : view.review.egen ? "Kontrollen:" : "Bildgranskaren:"}</span> {reviewText(view.review, view.color?.name)}
                  </p>
                ) : null}
                {view.note ? <p className="mt-2 text-[13.5px] leading-snug text-[var(--m-muted)]">{view.note}</p> : null}
                {view.market ? <p className="mt-2 text-[13.5px] font-semibold leading-snug text-[var(--m-orange)]">Märket syns dåligt i klubbens egna garner.</p> : null}
                {view.garn ? (
                  <div className="mt-4 grid gap-2" data-garn>
                    <p className="m-oga-utan">{[view.garn.paket, view.garn.niva].filter(Boolean).join(" · ")}</p>
                    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13.5px]">
                      {view.garn.garner.map((g) => (
                        <li key={g.hex} className="flex items-center gap-1.5">
                          <span className="h-3.5 w-3.5 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: g.hex }} aria-hidden />
                          {[g.namn, g.kod].filter(Boolean).join(" ") || g.hex}
                        </li>
                      ))}
                    </ul>
                    {view.garn.langt.map((l) => (
                      <p key={l.farg} className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--m-orange)]">
                        <span className="h-3.5 w-3.5 shrink-0 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: l.farg }} aria-hidden />
                        Klubbens färg {l.farg} ligger långt från närmaste garn, {l.garn}.
                      </p>
                    ))}
                  </div>
                ) : null}
                {view.mockupUrl && view.review?.egen && (forenklad(view.review) || view.review.besked === "stoppad") ? (
                  <figure className="mt-4 grid gap-1.5" data-motivet>
                    <div className="m-bild aspect-square w-full outline outline-1 -outline-offset-1 outline-[var(--m-line)]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- motivet ritat av servern */}
                      <img src={`${view.mockupUrl}&motiv=1`} alt="Motivet i produktionsfilen" className="absolute inset-0" />
                    </div>
                    <figcaption className="m-dam">Motivet i produktionsfilen</figcaption>
                  </figure>
                ) : null}
                {view.kind === "plagg" && far.redigera && chosenBy.has(assigned[view.clubId]) && !view.review?.egen?.marke ? (
                  <button
                    type="button"
                    className="m-knapp-tyst m-bred mt-5"
                    onClick={() => {
                      setTryck(view);
                      setView(null);
                    }}
                    data-andra-tryck
                  >
                    Ändra trycket
                  </button>
                ) : null}
              </div>
            </>,
            document.body,
          )
        : null}
      {tryck
        ? (() => {
            const c = chosenBy.get(assigned[tryck.clubId]);
            if (!c) return null;
            return (
              <TryckDelar
                key={`${c.key} ${tryck.clubId} ${tryck.sku} ${tryck.variant}`}
                design={{ designId: c.designId, template: c.template, name: c.name }}
                plagget={{ klubb: tryck.clubId, sku: tryck.sku, variant: tryck.variant, colors: chosenColors, zones: chosenZones, variants: variantPayload([tryck.clubId]), ...(typsnitt && medTypsnitt.length ? { klubbensTypsnitt: true } : {}) }}
                klubbar={previewClubs.filter((id) => assigned[id] === c.key)}
                onStang={() => setTryck(null)}
                onDesign={(d) => {
                  setDesigns((l) => [d, ...l]);
                  setChosen((l) => l.map((x) => (x.key === c.key ? { ...x, designId: d.id } : x)));
                }}
                onSparad={() => setAgain((n) => n + 1)}
              />
            );
          })()
        : null}
    </div>
  );
}

function ScarfIcon() {
  return (
    <svg viewBox="0 0 64 64" className="h-1/2 w-1/2 text-[var(--m-muted)]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden>
      <path d="M14 10h12v34H14zM38 20h12v34H38zM26 10l12 10M26 44l12-10" />
      <path d="M14 18h12M14 36h12M38 28h12M38 46h12" />
    </svg>
  );
}
