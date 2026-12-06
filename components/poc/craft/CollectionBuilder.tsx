"use client";

import { AnimatePresence } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AgentLoader } from "@/components/newwave/shop/AgentLoader";
import { Produkt3D } from "@/components/nwg/Produkt3D";
import type { Tre } from "@/lib/nwg/tre";
import { Crest, fmtN } from "@/components/newwave/craft/parts";
import { summera, worthSeeing } from "@/components/newwave/craft/kontroll";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import type { ClubCheck } from "@/lib/newwave/wordmark/render";
import { wordmarkUrl } from "@/lib/newwave/wordmark/spec";
import { colorRef, productStock, type SkuStock, type StockLabel } from "@/lib/poc/hub/stock-rules";
import type { CatalogProduct } from "@/lib/poc/types";
import { Info } from "./Info";
import { KOLLEKTION_STEG, Stegrad, type StegId } from "./Stegrad";
import { VariantRows } from "./VariantRows";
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
export type ProductOption = CatalogProduct & { photo?: string; method?: string; colorOptions?: { name: string; hex: string; photo?: string }[]; clubColor?: boolean; stock?: SkuStock; nwg?: boolean; zones?: PrintZoneOption[] };
/**
 * En yta trycket kan ligga i på ett av New Waves blankplagg. `kalla` säger var regeln kommer ifrån: New Waves API,
 * lånad från systerplagget (120-serien saknar ytor i API:et), speglad, eller vårt eget förslag.
 */
/** `utokad`: ytan är högre än New Waves rekommenderade – bredden och läget är deras, höjden vårt tak för bröstmärket. */
export type PrintZoneOption = {
  id: "mitt" | "vanster" | "rygg" | "arm";
  yta: string;
  breddCm?: number;
  hojdCm?: number;
  kalla: "api" | "lånad" | "härledd" | "förslag";
  utokad?: boolean;
  /** Plaggets foto i ytans vy (fram, bak eller sidan) och ytans ruta i den kvadratiska bilden, i andelar av den. */
  foto?: { url: string; vy: "fram" | "bak" | "vanster" | "hoger"; x: number; y: number; w: number; h: number };
};
/** Bildgranskarens besked om tryckets yta på plagget i färgen (lib/nwg/val.ts). */
type Review = { besked: "godkänd" | "flyttad" | "stoppad" | "ogranskad" | "mått"; yta: string; skal?: string; snoren?: boolean };
const reviewOk = (r?: Review) => !r || r.besked === "godkänd" || r.besked === "flyttad" || r.besked === "mått";

/** Lagret för produkten i alla färger, eller i en färg: "Slut i M och L", "Få kvar i S", "Tillfälligt slut". */
export function stockLabelOf(p: Pick<ProductOption, "stock" | "sizes" | "colors">, color?: { name?: string; hex?: string } | null): StockLabel | null {
  if (!p.stock?.tracked) return null;
  return productStock(p.stock, p.sizes, color ? colorRef(color, p.colors) : undefined).label;
}

/** Lagrets text i Crafts vyer, röd när något är slut och gul när det är lite kvar. */
export function StockNote({ label, className = "" }: { label: StockLabel | null; className?: string }) {
  if (!label) return null;
  return <span className={`${label.tone === "slut" ? "text-[#9B1C1C]" : "text-[#8A4B00]"} ${className}`}>{label.text}</span>;
}
/** `published` och `clubs`: hur många produkter och klubbshoppar designen finns i nu. */
export type SavedDesign = { id: string; name: string; type: "ordmall" | "fil"; template?: string; art?: string; createdAt: string; published?: number; clubs?: number };
/** Säsongen klubbkollektionen öppnades från (lib/poc/seasons.ts): id, namn, datum och budskap. */
export type PresetSeason = { id: string; label?: string; date?: string; hook?: string };
/** Förval ur adressen (se docs/poc-flode.md, kontraktet mellan D och E). */
/** `clubIds`: klubbarna som redan är valda, t.ex. efter att ett eget märke gjorts till en design för dem. */
export type Preset = { templates?: string[]; designIds?: string[]; name?: string; skus?: string[]; clubIds?: string[]; sport?: string; county?: string; municipality?: string; season?: PresetSeason };

/** En rad ur klubbregistret: id, namn, län, kommun, sport, färger med komma emellan, märkets version, grundandeåret och "1" när märket är godkänt som vektor. */
type Row = [string, string, string, string, string, string, string, string?, string?];
/** `vector`: klubbens märke är vektoriserat och godkänt. Bara sådana klubbar går att välja än så länge. */
type Club = { id: string; name: string; county: string; municipality: string; sport: string; colors: string[]; logo: string; founded?: number; vector: boolean; text: string };
type PreviewItem = { clubId: string; sku: string; kind: string; title: string; priceSek: number; mockupUrl: string; variant: string; label: string; color?: { name: string; hex: string; how: "auto" | "vald" }; note?: string; review?: Review; tre?: Tre | null };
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
};
type Removal = { designId: string; name: string; ids: string[]; clubs: number; undone?: boolean };

const PREVIEW_MAX = 24;
/** Så många klubbar hämtas samtidigt till förhandsvisningen. */
const PREVIEW_SAMTIDIGT = 4;
/** Klubbar per anrop när Craft publicerar: tusentals klubbar går i omgångar, med förlopp. Också högst så många per innehållsanrop. */
const BATCH = 250;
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

const toClub = ([id, name, county, municipality, sport, colors, v, founded, vector]: Row): Club => ({
  id,
  name,
  county,
  municipality,
  sport,
  colors: colors.split(","),
  logo: `/api/v1/newwave/registry/${id}/logo.png?v=${v}`,
  founded: Number(founded) || undefined,
  vector: vector === "1",
  text: fold(`${name} ${municipality} ${county} ${sport}`),
});
const factsOf = (c: Club | undefined): ClubFacts | undefined => (c ? { name: c.name, municipality: c.municipality, sport: c.sport, founded: c.founded } : undefined);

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
/** Var ytans mått kommer ifrån, som Craft ska kunna läsa det. */
const ZONE_SOURCE: Record<PrintZoneOption["kalla"], string> = {
  api: "New Waves rekommenderade yta, ur deras API.",
  lånad: "New Waves yta, lånad från systerplagget – API:et har inga mått för det här plagget än.",
  härledd: "Speglad från New Waves yta.",
  förslag: "Vårt förslag. New Wave sätter ingen största storlek: trycket får vara större än deras rekommenderade yta, så länge det inte ligger där det inte går att trycka.",
};
const REVIEW_LABEL: Record<Review["besked"], string> = { godkänd: "✓ Granskad", flyttad: "✓ Flyttad", mått: "✓ Mått", stoppad: "Stoppad", ogranskad: "Inte granskad" };
/** Bildgranskarens besked som en mening. */
function reviewText(r: Review, color?: string): string {
  const i = color ? ` i ${color}` : "";
  if (r.besked === "godkänd" && r.snoren) return `${r.yta} är godkänd${i} – trycket ligger fritt från fickor och sömmar. Snörena hänger ovanpå trycket, som på det färdiga plagget.`;
  // Bröstmärkets högre yta gick inte fri i färgen: trycket hålls inom New Waves egen yta på samma sida.
  if (r.besked === "godkänd" && r.skal) return `${r.yta} är godkänd${i}, inom New Waves egen yta. Den högre ytan gick inte fri: ${r.skal}`;
  if (r.besked === "godkänd") return `${r.yta} är godkänd${i} – trycket ligger fritt från snören, dragkedja, fickor och sömmar.`;
  if (r.besked === "flyttad") return `Trycket ligger i ${r.yta.toLowerCase()}${i}. ${r.skal ?? "Den första ytan var stoppad i den här färgen."}`;
  if (r.besked === "mått") return `${r.yta} är kontrollerad mot plaggets mått. Bildgranskaren är avstängd här.`;
  if (r.besked === "ogranskad") return `${r.yta} kunde inte granskas just nu. Produkten skapas inte förrän granskningen är gjord.`;
  return `Stoppad${i}: ${r.skal ?? `trycket får inte plats i ${r.yta.toLowerCase()}`} Produkten skapas inte – välj en annan färg eller yta i steg 2.`;
}

const chip = (on: boolean) => `nw-chip h-8 px-3 ${on ? "border-[var(--nw-ink)] bg-[var(--nw-ink)] text-white" : "hover:border-[var(--nw-ink)]"}`;
const small = (url: string) => url.replace("&s=800", "&s=480");
const plural = (n: number, one: string, many: string) => `${fmtN(n)} ${n === 1 ? one : many}`;
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} och ${names.at(-1)}` : (names[0] ?? ""));
const isStandard = (v: VariantChoice[]) => v.length === 1 && sameChoice(v[0], STANDARD_VARIANT);

/**
 * Ett steg i guiden. `sub` är kort och säger bara vad som är valt; `info` är förklaringen, som ligger bakom ett
 * frågetecken vid rubriken så att sidan hålls ren.
 */
function Step({ show, n, title, sub, info, children, aside }: { show: boolean; n: number; title: string; sub?: string; info?: React.ReactNode; children: React.ReactNode; aside?: React.ReactNode }) {
  if (!show) return null;
  return (
    <section className="nw-fade">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <h2 className="text-[15px] font-semibold text-[var(--nw-ink)]">
            {n}. {title}
          </h2>
          {info ? <Info label={`Om steget ${title.toLowerCase()}`}>{info}</Info> : null}
          {sub ? <p className="text-[13px] text-[var(--nw-muted)]">{sub}</p> : null}
        </div>
        {aside}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Tick({ on }: { on: boolean }) {
  return (
    <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${on ? "border-[var(--nw-ink)] bg-[var(--nw-ink)] text-white" : "border-[#c9c9c4] bg-white"}`} aria-hidden>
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

function Select({ label, value, onChange, options, all }: { label: string; value: string; onChange: (v: string) => void; options: { name: string; n: number }[]; all: string }) {
  return (
    <label className="relative min-w-0 flex-1">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full appearance-none truncate rounded-full bg-[var(--nw-soft)] pl-4 pr-9 text-[14px] font-medium text-[var(--nw-ink)] outline-none focus:ring-2 focus:ring-[var(--club)]"
      >
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.name} value={o.name}>
            {o.name} ({fmtN(o.n)})
          </option>
        ))}
      </select>
      <Chevron />
    </label>
  );
}

export function Chevron() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--nw-muted)]" aria-hidden>
      <path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const facet = (clubs: Club[], key: "sport" | "county" | "municipality") => {
  const m = new Map<string, number>();
  for (const c of clubs) if (c[key]) m.set(c[key], (m.get(c[key]) ?? 0) + 1);
  return [...m].map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name, "sv"));
};

/** Säsongen överst när klubbkollektionen öppnas från en säsong (`?sasong=`). */
function SeasonBanner({ season }: { season: PresetSeason }) {
  const when = season.date && !Number.isNaN(Date.parse(season.date)) ? new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "long", year: "numeric" }).format(new Date(season.date)) : season.date;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-[var(--nw-soft)] px-4 py-3">
      <span className="text-[12px] font-medium uppercase tracking-[0.1em] text-[var(--nw-muted)]">Säsong</span>
      <span className="text-[14.5px] font-semibold text-[var(--nw-ink)]">{season.label ?? season.id}</span>
      {when ? <span className="text-[13px] text-[var(--nw-muted)]">{when}</span> : null}
      {season.hook ? <span className="w-full text-[13px] text-[var(--nw-muted)] sm:w-auto">”{season.hook}”</span> : null}
      <Link href="/newwave/craft/sasonger" className="ml-auto text-[13px] font-medium text-[var(--nw-ink)] underline underline-offset-4">
        Säsongerna
      </Link>
    </div>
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
  const [colors, setColors] = useState<Record<string, string>>({});
  /** Tryckets plats per artikelnummer på New Waves plagg; saknas = mitt på bröstet. */
  const [zones, setZones] = useState<Record<string, PrintZoneOption["id"]>>({});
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
  const [onlyPicked, setOnlyPicked] = useState(false);
  const [picked, setPicked] = useState<string[]>(preset.clubIds ?? []);
  const [limit, setLimit] = useState(PAGE);
  // 4. Texterna och fördelningen
  const [variants, setVariants] = useState<VariantChoice[]>([STANDARD_VARIANT]);
  const [clubVariants, setClubVariants] = useState<Record<string, VariantChoice[]>>({});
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
  const [steg, setSteg] = useState<StegId>(() => (chosen.length && !demo ? "produkter" : "design"));
  const [seen, setSeen] = useState<StegId[]>([]);
  /** Produkten som visas stor, med foto och 3D. */
  const [view, setView] = useState<(PreviewItem & { clubName: string }) | null>(null);
  /** Höjs för att fråga bildgranskaren igen när ett besked saknades. */
  const [again, setAgain] = useState(0);
  const router = useRouter();

  useEffect(() => {
    let live = true;
    fetch("/api/v1/craft/clubs?v=2")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((json: { clubs: Row[] }) => {
        if (!live) return;
        const list = json.clubs.map(toClub);
        setClubs(list);
        // Förvalda klubbar som inte finns i registret, eller vars märke inte är vektoriserat än, faller bort.
        const known = new Set(list.filter((c) => c.vector).map((c) => c.id));
        setPicked((p) => (p.every((id) => known.has(id)) ? p : p.filter((id) => known.has(id))));
      })
      .catch(() => live && setLoadError(true));
    return () => {
      live = false;
    };
  }, []);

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
  const matching = base.filter((c) => bySport(c) && byCounty(c) && byTown(c));
  const filtered = [...matching.filter((c) => c.vector), ...matching.filter((c) => !c.vector)];
  const selectable = filtered.filter((c) => c.vector);
  const sports = facet(base.filter((c) => byCounty(c) && byTown(c)), "sport");
  const counties = facet(base.filter((c) => bySport(c) && byTown(c)), "county");
  const towns = facet(base.filter((c) => bySport(c) && byCounty(c)), "municipality");
  const allFiltered = selectable.length > 0 && selectable.every((c) => pickedSet.has(c.id));
  const filtering = Boolean(q.trim() || sport || county || municipality || onlyPicked);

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
        return ids.length ? [{ designId: c.designId, template: c.designId ? undefined : c.template, clubIds: ids, skus, colors: chosenColors, zones: chosenZones, variants: variantPayload(ids) }] : [];
      })
    : [];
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
        content,
        published: 0,
        stopped: 0,
        okClubs: [],
        okSkus: [],
        drafts: 0,
        draftsKnown: true,
        contentFailed: false,
        batch: Math.min(BATCH, Math.max(1, Math.ceil(picked.length / OMGANGAR))),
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
      if (!job.published) throw new Error(job.stopped ? "Inget skapades: bildgranskaren stoppade tryckets yta på alla produkter. Välj en annan färg eller yta i steg 2." : "Inget skapades.");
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
  const stopped = reviewed.filter((i) => i.review?.besked === "stoppad");
  const unreviewed = reviewed.filter((i) => i.review?.besked === "ogranskad");
  const moved = reviewed.filter((i) => i.review?.besked === "flyttad");
  // Antalet i nedersta raden: det som faktiskt skapas. Förhandsvisningen visar bara de första klubbarna, så med fler
  // klubbar än så är antalet ett tak – resten granskas när kollektionen skapas.
  const blocked = stopped.length + unreviewed.length;
  const createCount =
    steg === "forhandsvisning" && blocked
      ? picked.length <= previewClubs.length
        ? plural(Math.max(0, productCount - blocked), "produkt", "produkter")
        : `högst ${plural(productCount, "produkt", "produkter")}`
      : plural(productCount, "produkt", "produkter");
  const creatable = !previewItems || !previewItems.length || previewItems.some((i) => reviewOk(i.review));
  const reviewInfo = (
    <Info label="Om bildgranskningen">
      Bildgranskaren tittar på varje plagg i sin färg, mot New Waves foto, så att trycket inte hamnar över dragkedja, fickor eller sömmar. På en hoodie ligger brösttrycket under snörena, som på det färdiga plagget; ett bröstmärke får inte nudda dem. Är ytan stoppad i en färg läggs trycket i nästa yta som går fri. Alla produkter granskas på samma sätt innan de skapas – också de som inte visas här – och det som inte är godkänt skapas inte.
    </Info>
  );
  // Medan bildgranskaren arbetar visar laddningsbannern vid knapparna förloppet; beskedet står här när den är klar.
  const reviewNote = !ready || reviewing ? null : stopped.length || unreviewed.length ? (
    <div className="mb-3 rounded-2xl bg-[#FDECEC] px-4 py-3 text-[13.5px] text-[#7A1414]" role="alert">
      {stopped.length ? (
        <p>
          <span className="font-semibold">{plural(stopped.length, "produkt skapas inte", "produkter skapas inte")}.</span> {stopped[0].review?.skal ?? "Trycket ligger över ett hinder."} Välj en annan färg eller yta i steg 2.
        </p>
      ) : null}
      {unreviewed.length ? (
        <p className={stopped.length ? "mt-1.5" : ""}>
          {plural(unreviewed.length, "produkt kunde inte granskas", "produkter kunde inte granskas")} just nu.{" "}
          <button type="button" onClick={() => setAgain((n) => n + 1)} className="font-medium underline underline-offset-4">
            Granska igen
          </button>
        </p>
      ) : null}
    </div>
  ) : reviewed.length ? (
    <p className="mb-3 flex items-center gap-2 text-[13.5px] text-[var(--nw-ink)]" role="status">
      <Tick on />
      <span>
        Bildgranskaren har godkänt {reviewed.length === 1 ? "trycket" : `alla ${fmtN(reviewed.length)} tryck`}
        {moved.length ? ` · ${fmtN(moved.length)} i en annan yta` : ""}
      </span>
      {reviewInfo}
    </p>
  ) : null;
  const files = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  const thumb = (c: Pick<Chosen, "art" | "template">) => c.art ?? (c.template ? wordmarkUrl({ template: c.template, icon: true, ornament: true }, sample, "light", 480) : undefined);
  const perDesign = chosen.map((c) => ({ c, n: picked.filter((id) => assigned[id] === c.key).length }));
  // Fördelningen kommun för kommun, så att grannarna står bredvid varandra.
  const distRows = [...picked].sort((a, b) => (byId.get(a)?.municipality ?? "").localeCompare(byId.get(b)?.municipality ?? "", "sv") || (byId.get(a)?.name ?? a).localeCompare(byId.get(b)?.name ?? b, "sv"));
  const savedInShops = designs.filter((d) => (d.published ?? 0) > 0);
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
              ? `Bildgranskaren har godkänt ${reviewed.length === 1 ? "trycket" : `alla ${fmtN(reviewed.length)} tryck`}.`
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
    <div className="mt-5 flex flex-col gap-6">
      {preset.season ? <SeasonBanner season={preset.season} /> : null}
      <Stegrad steg={stegrad} aktivt={steg} onValj={(id) => go(id as StegId)} />
      <Step
        show={steg === "design"}
        n={1}
        title="Designerna"
        info={
          <>
            Välj en eller flera. Ett wordmark sätter in klubbens namn, färger och märke; en egen fil trycks som den är i klubbens färger. Väljer ni flera fördelas de över klubbarna, så att klubbar i samma kommun får olika. Mallarna visas här med {byId.get(sample)?.name ?? "en klubb"} som exempel.
          </>
        }
        aside={
          <div className="flex rounded-full bg-[var(--nw-soft)] p-0.5" role="group" aria-label="Designens källa">
            {(
              [
                ["ordmall", "Wordmark"],
                ["fil", "Egen fil"],
                ["sparad", `Sparade${designs.length ? ` (${designs.length})` : ""}`],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setMode(id)} aria-pressed={mode === id} className={`h-8 rounded-full px-3.5 text-[13px] font-medium ${mode === id ? "bg-white text-[var(--nw-ink)] shadow-sm" : "text-[var(--nw-muted)]"}`}>
                {label}
              </button>
            ))}
          </div>
        }
      >
        {mode === "ordmall" ? (
          <>
            <p className="mb-3 flex items-center gap-2 text-[13.5px]">
              <Link href="/newwave/craft/designa/ordmarken?flik=import" className="font-medium text-[var(--nw-ink)] underline underline-offset-4">
                Ladda upp ett wordmark
              </Link>
              <Info label="Om att ladda upp ett wordmark">Har ni en färdig design, gjord för en klubb? Ladda upp den, så läser agenten av den och gör samma design för varje klubb ni väljer. Era egna wordmarks ligger först bland mallarna här.</Info>
            </p>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
              {(allTemplates ? templates : templates.slice(0, TEMPLATES_SHOWN)).map((t) => {
                const on = chosenBy.has(`t:${t.id}`);
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => toggleChosen({ key: `t:${t.id}`, name: t.name, type: "ordmall", template: t.id })}
                      aria-pressed={on}
                      className={`relative w-full rounded-2xl border p-1.5 text-left transition-all ${on ? "border-[var(--nw-ink)] ring-1 ring-[var(--nw-ink)]" : "border-[var(--nw-line)] hover:border-[#bdbdb8]"}`}
                    >
                      <span className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-xl bg-[var(--nw-soft)]">
                        {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern för klubben */}
                        <img src={wordmarkUrl({ template: t.id, icon: true, ornament: true }, sample, "light", 480)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-[10%]" />
                      </span>
                      <span className="mt-1.5 block truncate px-1 text-[12.5px] font-medium text-[var(--nw-ink)]">{t.name}</span>
                      <span className="block truncate px-1 pb-0.5 text-[11.5px] text-[var(--nw-muted)]">{t.own ? "Egen" : t.style}</span>
                      {on ? (
                        <span className="absolute right-2.5 top-2.5">
                          <Tick on />
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
              {templates.length > TEMPLATES_SHOWN ? (
                <button type="button" onClick={() => setAllTemplates((v) => !v)} className="nw-hit text-[13px] font-medium text-[var(--nw-ink)] underline underline-offset-4">
                  {allTemplates ? "Visa färre" : `Visa alla ${templates.length} wordmarks`}
                </button>
              ) : null}
            </div>
          </>
        ) : mode === "fil" ? (
          <div
            className={`relative rounded-[22px] border border-dashed p-4 transition-colors sm:p-5 ${drag ? "border-[var(--nw-ink)] bg-[var(--nw-soft)]" : "border-[#cfcfca]"}`}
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
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="grid aspect-[4/3] w-full shrink-0 place-items-center overflow-hidden rounded-xl bg-[var(--nw-soft)] sm:w-[200px]">
                <span className="px-4 text-center text-[12.5px] text-[var(--nw-muted)]">{file ? file.name : "Släpp en fil här"}</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[13.5px] leading-snug text-[var(--nw-muted)]">
                  PNG, JPG, WEBP eller SVG
                  <Info label="Om egen fil">Högst 10 MB. En vit bakgrund blir genomskinlig. Motivet trycks i klubbens färger – mörka partier i den första färgen som syns på plagget, ljusa i den andra – med klubbens märke ovanför.</Info>
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="nw-btn nw-btn-ghost cursor-pointer">
                    {file ? "Välj en annan fil" : "Välj fil"}
                    <input type="file" accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => chooseFile(e.target.files?.[0])} />
                  </label>
                  {file ? (
                    <>
                      <input value={fileName} onChange={(e) => setFileName(e.target.value)} maxLength={60} placeholder="Designens namn" className="nw-input h-10 w-auto min-w-0 flex-1 sm:max-w-[260px]" />
                      <button type="button" disabled={uploading} onClick={upload} className="nw-btn disabled:opacity-50">
                        {uploading ? "Laddar upp…" : "Ladda upp"}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : designs.length ? (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
            {designs.map((d) => {
              const on = chosenBy.has(`d:${d.id}`);
              const img = thumb(d);
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => toggleChosen({ key: `d:${d.id}`, name: d.name, type: d.type, template: d.template, designId: d.id, art: d.art })}
                    aria-pressed={on}
                    className={`relative w-full rounded-2xl border p-1.5 text-left transition-all ${on ? "border-[var(--nw-ink)] ring-1 ring-[var(--nw-ink)]" : "border-[var(--nw-line)] hover:border-[#bdbdb8]"}`}
                  >
                    <span className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-xl bg-[var(--nw-soft)]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern */}
                      {img ? <img src={img} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-[10%]" /> : null}
                    </span>
                    <span className="mt-1.5 block truncate px-1 text-[12.5px] font-medium text-[var(--nw-ink)]">{d.name}</span>
                    <span className="block truncate px-1 pb-0.5 text-[11.5px] text-[var(--nw-muted)]">
                      {d.type === "fil" ? "Egen fil" : "Wordmark"} · {d.published ? `i ${plural(d.clubs ?? 0, "shop", "shoppar")}` : new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short" }).format(new Date(d.createdAt))}
                    </span>
                    {on ? (
                      <span className="absolute right-2.5 top-2.5">
                        <Tick on />
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-2xl bg-[var(--nw-soft)] p-4 text-[13.5px] text-[var(--nw-muted)]">Inga sparade designer än. Välj ett wordmark eller ladda upp en fil.</p>
        )}

        {chosen.length ? (
          <ul className="mt-4 flex flex-col gap-1.5" aria-label="Valda designer">
            {chosen.map((c) => {
              const saved = c.designId ? designs.find((d) => d.id === c.designId) : undefined;
              const img = thumb(c);
              return (
                <li key={c.key} className="flex items-center gap-2.5 rounded-2xl bg-[var(--nw-soft)] p-1.5 pr-2">
                  <span className="relative h-10 w-14 shrink-0 overflow-hidden rounded-lg bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern */}
                    {img ? <img src={img} alt="" className="absolute inset-0 h-full w-full object-contain p-1" /> : null}
                  </span>
                  {c.designId ? (
                    <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-[var(--nw-ink)]">{c.name}</span>
                  ) : (
                    <label className="min-w-0 flex-1">
                      <span className="sr-only">Designens namn</span>
                      <input
                        value={c.name}
                        onChange={(e) => setChosen((l) => l.map((x) => (x.key === c.key ? { ...x, name: e.target.value } : x)))}
                        maxLength={60}
                        placeholder="Designens namn"
                        className="h-8 w-full rounded-lg bg-transparent px-1 text-[13.5px] font-medium text-[var(--nw-ink)] outline-none focus:bg-white focus:ring-1 focus:ring-[var(--nw-line)]"
                      />
                    </label>
                  )}
                  <span className="hidden shrink-0 text-[12px] text-[var(--nw-muted)] sm:inline">{c.type === "fil" ? "Egen fil" : "Wordmark"}</span>
                  {saved?.published ? (
                    <button type="button" disabled={removing === saved.id} onClick={() => removeEverywhere(saved)} className="nw-hit shrink-0 text-[12.5px] font-medium text-[#9B1C1C] underline underline-offset-4 disabled:opacity-50">
                      {removing === saved.id ? "Tar bort…" : `Ta bort designen ur alla klubbar (${fmtN(saved.clubs ?? 0)})`}
                    </button>
                  ) : null}
                  <button type="button" onClick={() => toggleChosen(c)} aria-label={`Ta bort ${c.name} ur valet`} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--nw-muted)] hover:bg-white hover:text-[var(--nw-ink)]">
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
        {removal ? (
          <p className="mt-2 text-[13px] text-[var(--nw-ink)]" role="status">
            {removal.undone ? `”${removal.name}” är tillbaka i shopparna.` : `”${removal.name}” är borttagen ur ${plural(removal.clubs, "klubbshop", "klubbshoppar")} (${plural(removal.ids.length, "produkt", "produkter")}). Ordrarna som redan gjorts påverkas inte.`}{" "}
            {!removal.undone ? (
              <button
                type="button"
                onClick={() => {
                  const d = designs.find((x) => x.id === removal.designId);
                  if (d) void removeEverywhere(d, removal);
                }}
                className="font-medium underline underline-offset-4"
              >
                Ångra
              </button>
            ) : null}
          </p>
        ) : null}
        {mode === "sparad" && savedInShops.length && !chosen.some((c) => c.designId && savedInShops.some((d) => d.id === c.designId)) ? (
          <p className="mt-2 text-[12.5px] text-[var(--nw-muted)]">Välj en sparad design för att ta bort den ur alla klubbars shoppar.</p>
        ) : null}
      </Step>

      <Step
        show={steg === "produkter"}
        n={2}
        title="Produkterna"
        sub={skus.length ? `${skus.length} ${skus.length === 1 ? "vald" : "valda"}` : undefined}
        info={
          <>
            Välj vad klubbarna ska sälja – {catalogNote}. Vid varje valt plagg väljer ni färg och var trycket ska sitta. Trycket håller sig inom plaggets ytor, och innan något skapas tittar bildgranskaren på varje plagg i den valda färgen, så att trycket inte hamnar över snören, dragkedja, fickor eller sömmar.
          </>
        }
      >
        <ul className="grid grid-cols-2 items-start gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {products.map((p) => {
            const on = skus.includes(p.sku);
            const stock = stockLabelOf(p);
            const value = colors[p.sku] ?? "auto";
            const pick = (v: string) => setColors((c) => ({ ...c, [p.sku]: v }));
            const shown = (p.colorOptions ?? []).find((c) => c.hex === value);
            const zone = p.zones?.find((x) => x.id === (zones[p.sku] ?? "mitt")) ?? p.zones?.[0];
            // Lagret i hubben för varje färg, när någon storlek är slut eller har få kvar.
            const low = on
              ? (p.colorOptions ?? []).flatMap((c) => {
                  const label = stockLabelOf(p, c);
                  return label ? [{ name: c.name, label }] : [];
                })
              : [];
            // Med ett valt plagg visas fotot i tryckytans vy (ryggen för ryggtryck, sidan för ärmen) i den valda färgen,
            // med ytan inritad. Saknar färgen det fotot visas plaggets första färg.
            const zonFoto = on ? zone?.foto : undefined;
            const zonUrl = zonFoto ? ((shown?.photo && !utanVy.includes(`${p.sku} ${shown.hex} ${zonFoto.vy}`) ? shown.photo.replace(/-fram\.jpg/, `-${zonFoto.vy}.jpg`) : null) ?? zonFoto.url) : null;
            const photo = zonUrl ?? ((on && shown?.photo) || p.photo);
            return (
              <li key={p.sku} className={`flex min-w-0 flex-col rounded-2xl border p-1.5 transition-all ${on ? "border-[var(--nw-ink)] ring-1 ring-[var(--nw-ink)]" : "border-[var(--nw-line)] hover:border-[#bdbdb8]"}`}>
                <button type="button" onClick={() => setSkus((s) => (on ? s.filter((x) => x !== p.sku) : [...s, p.sku]))} aria-pressed={on} className="relative w-full text-left">
                  <span className="relative grid aspect-square place-items-center overflow-hidden rounded-xl bg-[var(--nw-soft)]">
                    {photo ? (
                      /* eslint-disable-next-line @next/next/no-img-element -- produktfoto */
                      <img
                        src={photo}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-contain"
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
                  <span className="mt-1.5 block truncate px-1 text-[13px] font-medium text-[var(--nw-ink)]">{p.name}</span>
                  <span className="block truncate px-1 pb-0.5 text-[11.5px] text-[var(--nw-muted)]">
                    {p.priceSek > 0 ? `${p.priceSek} kr` : "Pris från New Wave"} · {p.kind === "halsduk" ? "Stickeriet" : p.method}
                  </span>
                  {stock ? <StockNote label={stock} className="block truncate px-1 pb-0.5 text-[11.5px] font-medium" /> : null}
                  {on ? (
                    <span className="absolute right-2.5 top-2.5">
                      <Tick on />
                    </span>
                  ) : null}
                </button>
                {on && p.kind === "plagg" && (p.colorOptions?.length || p.clubColor) ? (
                  <div className="mt-1.5 border-t border-[var(--nw-line)] px-1 pb-1 pt-2.5">
                    <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--nw-muted)]">
                      Plaggets färg{shown ? <span className="normal-case tracking-normal text-[var(--nw-ink)]">· {shown.name}</span> : value === "klubb" ? <span className="normal-case tracking-normal text-[var(--nw-ink)]">· klubbens mörkaste</span> : null}
                      <Info label="Om plaggets färg">Automatiskt får varje klubb den färg där trycket syns bäst – en svart hoodie med mörkblått tryck blir till exempel vit. Välj en färg om alla klubbar ska ha samma.</Info>
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5" role="group" aria-label={`Färg på ${p.name}`}>
                      <button type="button" onClick={() => pick("auto")} aria-pressed={value === "auto"} className={`${chip(value === "auto")} h-7 px-2.5 text-[12px]`}>
                        Automatiskt
                      </button>
                      {(p.colorOptions ?? []).map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => pick(c.hex)}
                          aria-pressed={value === c.hex}
                          aria-label={c.name}
                          title={c.name}
                          className={`h-6 w-6 rounded-full transition-shadow ${value === c.hex ? "ring-2 ring-[var(--nw-ink)] ring-offset-2" : "hover:ring-1 hover:ring-[#bdbdb8] hover:ring-offset-1"}`}
                          style={{ background: c.hex, boxShadow: value === c.hex ? undefined : "inset 0 0 0 1px rgba(0,0,0,0.18)" }}
                        />
                      ))}
                      {p.clubColor ? (
                        <button type="button" onClick={() => pick("klubb")} aria-pressed={value === "klubb"} className={`${chip(value === "klubb")} h-7 px-2.5 text-[12px]`}>
                          Klubbens mörkaste
                        </button>
                      ) : null}
                    </div>
                    {low.length ? (
                      <p className="mt-1 text-[12px] text-[var(--nw-muted)]">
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
                        <p className="mt-3 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--nw-muted)]">
                          Tryckets plats
                          <Info label="Om tryckets plats">
                            {zone.yta}
                            {zone.breddCm && zone.hojdCm ? `: högst ${cm(zone.breddCm)} × ${cm(zone.hojdCm)} cm.` : "."} {ZONE_SOURCE[zone.kalla]}
                            {zone.utokad ? " Bredden och läget är New Waves. Höjden är utökad, eftersom deras yta är en rekommendation och ingen gräns." : ""}
                          </Info>
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label={`Tryckets plats på ${p.name}`}>
                          {p.zones.map((x) => (
                            <button key={x.id} type="button" onClick={() => setZones((z) => ({ ...z, [p.sku]: x.id }))} aria-pressed={zone.id === x.id} className={`${chip(zone.id === x.id)} h-7 px-2.5 text-[12px]`}>
                              {x.yta}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Step>

      <Step
        show={steg === "klubbar"}
        n={3}
        title="Klubbarna"
        sub={clubs ? (picked.length ? plural(picked.length, "vald", "valda") : undefined) : loadError ? "Klubbregistret gick inte att läsa." : "Läser klubbregistret…"}
        info={
          clubs ? (
            <>
              {fmtN(clubs.filter((c) => c.vector).length)} av {fmtN(clubs.length)} klubbar i registret går att välja: de vars märke är omritat som vektor och godkänt, så att det trycks skarpt i alla storlekar. Övriga visas gråa tills deras märke är vektoriserat.
            </>
          ) : undefined
        }
        aside={
          picked.length ? (
            <button type="button" onClick={() => setPicked([])} className="nw-hit text-[13px] font-medium text-[var(--nw-ink)] underline underline-offset-4">
              Rensa valet
            </button>
          ) : null
        }
      >
        <SearchBox value={q} onChange={setQ} placeholder="Sök klubb, ort eller sport" size="md" />
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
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
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="mr-auto text-[13px] text-[var(--nw-muted)]">
            <span className="font-semibold tabular-nums text-[var(--nw-ink)]">{fmtN(selectable.length)}</span> {selectable.length === 1 ? "klubb" : "klubbar"} att välja
            {filtered.length > selectable.length ? ` · ${fmtN(filtered.length - selectable.length)} utan vektoriserad logga` : ""}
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
                setOnlyPicked(false);
              }}
              className="nw-chip h-8 px-3 hover:border-[var(--nw-ink)]"
            >
              Rensa filtret
            </button>
          ) : null}
          <button type="button" disabled={!selectable.length} onClick={pickFiltered} className="nw-btn h-8 px-3.5 text-[13px] disabled:opacity-40">
            {allFiltered ? "Avmarkera filtret" : `Välj alla i filtret (${fmtN(selectable.length)})`}
          </button>
        </div>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {filtered.slice(0, limit).map((c) => {
            const on = pickedSet.has(c.id);
            // Än så länge går bara klubbar med vektoriserat märke att välja: de övriga visas gråa, med skälet utskrivet.
            if (!c.vector)
              return (
                <li key={c.id}>
                  <div aria-disabled className="flex w-full cursor-not-allowed items-center gap-3 rounded-2xl border border-dashed border-[var(--nw-line)] bg-[#FAFAF8] p-2.5 text-left">
                    <span className="shrink-0 opacity-35 grayscale">
                      <Crest name={c.name} logo={c.logo} colors={[c.colors[0], c.colors[1] ?? "#FFFFFF"]} size={34} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-[#a3a39d]">{c.name}</span>
                      <span className="block truncate text-[12px] text-[#a3a39d]">Ej vektoriserad logga ännu</span>
                    </span>
                  </div>
                </li>
              );
            return (
              <li key={c.id}>
                <button type="button" onClick={() => toggleClub(c.id)} aria-pressed={on} className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition-colors ${on ? "border-[var(--nw-ink)] bg-[var(--nw-soft)]" : "border-[var(--nw-line)] hover:border-[#bdbdb8]"}`}>
                  <Crest name={c.name} logo={c.logo} colors={[c.colors[0], c.colors[1] ?? "#FFFFFF"]} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-[var(--nw-ink)]">{c.name}</span>
                    <span className="block truncate text-[12px] text-[var(--nw-muted)]">{[c.municipality, c.sport].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Swatches colors={c.colors} />
                  <Tick on={on} />
                </button>
              </li>
            );
          })}
        </ul>
        {filtered.length > limit ? (
          <button type="button" onClick={() => setLimit((n) => n + PAGE * 2)} className="nw-hit mt-3 text-[13px] font-medium text-[var(--nw-ink)] underline underline-offset-4">
            Visa fler ({fmtN(filtered.length - limit)} till)
          </button>
        ) : null}
        {clubs && !filtered.length ? <p className="mt-4 text-center text-[14px] text-[var(--nw-muted)]">Inga klubbar matchar.</p> : null}
      </Step>

      <Step
        show={steg === "texter"}
        n={4}
        title="Texterna och fördelningen"
        info={
          chosen.length > 1
            ? "Klubbar i samma kommun får olika designer så långt det går. Här ändrar ni design och texter för en enskild klubb."
            : "Wordmarkets texter gäller alla klubbar. Här ändrar ni dem för en enskild klubb, till exempel om den ska ha ett smeknamn eller en stadsdel."
        }
      >
        {anyWordmark ? (
          <div className="rounded-2xl bg-[var(--nw-soft)] p-3 sm:p-4">
            <p className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--nw-ink)]">
              Wordmarkets texter
              <Info label="Om wordmarkets texter">
                Stor text är den största texten i designen, oftast klubbens namn. Liten text är den näst största, till exempel ”IF” eller ”Sedan 1904”. Som i designen betyder att designen sätter klubbens namn själv. Inom parentes står vad valet blir för exempelklubben – varje klubb får sitt eget. Varje version blir egna produkter i klubbens shop, till exempel en med orten och en med stadsdelen. Lämnar ni en egen text tom skriver ni den per klubb längre ner – klubbar utan text får inte den versionen.
              </Info>
              {sampleFacts ? <span className="ml-auto truncate text-[12px] font-normal text-[var(--nw-muted)]">Exempel: {sampleFacts.name}</span> : null}
            </p>
            <VariantRows value={variants} onChange={setVariants} sample={sampleFacts} empty="Skrivs per klubb nedan" />
          </div>
        ) : chosen.length ? (
          <p className="rounded-2xl bg-[var(--nw-soft)] p-4 text-[13.5px] text-[var(--nw-muted)]">En egen fil trycks som den är.</p>
        ) : null}

        {!chosen.length || !picked.length ? (
          <p className="mt-3 rounded-2xl bg-[var(--nw-soft)] p-4 text-[13.5px] text-[var(--nw-muted)]">{!chosen.length ? "Välj minst en design." : "Välj klubbar för att se fördelningen."}</p>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              {perDesign.map(({ c, n }) => (
                <span key={c.key} className="inline-flex h-8 items-center gap-2 rounded-full border border-[var(--nw-line)] pl-1 pr-3 text-[13px] text-[var(--nw-ink)]">
                  <span className="relative h-6 w-8 overflow-hidden rounded-full bg-[var(--nw-soft)]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern */}
                    {thumb(c) ? <img src={thumb(c)} alt="" className="absolute inset-0 h-full w-full object-contain p-0.5" /> : null}
                  </span>
                  <span className="max-w-[160px] truncate">{c.name}</span>
                  <span className="tabular-nums text-[var(--nw-muted)]">{fmtN(n)}</span>
                </span>
              ))}
              {Object.keys(fixed).length ? (
                <button type="button" onClick={() => setFixed({})} className="nw-hit ml-1 text-[12.5px] font-medium text-[var(--nw-ink)] underline underline-offset-4">
                  Fördela om automatiskt
                </button>
              ) : null}
            </div>
            {chosen.length > 1 && crowd.length ? (
              <p className="mt-2 text-[12.5px] text-[var(--nw-muted)]">
                {crowd
                  .slice(0, 2)
                  .map((x) => `I ${x.municipality} har ${fmtN(x.most)} av ${fmtN(x.clubs)} klubbar samma design`)
                  .join(", ")}
                {crowd.length > 2 ? ` och i ${plural(crowd.length - 2, "kommun", "kommuner")} till` : ""} – kommunen har fler klubbar än det finns designer.
              </p>
            ) : null}
            <ul className="mt-3 flex flex-col">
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
                      <p className="mb-1 mt-3 px-1 text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--nw-muted)] first:mt-0">
                        {town || "Utan kommun"} · {fmtN(picked.filter((x) => (byId.get(x)?.municipality ?? "") === town).length)}
                      </p>
                    ) : null}
                    <div className="flex items-center gap-2.5 border-b border-[var(--nw-line)] py-2 pl-1">
                      <Crest name={c?.name ?? id} logo={c?.logo} colors={[c?.colors[0] ?? "#111111", c?.colors[1] ?? "#FFFFFF"]} size={28} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium text-[var(--nw-ink)]">{c?.name ?? id}</span>
                        <span className="block truncate text-[12px] text-[var(--nw-muted)]">{labels.map((l) => l.label || "Som i designen").join(" + ")}</span>
                      </span>
                      {chosen.length > 1 ? (
                        <label className="relative shrink-0">
                          <span className="sr-only">Design för {c?.name ?? id}</span>
                          <select
                            value={assigned[id]}
                            onChange={(e) => setFixed((f) => ({ ...f, [id]: e.target.value }))}
                            className={`h-8 max-w-[150px] appearance-none truncate rounded-full pl-3 pr-8 text-[12.5px] font-medium outline-none focus:ring-2 focus:ring-[var(--club)] sm:max-w-[190px] ${fixed[id] ? "bg-[var(--nw-ink)] text-white" : "bg-[var(--nw-soft)] text-[var(--nw-ink)]"}`}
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
                        <button type="button" onClick={() => setOpen(isOpen ? null : id)} aria-expanded={isOpen} className={`${chip(isOpen || own)} shrink-0`}>
                          Texter{own ? " ✓" : ""}
                        </button>
                      ) : null}
                    </div>
                    {isOpen ? (
                      <div className="mb-2 mt-1 rounded-2xl bg-[var(--nw-soft)] p-3">
                        <p className="text-[12.5px] text-[var(--nw-muted)]">{own ? `Egna texter för ${c?.name ?? id}.` : `Samma texter som kollektionen. Ändra här för att ge ${c?.name ?? id} egna texter.`}</p>
                        <VariantRows value={variantsOf(id)} onChange={(v) => setClubVariants((m) => ({ ...m, [id]: v }))} sample={factsOf(c)} empty="Utan text får klubben inte den här versionen" />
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
                            className="nw-hit mt-2 text-[12.5px] font-medium text-[var(--nw-ink)] underline underline-offset-4"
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
              <button type="button" onClick={() => setDistLimit((n) => n + DIST_PAGE * 2)} className="nw-hit mt-3 text-[13px] font-medium text-[var(--nw-ink)] underline underline-offset-4">
                Visa fler ({fmtN(distRows.length - distLimit)} till)
              </button>
            ) : null}
          </>
        )}
      </Step>

      <Step
        show={steg === "forhandsvisning"}
        n={5}
        title="Förhandsvisning"
        sub={picked.length > PREVIEW_MAX ? `${PREVIEW_MAX} av ${fmtN(picked.length)} klubbar visas` : undefined}
        info={
          <>
            Så blir designen hos varje klubb, i klubbens färger och med klubbens märke. Klicka på ett plagg för att se det större och vrida det i 3D.
            {picked.length > PREVIEW_MAX ? ` Här visas de ${PREVIEW_MAX} första klubbarna – alla ${fmtN(picked.length)} skapas när ni godkänner.` : ""}
          </>
        }
      >
        {reviewNote}
        {ready && !reviewing && textRader.length ? (
          <div className="mb-3 flex items-start gap-2 text-[13.5px] text-[#8A5300]" role="status" data-textkontroll={textRader.length}>
            <p className="min-w-0">
              <span className="font-semibold">{plural(textRader.length, "klubb får en text som bör ses över", "klubbar får en text som bör ses över")}:</span>{" "}
              {textRader
                .slice(0, 4)
                .map((r) => `${r.name}${chosen.length > 1 ? ` (${r.design})` : ""}`)
                .join(", ")}
              {textRader.length > 4 ? ` och ${fmtN(textRader.length - 4)} till` : ""}.
            </p>
            <Info label="Om kontrollen av texterna">
              Designen är ritad för varje klubb, utan AI. Här står klubbarna där namnet blir mindre än hälften så stort som designen är gjord för, eller där samma text hamnar på två rader.
              <span className="mt-2 block">Ge klubben en annan design eller en egen text i steg 4, eller låt det vara – produkterna skapas ändå.</span>
              <span className="mt-2 block">
                {textRader.slice(0, 12).map((r) => (
                  <span key={`${r.id} ${r.design}`} className="block">
                    <span className="font-semibold">{r.name}:</span> {r.text}
                  </span>
                ))}
              </span>
            </Info>
          </div>
        ) : null}
        {!chosen.length || !skus.length || !picked.length ? (
          <p className="rounded-2xl bg-[var(--nw-soft)] p-4 text-[13.5px] text-[var(--nw-muted)]">{!chosen.length ? "Välj en design först." : !skus.length ? "Välj minst en produkt." : "Välj minst en klubb."}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {previewClubs.map((id) => {
              const c = byId.get(id);
              // Klubbens plagg visas så snart just den klubben är hämtad.
              const mine = previewNow?.perKlubb[id] ?? null;
              const keys = resolved(id);
              return (
                <li key={id} className="nw-fade min-w-0 rounded-[22px] border border-[var(--nw-line)] p-2.5">
                  <div className="flex items-center gap-2.5 px-1 pb-2.5 pt-1">
                    <Crest name={c?.name ?? id} logo={c?.logo} colors={[c?.colors[0] ?? "#111111", c?.colors[1] ?? "#FFFFFF"]} size={28} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-[var(--nw-ink)]">{c?.name ?? id}</span>
                      {chosen.length > 1 ? <span className="block truncate text-[11.5px] text-[var(--nw-muted)]">{chosenBy.get(assigned[id])?.name}</span> : null}
                    </span>
                    {c ? <Swatches colors={c.colors} /> : null}
                  </div>
                  <div className="flex flex-col gap-2">
                    {keys.map((k) => {
                      const items: (Partial<PreviewItem> & Pick<PreviewItem, "sku" | "title" | "mockupUrl">)[] = mine ? mine.filter((i) => (i.variant ?? "") === k.key) : skus.map((sku) => ({ sku, title: "", mockupUrl: "" }));
                      return (
                        <div key={k.key}>
                          {keys.length > 1 || k.label ? <p className="mb-1 truncate px-0.5 text-[11.5px] font-medium text-[var(--nw-ink)]">{k.label || "Som i designen"}</p> : null}
                          {/* Plaggen fyller kortets bredd: två plagg blir två stora bilder, fler blir tre i bredd. */}
                          <div className={`grid gap-1.5 ${items.length <= 1 ? "max-w-[260px] grid-cols-1" : items.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
                            {items.map((i) => (
                              <figure key={i.sku} className="min-w-0">
                                <button
                                  type="button"
                                  disabled={!i.mockupUrl}
                                  onClick={() => setView({ clubId: id, kind: "plagg", priceSek: 0, variant: "", label: "", ...i, clubName: c?.name ?? id })}
                                  aria-label={i.title ? `Visa ${i.title} större${i.tre ? " och i 3D" : ""}` : undefined}
                                  className={`block aspect-square w-full overflow-hidden rounded-xl bg-[var(--nw-soft)] transition hover:ring-1 hover:ring-[#bdbdb8] disabled:hover:ring-0 ${reviewOk(i.review) ? "" : "opacity-50"}`}
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element -- mockup ritad av servern */}
                                  {i.mockupUrl ? <img src={small(i.mockupUrl)} alt={i.title} loading="lazy" className="h-full w-full object-contain" /> : null}
                                </button>
                                {i.title ? (
                                  <figcaption className="mt-1 truncate px-0.5 text-[11px] text-[var(--nw-muted)]" title={i.note ?? (i.color ? (i.color.how === "auto" ? `${i.color.name}, vald efter kontrasten mot trycket` : `${i.color.name}, vald av Craft`) : undefined)}>
                                    {(products.find((p) => p.sku === i.sku)?.name ?? i.sku).replace(/^Stickad klubbhalsduk$/, "Halsduk")}
                                    {i.color ? ` · ${i.color.name}` : i.note ? " · klassisk" : ""}
                                  </figcaption>
                                ) : null}
                                {i.review ? (
                                  <div className={`truncate px-0.5 text-[11px] ${reviewOk(i.review) ? "text-[var(--nw-muted)]" : i.review.besked === "ogranskad" ? "text-[#8A4B00]" : "font-medium text-[#9B1C1C]"}`} title={reviewText(i.review, i.color?.name)}>
                                    {REVIEW_LABEL[i.review.besked]}
                                    {i.review.besked === "flyttad" ? ` till ${i.review.yta.toLowerCase()}` : ""}
                                  </div>
                                ) : null}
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
          <p className="mt-3 text-[12.5px] leading-snug text-[var(--nw-muted)]">
            Halsduken blir klassisk med mallens texter för {plural(classic.length, "klubb", "klubbar")} av {fmtN(previewClubs.length)}: wordmarket går inte att sticka läsbart med deras namn i 120 maskors bredd. {classic[0].note}
          </p>
        ) : null}
      </Step>

      {steg === "forhandsvisning" ? (
        <div className="-mb-2 flex items-center gap-2.5 px-1">
          <button type="button" onClick={() => setContent((v) => !v)} aria-pressed={content} className="flex items-center gap-2.5 text-left">
            <Tick on={content} />
            <span className="text-[13.5px] font-medium text-[var(--nw-ink)]">Skapa inlägg och mejl till klubbarna</span>
          </button>
          <Info label="Om inlägg och mejl">Fotografier, film, texter till sociala medier, story och affisch görs för varje klubb. De visas i nästa steg och skickas från Utskick – inget skickas av sig självt.</Info>
        </div>
      ) : null}

      <div className="sticky bottom-[calc(84px+env(safe-area-inset-bottom))] z-10 flex flex-col gap-2 min-[900px]:bottom-4">
        <AnimatePresence>{banner}</AnimatePresence>
        <div className="overflow-hidden rounded-[24px] border border-[var(--nw-line)] bg-white/90 shadow-[var(--nw-shadow)] backdrop-blur">
        <div className="flex items-center justify-between gap-2 p-2 max-[899px]:pr-[68px] sm:gap-3 sm:p-3">
          {at > 0 ? (
            <button type="button" disabled={busy || leaving} onClick={() => go(ORDER[at - 1])} className="nw-btn nw-btn-ghost shrink-0 disabled:opacity-40">
              Tillbaka
            </button>
          ) : null}
          <div className={`min-w-0 flex-1 truncate text-[13px] text-[var(--nw-muted)] sm:text-[13.5px] ${at > 0 ? "" : "pl-2 sm:pl-3"}`} aria-live="polite">
            {leaving ? (
              <span className="text-[var(--nw-ink)]">Godkänd – öppnar sociala medier…</span>
            ) : busy && run ? (
              <span className="text-[var(--nw-ink)]">
                Skapar {fmtN(Math.min(doneClubs + run.batch, totalClubs))} av {fmtN(totalClubs)} {totalClubs === 1 ? "klubb" : "klubbar"}…
              </span>
            ) : error ? (
              <span className="text-[#9B1C1C]">{error}</span>
            ) : ready ? (
              at < 3 ? missing : `${plural(chosen.length, "design", "designer")} · ${plural(picked.length, "klubb", "klubbar")} = ${createCount}`
            ) : (
              missing
            )}
          </div>
          {steg !== "forhandsvisning" ? (
            <button type="button" disabled={!open5(ORDER[at + 1])} onClick={() => go(ORDER[at + 1])} className="nw-btn shrink-0 disabled:cursor-not-allowed disabled:opacity-40">
              <span className="sm:hidden">Nästa</span>
              <span className="hidden sm:inline">Nästa: {TITLE[ORDER[at + 1]]}</span>
            </button>
          ) : run && !busy && !leaving ? (
            <>
              <button type="button" onClick={() => setRun(null)} className="nw-hit shrink-0 text-[13px] font-medium text-[var(--nw-muted)] underline underline-offset-4 hover:text-[var(--nw-ink)]">
                Avbryt
              </button>
              <button type="button" onClick={() => publish(run)} className="nw-btn shrink-0">
                Fortsätt ({fmtN(totalClubs - doneClubs)} kvar)
              </button>
            </>
          ) : (
            <button type="button" disabled={!ready || busy || leaving || reviewing || !creatable} onClick={() => publish()} className="nw-btn shrink-0 disabled:cursor-not-allowed disabled:opacity-40">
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
          <div className="h-1 bg-[var(--nw-soft)]" role="progressbar" aria-label="Skapandet" aria-valuemin={0} aria-valuemax={totalClubs} aria-valuenow={doneClubs}>
            <div className="h-full bg-[var(--nw-ink)] transition-[width] duration-500" style={{ width: `${totalClubs ? (doneClubs / totalClubs) * 100 : 0}%` }} />
          </div>
        ) : null}
        </div>
      </div>

      {view ? (
        <div role="dialog" aria-modal="true" aria-label={view.title} className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/45 p-3 sm:p-6" onClick={() => setView(null)}>
          <div className="nw-fade w-full max-w-[560px] rounded-[28px] bg-white p-3 shadow-2xl sm:p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 px-1 pb-3">
              <div className="min-w-0">
                <div className="truncate text-[15px] font-semibold text-[var(--nw-ink)]">{view.title}</div>
                <div className="truncate text-[12.5px] text-[var(--nw-muted)]">{[view.clubName, view.color?.name, view.review?.yta].filter(Boolean).join(" · ")}</div>
              </div>
              <button type="button" onClick={() => setView(null)} aria-label="Stäng" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--nw-soft)] text-[18px] leading-none text-[var(--nw-ink)] hover:bg-[#e7e6e1]">
                ×
              </button>
            </div>
            {view.tre ? (
              <Produkt3D tre={view.tre} bild={view.mockupUrl} alt={view.title} />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element -- mockup ritad av servern */
              <img src={view.mockupUrl} alt={view.title} className="aspect-square w-full rounded-[24px] bg-[var(--nw-soft)] object-contain" />
            )}
            {view.review ? (
              <p className={`mt-3 px-1 text-[13px] leading-snug ${reviewOk(view.review) ? "text-[var(--nw-muted)]" : "text-[#9B1C1C]"}`}>
                <span className="font-medium text-[var(--nw-ink)]">Bildgranskaren:</span> {reviewText(view.review, view.color?.name)}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ScarfIcon() {
  return (
    <svg viewBox="0 0 64 64" className="h-1/2 w-1/2 text-[var(--nw-muted)]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden>
      <path d="M14 10h12v34H14zM38 20h12v34H38zM26 10l12 10M26 44l12-10" />
      <path d="M14 18h12M14 36h12M38 28h12M38 46h12" />
    </svg>
  );
}
