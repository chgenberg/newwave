"use client";

import { AnimatePresence } from "motion/react";
import { useEffect, useState } from "react";
import { Konceptlank } from "@/components/koppling/Shoplank";
import { Kryss, Ruta } from "@/components/newwave/mall/Ruta";
import type { Converted } from "@/lib/newwave/wordmark/convert";
import { FONT_ROLE_LABEL, FONT_ROLES, type FontRole, FONTS } from "@/lib/newwave/wordmark/fonts";
import { type Candidate, type Described, defaultStyle, describeSvg, type Imported, importSvg, isTextRole, NoLayerNames, PART_HUES, READ_ROLE_LABEL, READ_ROLES, type Reading, type ReadRole, type TextRole } from "@/lib/newwave/wordmark/importSvg";
import { likeness } from "@/lib/newwave/wordmark/likeness";
import { arUtpekad, tomTolkning } from "@/lib/newwave/wordmark/pekaUt";
import type { MatchOption } from "@/lib/newwave/wordmark/match";
import type { ReadResult } from "@/lib/newwave/wordmark/memory";
import type { ClubCheck, Note } from "@/lib/newwave/wordmark/render";
import type { Made, TemplateInput, TextSlot } from "@/lib/newwave/wordmark/schema";
import { type WordmarkVariant, wordmarkUrlNu } from "@/lib/newwave/wordmark/spec";
import { AgentLoader } from "../shop/AgentLoader";
import { ClubPicker } from "./ClubPicker";
import { RATT_HUVUD } from "@/lib/ratt";
import { Farger, panelHead, partBox, select } from "./ImportDelar";
import { kontrollDelar, summera, worthSeeing } from "./kontroll";
import { PekaUt } from "./PekaUt";
import { Provenance } from "./Provenance";
import { WordmarkClubs } from "./WordmarkClubs";
import { WordmarkDetail } from "./WordmarkDetail";
import type { LabClub } from "./WordmarkLab";

export const tile = (v: WordmarkVariant) => `relative grid aspect-[4/3] place-items-center overflow-hidden rounded-[var(--m-r-sm)] ${v === "dark" ? "bg-[#1C1C1E]" : "bg-[var(--m-bg)]"}`;
export const IMG = "absolute inset-0 h-full w-full object-contain p-[9%]";

export async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Något gick fel.");
  return json;
}

/** Originalets namn, texter och klubbfärger – för att rita en import som originalet såg ut. */
export type OriginalSample = { name: string; texts: Partial<Record<TextSlot, string>>; colors: string[] };
export type Matches = Partial<Record<TextRole, MatchOption[]>>;
/** Det studion får med sig från en import: originalet att lägga ovanpå, dess texter och typsnittsmatchningen. */
export type FromImport = { image: string; sample: OriginalSample; matches: Matches };
/** En sparad mall som den kommer tillbaka från servern, med hur den kom till. */
export type SavedTemplate = { id: string; name: string; made?: Made };

/** En osparad mall ritad av servern för en klubb, eller med originalets texter och färger. */
/** Klubbmärkets rutor: där sitter varje klubbs eget märke, så de räknas inte när mallen jämförs med originalet. */
export const iconBoxes = (t: TemplateInput) => t.layers.flatMap((l) => (l.kind === "icon" ? [l.box] : []));

/** Med `against` ritas mallen på originalets duk och jämförs med originalet – likheten står under bilden. */
export function Draft({ template, club, variant, original, against, onLikeness }: { template: TemplateInput; club: LabClub; variant: WordmarkVariant; original?: OriginalSample; against?: string; onLikeness?: (n: number | null) => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [like, setLike] = useState<number | null>(null);
  const key = JSON.stringify({ template, original, canvas: Boolean(against) || undefined });
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    fetch("/api/v1/newwave/wordmark/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...JSON.parse(key), club: club.id, variant }) })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        url = URL.createObjectURL(await r.blob());
        if (!live) return;
        setSrc(url);
        if (against) {
          const t = JSON.parse(key).template as TemplateInput;
          const n = await likeness(against, url, { height: t.height, originalHeight: t.height, skip: iconBoxes(t) }).catch(() => null);
          if (!live) return;
          setLike(n);
          onLikeness?.(n);
        }
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key, club.id, variant, against, onLikeness]);
  return (
    <figure className="min-w-0">
      <div className={tile(variant)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- osparad mall */}
        {src ? <img src={src} alt={`Förhandsvisning med ${club.name}`} className={IMG} /> : <span className="m-dam text-[12.5px]">{failed ? "Gick inte att rita" : "Ritar…"}</span>}
      </div>
      <figcaption className="m-dam mt-1.5 truncate px-0.5 text-[12.5px]">{club.name}</figcaption>
      {against && like !== null ? (
        <p className="px-0.5 text-[12.5px] font-semibold" data-likeness={like} data-texts={JSON.stringify(original?.texts ?? {})}>
          Återskapar originalet till {like} %
        </p>
      ) : null}
    </figure>
  );
}

const GUIDE = [
  "SVG ger bäst resultat: Arkiv → Exportera → Exportera som → SVG, med Teckensnitt: SVG och Objekt-ID: Lagernamn. Skriv texten med levande text, så blir typsnittets stil rätt för varje klubbnamn.",
  "Lägg Namn 1 (t.ex. IFK) i ett lager som heter name1 och Namn 2 (Göteborg) i name2, eller hela namnet i name. Raden \"Sedan 1904\" kan heta tagline, sporten sport och grundandeåret year. Dekor i ett lager som heter ornament och klubbmärket i icon.",
  "AI och PDF går också: spara AI-filen med ”Skapa PDF-kompatibel fil” ikryssat. Texten blir då former, och ett typsnitt i samma stil väljs.",
  "PNG och JPG görs om till vektorer: välj en bild med rena färger, helst med genomskinlig bakgrund och minst 1500 pixlar bred. Foton och övertoningar går inte, och på vit botten blir vita detaljer genomskinliga.",
];
/** Råden om filen, bakom en knapp vid uppladdningen: det behövs sällan, och då står det i rutan från höger. */
const GUIDE_INFO = (
  <Ruta knapp={{ label: "Filråd", className: "m-knapp-tyst m-liten" }} titel="Så blir filen bäst">
    <ol className="grid gap-4 text-[14.5px] leading-relaxed">
      {GUIDE.map((g, i) => (
        <li key={g} className="grid grid-cols-[24px_minmax(0,1fr)] gap-2">
          <span className="m-oga-utan pt-1">{i + 1}</span>
          <span>{g}</span>
        </li>
      ))}
    </ol>
    <p className="m-dam mt-6 border-t border-[var(--m-line)] pt-4">Har lagren i en SVG de här namnen läses filen direkt.</p>
  </Ruta>
);
const MAX_UPLOAD = 10_000_000;
const ACCEPT = ".svg,image/svg+xml,.ai,.pdf,application/pdf,.eps,application/postscript,application/eps,image/x-eps,.png,image/png,.jpg,.jpeg,image/jpeg,.webp,image/webp";
const fileKind = (f: File) =>
  /\.svg$/i.test(f.name) || f.type === "image/svg+xml" ? "svg" : /\.(ai|pdf|eps)$/i.test(f.name) || /^(application\/(pdf|postscript|eps)|image\/x-eps)$/.test(f.type) ? "vector" : /\.(png|jpe?g|webp)$/i.test(f.name) || /^image\/(png|jpeg|webp)$/.test(f.type) ? "image" : null;

/** AI, PDF, EPS och bilder görs om till SVG på servern, utan AI. */
async function convertFile(file: File, ratt: string): Promise<Converted> {
  const res = await fetch("/api/v1/newwave/wordmark/convert", { method: "POST", headers: { "Content-Type": "application/octet-stream", [RATT_HUVUD]: ratt }, body: file });
  const json = (await res.json().catch(() => ({}))) as Converted & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Kunde inte läsa filen.");
  return json;
}

/**
 * `loaded` är tolkningen som den kom från agenten eller minnet – det Craft ändrar därefter sparas som rättelse.
 * Utan `meta` är delarna utpekade för hand: läsagenten är avstängd, och ingen AI har sett filen.
 */
type AgentRead = { described: Described; reading: Reading; loaded: Reading; club: string; notes: string[]; mark?: string; meta?: Pick<ReadResult, "key" | "memory" | "at" | "model" | "lessons"> };
/** Läsagentens tolkning, eller null när läsagenten är avstängd (503). Andra fel visas som de är. */
async function tolkningAv(body: unknown): Promise<ReadResult | null> {
  const res = await fetch("/api/v1/newwave/wordmark/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 503) return null;
  const json = (await res.json().catch(() => ({}))) as ReadResult & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Något gick fel.");
  return json;
}
const plain = (r: Reading) => JSON.stringify([r.roles, r.colors, Object.entries(r.styles ?? {}).map(([i, s]) => [i, s.font, s.upper]), r.texts]);
const changed = (r: AgentRead) => plain(r.reading) !== plain(r.loaded);
type Step = { kind: "idle" } | { kind: "reading" } | { kind: "peka"; file: string; read: AgentRead } | { kind: "draft"; file: string; draft: Imported; read?: AgentRead; matches: Matches } | { kind: "saved"; template: SavedTemplate; clubs: LabClub[] };
/** Laddningskortet medan filen läses: steget som pågår, och en stund efteråt att den är klar. */
type Run = { id: number; status: string; done: number; total: number; complete: boolean; title: string; doneText: string };
const READ_RUN = { title: "Designen är läst", doneText: "Rätta tolkningen och välj klubbarna nedanför." };
const READ_STEPS = 3;
const LOADER_PLACE = "bottom-[calc(96px+env(safe-area-inset-bottom))] left-3 md:bottom-8 md:left-6";
type DraftStep = Extract<Step, { kind: "draft" }>;

/** Det som följer med mallen om hur den kom till: agentens läsning, typsnittsmätningen, likheten och rättigheterna. */
function madeOf(step: DraftStep, like: number | null, rightsAt: string): Made {
  const r = step.read;
  const fonts = fontRows(step.draft, step.matches).flatMap(({ text, used }) => (used ? [{ text: text.slice(0, 60), font: used.font, score: used.score }] : [])).slice(0, 8);
  return {
    file: step.file.slice(0, 80),
    ...(r?.meta ? { ai: { task: "read" as const, model: r.meta.model, at: r.meta.at, ...(r.meta.memory !== "new" ? { memory: true } : {}), ...(r.meta.lessons ? { lessons: r.meta.lessons } : {}) } } : {}),
    ...(r?.meta && (r.meta.memory === "corrected" || changed(r)) ? { corrected: true } : {}),
    ...(fonts.length ? { fonts } : {}),
    ...(like !== null ? { likeness: like } : {}),
    rights: { at: rightsAt, ...(r?.mark ? { mark: r.mark } : {}) },
  };
}

type Glyph = Imported["original"]["glyphs"][number];
const matched = new Map<string, MatchOption[]>();
const glyphKey = (g: Glyph) => JSON.stringify([g.text, g.rotate ?? 0, g.viewBox, g.paint, g.svg]);
const MATCH_AT_ONCE = 8;
/** Under det här liknar inget typsnitt originalet nog för att väljas automatiskt. */
const MATCH_MIN = 55;

/** Typsnitten närmast originalets bokstäver per textroll, bäst först – mätt på servern, utan AI, och sparat per text. */
async function matchFonts(glyphs: Glyph[]): Promise<Matches> {
  const todo = [...new Map(glyphs.filter((g) => !matched.has(glyphKey(g))).map((g) => [glyphKey(g), g])).values()].slice(0, MATCH_AT_ONCE);
  if (todo.length) {
    const { matches } = await post<{ matches: MatchOption[][] }>("/api/v1/newwave/wordmark/match", { parts: todo.map((g) => ({ text: g.text, svg: g.svg, viewBox: g.viewBox, rotate: g.rotate, prefer: g.prefer, paint: g.paint })) });
    todo.forEach((g, i) => matched.set(glyphKey(g), matches[i] ?? []));
  }
  return Object.fromEntries(glyphs.flatMap((g) => (matched.get(glyphKey(g))?.length ? [[g.slot, matched.get(glyphKey(g))!]] : [])));
}

/** Typsnittet, versalerna, spärrningen, bredden och lutningen från en matchning; det som inte behövs tas bort. */
export const matchPatch = (o: MatchOption) => ({ font: o.font, case: o.case, tracking: o.tracking, condense: o.condense, skew: o.skew, arc: o.arc, rotate: o.rotate });

/** Så många procentenheter sämre än radens eget bästa får det gemensamma typsnittet vara på en enskild rad. */
const SAMMA_STIL_TOLERANS = 12;

/**
 * Bästa matchningen per text när den är nära nog, eller när den har stilen agenten såg – eller, när Craft själv valt en
 * stil, den bästa i den stilen.
 *
 * Rader i samma stil delar typsnitt: i en design är småraderna ("IK", "SEDAN 1947") nästan alltid satta i ett och
 * samma typsnitt, men mätta var för sig vinner olika – ett kort ord har för få bokstäver för att skilja två tunga
 * typsnitt åt. För varje stil väljs därför det typsnitt som är bäst för raderna tillsammans, så länge det inte är
 * tydligt sämre än någon rads eget bästa. Namnet (den största texten) väljs alltid för sig.
 */
function withMatches(draft: Imported, matches: Matches): Imported {
  const glyphOf = (slot: string) => draft.original.glyphs.find((g) => g.slot === slot);
  const pick = (slot: string) => {
    const options = matches[slot as TextRole] ?? [];
    const glyph = glyphOf(slot);
    const own = glyph?.picked ? options.find((o) => FONTS[o.font].role === glyph.prefer) : undefined;
    const best = options[0];
    return own ?? (best && (best.score >= MATCH_MIN || FONTS[best.font].role === glyph?.prefer) ? best : undefined);
  };
  const picked = new Map<string, MatchOption>();
  for (const g of draft.original.glyphs) {
    const o = pick(g.slot);
    if (o) picked.set(g.slot, o);
  }
  // Namnet: den högsta texten i originalet.
  const namn = [...draft.original.glyphs].sort((a, b) => b.viewBox[3] - a.viewBox[3])[0]?.slot;
  const stilar = new Map<FontRole, string[]>();
  for (const g of draft.original.glyphs) if (g.slot !== namn && g.prefer && !g.picked && picked.has(g.slot)) stilar.set(g.prefer, [...(stilar.get(g.prefer) ?? []), g.slot]);
  for (const [stil, rader] of stilar) {
    if (rader.length < 2) continue;
    const poang = (slot: string, font: string) => (matches[slot as TextRole] ?? []).find((o) => o.font === font);
    const gemensamt = (Object.keys(FONTS) as (keyof typeof FONTS)[])
      .filter((f) => FONTS[f].role === stil)
      .map((f) => ({ f, per: rader.map((r) => poang(r, f)) }))
      .filter((x): x is { f: keyof typeof FONTS; per: MatchOption[] } => x.per.every((o, i) => o && o.score >= picked.get(rader[i])!.score - SAMMA_STIL_TOLERANS))
      .sort((a, b) => b.per.reduce((n, o) => n + o.score, 0) - a.per.reduce((n, o) => n + o.score, 0))[0];
    if (gemensamt) rader.forEach((r, i) => picked.set(r, gemensamt.per[i]));
  }
  const layers = draft.template.layers.map((l) => {
    const best = l.kind === "text" ? picked.get(l.slot) : undefined;
    return l.kind === "text" && best ? { ...l, ...matchPatch(best) } : l;
  });
  return { ...draft, template: { ...draft.template, layers } };
}

/** Typsnittet varje text fick, med hur likt originalet det mättes, och det bästa som fanns. */
const fontRows = (draft: Imported, matches: Matches) =>
  draft.original.glyphs.flatMap((g) => {
    const layer = draft.template.layers.find((l) => l.kind === "text" && l.slot === g.slot);
    const options = matches[g.slot];
    const used = layer?.kind === "text" ? options?.find((o) => o.font === layer.font) : undefined;
    return options?.length ? [{ text: g.text, used, best: options[0] }] : [];
  });

/**
 * Raden under förhandsvisningen: vilket typsnitt varje text fick och hur likt originalet det är (mätt mot de
 * licensierade typsnitten, bokstav för bokstav).
 */
function MatchLine({ draft, matches }: { draft: Imported; matches: Matches }) {
  const rows = fontRows(draft, matches);
  if (!rows.length) return null;
  return (
    <p className="m-dam min-w-0 leading-snug">
      <span className="m-oga-utan mr-2">Typsnitt</span>
      {rows.map((r, i) => (
        <span key={r.text}>
          {i ? " · " : ""}”{r.text}” {r.used ? `${r.used.label} ${r.used.score} %` : `inget nära (bäst ${r.best.label} ${r.best.score} %)`}
        </span>
      ))}
    </p>
  );
}

/**
 * Har designen både ett fält för sporten och en rad för grundandeåret? Raden får klubbens sport när året saknas, och då
 * står sporten två gånger ("FOTBOLL · FOTBOLL"). Kontrollen ser det klubb för klubb; här sägs det redan vid uppladdningen.
 */
const dubbelRad = (t: TemplateInput) => (["sport", "tagline"] as const).every((slot) => t.layers.some((l) => l.kind === "text" && l.slot === slot));

const sampleOf = (draft: Imported, club?: string): OriginalSample => ({
  name: club || draft.sample.name || [draft.sample.name1, draft.sample.name2].filter(Boolean).join(" ") || "Originalet",
  texts: draft.sample,
  colors: draft.original.colors,
});

/** SVG:n som text i den kodning filen anger; äldre exporter i Latin-1 som påstår sig vara UTF-8 läses som Windows-1252. */
async function readSvgText(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const declared = /encoding=["']([\w-]+)["']/i.exec(new TextDecoder("latin1").decode(bytes.slice(0, 300)))?.[1];
  try {
    return new TextDecoder(declared && !/^utf-?8$/i.test(declared) ? declared : "utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const when = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Var tolkningen kom ifrån: AI-modellen nu, eller minnet utan nytt AI-anrop. Ett märke vid tolkningen. */
function ReadSource({ meta }: { meta: NonNullable<AgentRead["meta"]> }) {
  const title =
    meta.memory === "new"
      ? `Läst nu av ${meta.model}${meta.lessons ? `, med ${meta.lessons} tidigare rättelser som exempel` : ""}. Sparas – samma fil öppnas nästa gång utan nytt AI-anrop.`
      : meta.memory === "corrected"
        ? `Er rättade tolkning från ${when(meta.at)}. Inget nytt AI-anrop.`
        : `Läst av ${meta.model} ${when(meta.at)}. Inget nytt AI-anrop.`;
  return (
    <span className={meta.memory === "new" ? "m-marke m-lila" : "m-marke"} title={title}>
      {meta.memory === "new" ? `AI · ${meta.model}` : "Ur minnet"}
    </span>
  );
}

const KIND_LABEL: Record<Candidate["kind"], string> = { group: "Grupp", shape: "Form", image: "Inbäddad bild", text: "Text" };
const partTitle = (c: Candidate) => (c.text ? `”${c.text}”` : KIND_LABEL[c.kind]);
const partDetail = (c: Candidate) => [c.text ? KIND_LABEL[c.kind] : "", c.kind === "group" ? `${c.shapes} former` : ""].filter(Boolean).join(" · ");
/**
 * Delarna som agenten såg dem, med numren från bilden, och rollen var och en fick – som Craft kan ändra. Samma
 * uppställning som i designstudion: bilden till vänster, delarna och färgerna som paneler till höger, en rad per del.
 */
function Parts({ read, onChange }: { read: AgentRead; onChange: (r: Reading) => void }) {
  const { described, reading } = read;
  const [aspect, setAspect] = useState<number | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const shown = hot === null ? undefined : described.candidates.find((c) => c.i === hot);
  return (
    <section className="m-kort m-lista">
      <div className="m-list-huvud">
        <h3 className="m-rubrik2">Justera tolkningen</h3>
      </div>
      <div className="grid border-t border-[var(--m-line)] min-[860px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="grid place-items-center bg-[#8E8E8E]">
          <div className="relative w-full">
            {/* eslint-disable-next-line @next/next/no-img-element -- agentens bild av designen */}
            <img src={described.annotated} alt="Designen med numrerade delar" onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} className="block w-full" />
            {shown && aspect ? (
              <span className="pointer-events-none absolute rounded-[4px] shadow-[0_0_0_2px_#fff,0_0_0_9999px_rgba(0,0,0,0.45)] transition-all duration-150" style={partBox(shown, aspect)} aria-hidden />
            ) : null}
          </div>
        </div>
        <div className="flex min-w-0 flex-col border-t border-[var(--m-line)] min-[860px]:border-l min-[860px]:border-t-0">
          <h4 className={panelHead}>Delar</h4>
          <ol className="flex flex-col p-2">
            {described.candidates.map((c) => {
              const role = reading.roles[c.i] ?? "ornament";
              const style = reading.styles?.[c.i] ?? defaultStyle(role);
              const setStyle = (s: Partial<typeof style>) => onChange({ ...reading, styles: { ...reading.styles, [c.i]: { ...style, ...s, picked: true } } });
              const detail = partDetail(c);
              return (
                <li key={c.i} onMouseEnter={() => setHot(c.i)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(c.i)} onBlur={() => setHot(null)} className={`flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 rounded-[8px] px-2 py-1 transition-colors ${hot === c.i ? "bg-[var(--m-hov)]" : ""}`}>
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-[5px] text-[11px] font-bold text-black" style={{ background: PART_HUES[c.i % PART_HUES.length] }}>
                    {c.i}
                  </span>
                  <span className="flex min-w-[90px] flex-1 items-center gap-1.5 text-[13px]">
                    <span className="truncate font-semibold">{partTitle(c)}</span>
                    {c.colors.map((h) => (
                      <span key={h} title={h} className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: h }} />
                    ))}
                    {detail ? <span className="hidden truncate text-[12px] text-[var(--m-muted)] min-[1100px]:inline">{detail}</span> : null}
                  </span>
                  {c.kind !== "text" && isTextRole(role) ? (
                    <>
                      <select value={style.font} onChange={(e) => setStyle({ font: e.target.value as FontRole })} aria-label={`Typsnittets stil för del ${c.i}`} title="Texten är former i filen – välj typsnittets stil" className={`${select} m-pil w-[112px]`}>
                        {FONT_ROLES.map((f) => (
                          <option key={f} value={f}>
                            {FONT_ROLE_LABEL[f]}
                          </option>
                        ))}
                      </select>
                      <span className="flex h-8 shrink-0 rounded-[8px] bg-[var(--m-falt)] p-0.5 shadow-[inset_0_0_0_1px_var(--m-line)]" role="group" aria-label={`Versaler för del ${c.i}`}>
                        {(
                          [
                            [true, "AA", "VERSALER"],
                            [false, "Aa", "Som namnet"],
                          ] as const
                        ).map(([upper, label, title]) => (
                          <button key={label} type="button" title={title} aria-label={title} aria-pressed={Boolean(style.upper) === upper} onClick={() => setStyle({ upper })} className="grid w-7 place-items-center rounded-[6px] text-[11.5px] text-[var(--m-muted)] aria-pressed:bg-[var(--m-ink)] aria-pressed:font-semibold aria-pressed:text-[var(--m-on-ink)]">
                            {label}
                          </button>
                        ))}
                      </span>
                    </>
                  ) : null}
                  <select value={role} onChange={(e) => onChange({ ...reading, roles: { ...reading.roles, [c.i]: e.target.value as ReadRole } })} aria-label={`Roll för del ${c.i}`} className={`${select} m-pil w-[148px]`}>
                    {READ_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {READ_ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          </ol>
          <Farger candidates={described.candidates} reading={reading} onChange={onChange} />
        </div>
      </div>
    </section>
  );
}

/**
 * En färdig design in – t.ex. gjord för IFK Göteborg. Har filen namngivna lager läses den direkt; annars tolkar läsagenten
 * vilken del som är namnet, märket och dekoren och vilka färger som är klubbens. Tolkningen går att rätta innan mallen sparas,
 * och sedan görs designen för de klubbar Craft väljer.
 */
export function ImportPanel({
  clubs,
  variant,
  onSave,
  onEdit,
  enkel = false,
  lasagent = true,
  onKlar,
}: {
  clubs: LabClub[];
  variant: WordmarkVariant;
  onSave: (t: TemplateInput) => Promise<SavedTemplate>;
  onEdit: (t: TemplateInput, from?: FromImport) => void;
  /** Klubbflödet: inga klubbar tilldelas här. Designen sparas, och `onKlar` tar vid (klubbkollektionen öppnas). */
  enkel?: boolean;
  /** Är läsagenten på? Annars pekar användaren själv ut var klubbnamnet och märket står. */
  lasagent?: boolean;
  onKlar?: (t: SavedTemplate) => void;
}) {
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** Så många omräkningar som pågår efter en ändring i tolkningen: mallen sparas inte förrän den sista är klar. */
  const [raknar, setRaknar] = useState(0);
  /** När Craft bekräftade rätten att använda designen; utan den skapas ingen design för klubbarna. */
  const [rights, setRights] = useState<string | null>(null);
  const [like, setLike] = useState<number | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [picked, setPicked] = useState<LabClub[]>([]);
  const [all, setAll] = useState(false);
  const [drag, setDrag] = useState(false);
  useEffect(() => {
    if (!run?.complete) return;
    const t = setTimeout(() => setRun(null), 2400);
    return () => clearTimeout(t);
  }, [run]);

  /** `ratt`: när rätten att använda filen bekräftades. Servern kräver den innan filen omvandlas eller läses. */
  const read = async (file: File, ratt: string) => {
    setError("");
    setLike(null);
    const id = Date.now();
    const phase = (status: string, done: number) => {
      setStep({ kind: "reading" });
      setRun({ id, status, done, total: READ_STEPS, complete: false, ...READ_RUN });
    };
    const finish = () => setRun({ id, status: "", done: READ_STEPS, total: READ_STEPS, complete: true, ...READ_RUN });
    try {
      const kind = fileKind(file);
      if (!kind) throw new Error("Välj en SVG-, AI-, PDF-, EPS-, PNG- eller JPG-fil.");
      if (file.size > MAX_UPLOAD) throw new Error("Filen är för stor – max 10 MB.");
      let source: Pick<Converted, "svg" | "words" | "fonts">;
      if (kind === "svg") {
        phase("Filen öppnas…", 0);
        source = { svg: await readSvgText(file), words: [], fonts: [] };
        const named = await importSvg(source.svg, file.name).catch((e) => {
          if (e instanceof NoLayerNames) return null;
          throw e;
        });
        if (named) {
          phase("Typsnitten mäts mot originalet…", 2);
          const matches = await matchFonts(named.original.glyphs).catch(() => ({}));
          setStep({ kind: "draft", file: file.name, draft: withMatches(named, matches), matches });
          setName(named.template.name);
          finish();
          return;
        }
      } else {
        phase(kind === "image" ? "Bilden görs om till vektorer…" : "Filen öppnas…", 0);
        source = await convertFile(file, ratt);
      }
      phase(lasagent ? "Läsagenten tittar på designen…" : "Delarna tas fram…", 1);
      const described = await describeSvg(source.svg, source.words);
      // Minnet svarar även med AI avstängd: en fil som redan lästs öppnas som förut.
      const svar = await tolkningAv({ name: file.name.slice(0, 80), candidates: described.candidates, image: described.image, annotated: described.annotated, fonts: source.fonts, ratt });
      if (!svar) {
        const reading = tomTolkning(described.candidates);
        setName("");
        setStep({ kind: "peka", file: file.name, read: { described, reading, loaded: reading, club: "", notes: [] } });
        setRun(null);
        return;
      }
      const { roles, colors, styles, texts, club, notes, mark, key, memory, at, model, lessons } = svar;
      const reading = { roles, colors, styles, texts, club };
      const draft = await importSvg(described.svg, file.name, reading);
      phase("Typsnitten mäts mot originalet…", 2);
      const matches = await matchFonts(draft.original.glyphs).catch(() => ({}));
      setStep({ kind: "draft", file: file.name, draft: withMatches(draft, matches), read: { described, reading, loaded: reading, club, notes, mark, meta: { key, memory, at, model, lessons } }, matches });
      setName(draft.template.name);
      finish();
    } catch (e) {
      setStep({ kind: "idle" });
      setRun(null);
      setError(e instanceof Error ? e.message : "Kunde inte läsa filen.");
    }
  };
  const reinterpret = async (reading: Reading) => {
    if ((step.kind !== "draft" && step.kind !== "peka") || !step.read) return;
    const read = { ...step.read, reading };
    // För hand: först när namnet eller märket är utpekat finns en mall att visa.
    if (!read.meta && !arUtpekad(reading)) {
      setError("");
      return setStep({ kind: "peka", file: step.file, read });
    }
    setStep({ ...step, read });
    setError("");
    setRaknar((n) => n + 1);
    try {
      const draft = await importSvg(read.described.svg, step.file, reading);
      const matches = await matchFonts(draft.original.glyphs).catch(() => ({}));
      setStep((s) => ((s.kind === "draft" || s.kind === "peka") && s.read?.reading === reading ? { kind: "draft", file: s.file, read: s.read, draft: withMatches(draft, matches), matches } : s));
      setName((n) => n || draft.template.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte läsa om designen.");
    } finally {
      setRaknar((n) => n - 1);
    }
  };
  /** Det Craft ändrat i tolkningen sparas med filen och blir exempel för agenten; misslyckas det stoppar det inget. */
  const learn = () => {
    if (step.kind !== "draft" || !step.read?.meta || !changed(step.read)) return;
    const { reading, club, notes, meta } = step.read;
    void fetch("/api/v1/newwave/wordmark/read/correct", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: meta.key, reading: { ...reading, club, notes } }) }).catch(() => undefined);
  };
  const finished = (s: DraftStep) => ({ ...s.draft.template, name: name.trim().slice(0, 40) || s.draft.template.name, made: madeOf(s, like, rights ?? new Date().toISOString()) });
  /** Mallen sparas och läggs sedan i varje vald klubbs shop – eller hos alla klubbar – med klubbens namn, märke och färger. */
  const create = async () => {
    if (step.kind !== "draft") return;
    if (!rights) return setError(enkel ? "Bekräfta att ni har rätt att använda designen innan den sparas." : "Bekräfta att ni har rätt att använda designen innan den görs för klubbarna.");
    setBusy(true);
    setError("");
    learn();
    const id = Date.now();
    const total = enkel ? 1 : 1 + (all ? 1 : picked.length);
    const phase = (status: string, done: number) => setRun({ id, status, done, total, complete: false, title: "Designen skapas", doneText: "" });
    let template: SavedTemplate;
    try {
      phase("Designen sparas som mall…", 0);
      template = await onSave(finished(step));
    } catch (e) {
      setRun(null);
      setBusy(false);
      return setError(e instanceof Error ? e.message : "Kunde inte spara designen.");
    }
    if (enkel && onKlar) {
      // Klubbflödet: klubbarna väljs i klubbkollektionen, som öppnas med wordmarket valt.
      setRun({ id, status: "Öppnar klubbkollektionen…", done: 1, total: 1, complete: false, title: "Designen är sparad", doneText: "" });
      return onKlar(template);
    }
    /** Mallen är sparad – det som inte går att tilldela nu görs om i vyn efteråt, så den sparas aldrig två gånger. */
    let missed: string[] = [];
    if (all) {
      phase("Designen tilldelas alla klubbar…", 1);
      const res = await fetch(FEATURED, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: template.id, on: true }) }).catch(() => null);
      if (!res?.ok) missed = ["alla klubbar"];
    } else {
      const queue = [...picked];
      let done = 1;
      await Promise.all(
        Array.from({ length: PUBLISH_AT_ONCE }, async () => {
          for (let c = queue.shift(); c; c = queue.shift()) {
            phase(`Designen görs för ${c.name}…`, done);
            await publishTo(c.id, template.id).catch(() => missed.push(c.name));
            done += 1;
          }
        }),
      );
    }
    const made = all ? "Den visas nu i alla klubbars shoppar." : "Se designen för varje klubb nedanför.";
    const doneText = missed.length ? `Kunde inte göras för ${missed.join(", ")} – försök igen nedanför.` : made;
    setRun({ id, status: "", done: total, total, complete: true, title: missed.length ? "Designen är sparad" : "Designen är skapad", doneText });
    setStep({ kind: "saved", template, clubs: all ? [] : picked });
    setBusy(false);
  };
  // Rätten bekräftas innan filen läses av agenten eller sparas (leverantörssvaret 5.4.1, 5.4.3): en fil som kommer
  // före bekräftelsen väntar och läses när rutan kryssas i.
  const [vantar, setVantar] = useState<File | null>(null);
  const pick = (file: File | undefined) => {
    if (step.kind === "reading" || busy || !file) return;
    if (!rights) {
      setVantar(file);
      setError("Bekräfta att ni har rätt att använda designen, så läses den.");
      return;
    }
    setVantar(null);
    void read(file, rights);
  };
  const bekrafta = (ja: boolean) => {
    const nu = new Date().toISOString();
    setRights(ja ? nu : null);
    if (ja && vantar && step.kind !== "reading" && !busy) {
      const f = vantar;
      setVantar(null);
      setError("");
      void read(f, nu);
    }
  };

  const loader = (
    <AnimatePresence>
      {run ? <AgentLoader key={run.id} title={run.title} stages={[run.status]} done={run.done} total={run.total} complete={run.complete} doneText={run.doneText} place={LOADER_PLACE} /> : null}
    </AnimatePresence>
  );
  if (step.kind === "saved")
    return (
      <div className="flex flex-col gap-[14px]">
        {/* Nästa steg i flödet: plaggen väljs och kollektionen godkänns i klubbkollektionen, med designen och klubbarna förvalda. */}
        <div className="m-stor flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[17px] font-bold">
            Designen är klar{step.clubs.length ? ` för ${step.clubs.length} ${step.clubs.length === 1 ? "klubb" : "klubbar"}` : ""}
          </p>
          <a
            href={`/newwave/craft/klubbkollektion?mall=${encodeURIComponent(step.template.id)}${step.clubs.length ? `&klubbar=${step.clubs.slice(0, 300).map((c) => encodeURIComponent(c.id)).join(",")}` : ""}`}
            className="m-knapp shrink-0 bg-[var(--m-on-ink)] text-[var(--m-ink)]"
          >
            Välj plagg och godkänn
          </a>
        </div>
        <ClubBatch
          template={step.template}
          variant={variant}
          initial={step.clubs}
          onNew={() => {
            setPicked([]);
            setAll(false);
            setStep({ kind: "idle" });
          }}
        />
        {loader}
      </div>
    );

  const files = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  const forHand = (step.kind === "peka" || step.kind === "draft") && step.read && !step.read.meta ? step.read : null;
  const oppen = step.kind === "draft" || step.kind === "peka";
  const bytFil = (
    <label className="m-knapp-tyst m-liten cursor-pointer">
      <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => pick(e.target.files?.[0])} onClick={(e) => (e.currentTarget.value = "")} />
      Välj en annan fil
    </label>
  );
  const sample = [step.kind === "draft" ? step.draft.sample.name : "", step.kind === "draft" ? step.draft.sample.name1 : "", step.kind === "draft" ? step.draft.sample.name2 : ""].filter(Boolean);
  return (
    <div
      className="relative flex flex-col gap-[14px]"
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
        pick(e.dataTransfer.files[0]);
      }}
    >
      {drag ? (
        <div aria-hidden className="pointer-events-none absolute -inset-2 z-20 grid place-items-center rounded-[var(--m-r-xl)] border-2 border-dashed border-[var(--m-ink)] bg-[var(--m-surface)]/85 backdrop-blur-[2px]">
          <span className="text-[16px] font-bold">{oppen ? "Släpp filen för att läsa en ny design" : "Släpp filen så analyseras den"}</span>
        </div>
      ) : null}
      {oppen ? null : (
        <div className="relative">
          <label className={`${enkel ? "m-kort" : "rounded-[var(--m-r)] bg-[var(--m-surface)]"} flex min-h-[220px] cursor-pointer flex-col items-center justify-center gap-2 px-6 py-10 text-center outline-2 -outline-offset-[10px] outline-dashed outline-[var(--m-line-2)] transition-[outline-color,background-color] hover:outline-[var(--m-ink)] ${step.kind === "reading" ? "m-vanta pointer-events-none" : ""}`}>
            <input type="file" accept={ACCEPT} className="sr-only" disabled={step.kind === "reading"} onChange={(e) => pick(e.target.files?.[0])} onClick={(e) => (e.currentTarget.value = "")} />
            <span className="mb-1 grid h-12 w-12 place-items-center rounded-full bg-[var(--m-ink)] text-[var(--m-on-ink)]">
              <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15" />
              </svg>
            </span>
            <span className="text-[17px] font-bold tracking-[-0.02em]">{step.kind === "reading" ? "Designen analyseras…" : "Dra in en fil eller klicka för att välja"}</span>
            <span className="m-dam">SVG, AI, PDF, EPS, PNG eller JPG · max 10 MB</span>
          </label>
          {/* Knappen får inte ligga i etiketten: den står i ytans hörn. */}
          <span className="absolute right-5 top-5 flex">{GUIDE_INFO}</span>
          <label className="mt-3 flex max-w-[72ch] cursor-pointer items-start gap-3 px-1 text-[14px] leading-snug">
            <input type="checkbox" checked={Boolean(rights)} onChange={(e) => bekrafta(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" data-ratt />
            <span>Vi har rätt att använda designen – den är vår egen, beställarens eller klubbens, eller köpt med licens för tryck.{vantar ? ` (${vantar.name} väntar.)` : ""}</span>
          </label>
        </div>
      )}
      {/* Klasserna text-[13.5px] text-[#B42318] står kvar: scripts/wordmark-bench.mjs känner igen felet på dem. */}
      {error && step.kind !== "draft" ? <p className="m-fel text-[13.5px] text-[#B42318]">{error}</p> : null}
      {forHand && (step.kind === "peka" || step.kind === "draft") ? <PekaUt file={step.file} described={forHand.described} reading={forHand.reading} onChange={(r) => void reinterpret(r)} knappar={step.kind === "peka" ? bytFil : null} /> : null}
      {step.kind === "draft" ? (
        <>
          <section className="m-kort m-lista m-upp">
            <div className="m-list-huvud flex-wrap">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                <h3 className="m-rubrik2 min-w-0 truncate">{step.file}</h3>
                {step.read?.meta ? <ReadSource meta={step.read.meta} /> : <span className="m-marke">{step.read ? "Utpekad för hand" : "Namngivna lager"}</span>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {GUIDE_INFO}
                {bytFil}
              </div>
            </div>
            <div className="flex flex-col gap-4 px-6 pb-6">
              {step.read?.meta ? (
                <>
                  <p className="m-dam">
                    {step.read.meta.memory === "corrected" ? "Er rättade tolkning" : "Agentens tolkning"}
                    {step.read.club ? ` · designen är gjord för ${step.read.club}` : ""}
                  </p>
                  {step.read.mark ? (
                    <p className="rounded-[var(--m-r-sm)] bg-[var(--m-orange-bg)] px-4 py-3 text-[14px] leading-snug text-[var(--m-orange)]" data-mark={step.read.mark}>
                      <span className="font-bold">⚠ Agenten känner igen varumärket {step.read.mark}.</span> Det får inte tryckas för andra klubbar utan licens. Använd bara stilen – typsnitt, färger och komposition – och se till att figurer och märken från originalet inte följer med. Klubbmärket byts alltid mot varje klubbs eget.
                    </p>
                  ) : null}
                  {step.read.notes.length ? (
                    <ul className="flex flex-col gap-1 text-[14px] font-semibold text-[var(--m-orange)]">
                      {step.read.notes.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : (
                <p className="m-dam">
                  {step.draft.template.layers.length} lager{sample.length ? ` · ${sample.join(" · ")}` : ""}
                </p>
              )}
              {step.draft.notes.length || dubbelRad(step.draft.template) ? (
                <ul className="flex flex-col gap-1 text-[14px] font-semibold text-[var(--m-orange)]">
                  {step.draft.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                  {dubbelRad(step.draft.template) ? <li data-dubbel-rad>Designen har både sporten och en rad för grundandeåret. Klubbar utan grundandeår får sporten på båda raderna – ta bort den ena delen under {forHand ? "Peka ut namnet" : "Justera tolkningen"}.</li> : null}
                </ul>
              ) : null}
              <div className="grid grid-cols-2 gap-2.5 min-[700px]:grid-cols-5">
                <figure className="min-w-0">
                  <div className={tile("light")}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- originalfilen */}
                    <img src={step.draft.original.image} alt="Originalet" className={IMG} />
                  </div>
                  <figcaption className="mt-1.5 truncate px-0.5 text-[12.5px] font-semibold">Originalet</figcaption>
                </figure>
                {clubs[0] ? <Draft template={step.draft.template} club={{ id: clubs[0].id, name: "Mallen med originalets namn" }} variant="light" original={sampleOf(step.draft, step.read?.club)} against={step.draft.original.image} onLikeness={setLike} /> : null}
                {clubs.map((c) => (
                  <Draft key={c.id} template={step.draft.template} club={c} variant={variant} />
                ))}
              </div>
              <MatchLine draft={step.draft} matches={step.matches} />
              <div className="m-falt max-w-[340px]">
                <label htmlFor="nw-import-namn">Designens namn</label>
                <input id="nw-import-namn" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
              </div>
            </div>
          </section>
          {step.read?.meta ? <Parts read={step.read} onChange={(r) => void reinterpret(r)} /> : null}
          <section className="m-kort m-lista" aria-labelledby={enkel ? undefined : "nw-import-assign"} aria-label={enkel ? "Rätten att använda designen" : undefined}>
            {enkel ? null : (
              <>
                <div className="m-list-huvud">
                  <h3 id="nw-import-assign" className="m-rubrik2">
                    Tilldela klubbar
                  </h3>
                  {all || picked.length ? <span className="m-antal">{all ? "Alla" : picked.length}</span> : null}
                </div>
                <div className="grid gap-5 px-6 pb-6 min-[900px]:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
                  <ClubPicker selected={picked} all={all} onChange={setPicked} onAll={setAll} max={MAX_CLUBS} />
                  <div className="min-w-0">
                    <p className="m-dam">
                      {all
                        ? "Alla klubbar får designen i sin shop – här några av dem."
                        : picked.length
                          ? `${picked.length === 1 ? picked[0].name : `${picked.length} klubbar`}${picked.length > PREVIEWS ? ` – de första ${PREVIEWS} visas` : ""}`
                          : "Ingen klubb vald."}
                    </p>
                    {all || picked.length ? (
                      <div className="mt-3 grid grid-cols-2 gap-2.5 min-[700px]:grid-cols-3 min-[1200px]:grid-cols-4">
                        {(all ? clubs : picked.slice(0, PREVIEWS)).map((c) => (
                          <Draft key={c.id} template={step.draft.template} club={c} variant={variant} />
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </>
            )}
            <div className={`flex flex-col gap-3 px-6 py-5 ${enkel ? "" : "border-t border-[var(--m-line)]"}`}>
              <label className="flex max-w-[72ch] cursor-pointer items-start gap-3 text-[14px] leading-snug">
                <input type="checkbox" checked={Boolean(rights)} onChange={(e) => bekrafta(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" />
                <span>Vi har rätt att använda designen – den är vår egen, beställarens eller klubbens, eller köpt med licens för tryck. Bekräftelsen sparas med designen.</span>
              </label>
              {error ? <p className="m-fel text-[13.5px] text-[#B42318]">{error}</p> : null}
            </div>
          </section>
          <div className="m-kort sticky bottom-4 z-10 flex items-center gap-2 p-2 shadow-[inset_0_0_0_1px_var(--m-line),0_24px_50px_-24px_var(--m-djup)]">
            <button type="button" disabled={busy || raknar > 0} onClick={() => void create()} className="m-knapp">
              {busy ? (
                "Skapar…"
              ) : enkel ? (
                <>
                  <span className="sm:hidden">Spara</span>
                  <span className="hidden sm:inline">Spara och välj plagg</span>
                </>
              ) : all || picked.length ? (
                <>
                  <span className="sm:hidden">Skapa</span>
                  <span className="hidden sm:inline">Skapa liknande design · {all ? "alla klubbar" : `${picked.length} ${picked.length === 1 ? "klubb" : "klubbar"}`}</span>
                </>
              ) : (
                <>
                  <span className="sm:hidden">Spara</span>
                  <span className="hidden sm:inline">Spara designen utan klubbar</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={raknar > 0}
              onClick={() => {
                // Studion sparar designen med bekräftelsen: den måste vara gjord innan, som när designen sparas härifrån.
                if (!rights) return setError("Bekräfta att ni har rätt att använda designen innan den öppnas i designstudion.");
                setError("");
                learn();
                onEdit(finished(step), { image: step.draft.original.image, sample: sampleOf(step.draft, step.read?.club), matches: step.matches });
              }}
              className="m-knapp-tyst"
            >
              <svg viewBox="0 0 24 24" className="fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span className="sm:hidden">Studion</span>
              <span className="hidden sm:inline">Öppna i designstudion</span>
            </button>
            <button type="button" onClick={() => setStep({ kind: "idle" })} aria-label="Avbryt" className="m-rund m-kryss ml-auto sm:hidden">
              <Kryss />
            </button>
            <button type="button" onClick={() => setStep({ kind: "idle" })} className="m-knapp-tyst ml-auto hidden sm:inline-flex">
              Avbryt
            </button>
          </div>
        </>
      ) : null}
      {loader}
    </div>
  );
}

type Publish = "checking" | "idle" | "busy" | "published" | "error";
const PUBLISH_AT_ONCE = 4;
const MAX_CLUBS = 96;
const PREVIEWS = 8;

/** Lägger mallen först bland klubbens favoriter, så att den syns överst i klubbens shop. */
async function publishTo(clubId: string, templateId: string) {
  const res = await fetch(`/api/v1/newwave/wordmark/club/${clubId}`);
  if (!res.ok) throw new Error();
  const { prefs } = (await res.json()) as { prefs: { favorites: string[] } };
  const put = await fetch(`/api/v1/newwave/wordmark/club/${clubId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ favorites: [templateId, ...prefs.favorites.filter((f) => f !== templateId)].slice(0, 12) }),
  });
  if (!put.ok) throw new Error(((await put.json().catch(() => ({}))) as { error?: string }).error ?? "Kunde inte publicera.");
  const saved = (await put.json()) as { prefs: { favorites: string[] } };
  if (!saved.prefs.favorites.includes(templateId)) throw new Error();
}

const FEATURED = "/api/v1/newwave/wordmark/featured";
const CHECK = "/api/v1/newwave/wordmark/check";
const SAMPLE = 200;

async function checkClubs(body: { template: string; clubs?: string[]; sample?: number; variant: WordmarkVariant }) {
  const res = await fetch(CHECK, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, variant: body.variant === "dark" ? "dark" : "light" }) });
  if (!res.ok) throw new Error();
  return ((await res.json()) as { checked: ClubCheck[] }).checked;
}

/** Kontrollerna för klubbarna och om designen redan ligger i varje klubbs shop. */
function follow(template: string, variant: WordmarkVariant, list: LabClub[], onNotes: (n: Record<string, Note[]>) => void, onState: (id: string, s: Publish) => void) {
  checkClubs({ template, clubs: list.map((c) => c.id), variant })
    .then((checked) => onNotes(Object.fromEntries(checked.map((c) => [c.id, c.notes]))))
    .catch(() => undefined);
  for (const c of list) {
    onState(c.id, "checking");
    fetch(`/api/v1/newwave/wordmark/club/${c.id}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ prefs: { favorites: string[] } }>) : null))
      .then((d) => onState(c.id, d?.prefs.favorites.includes(template) ? "published" : "idle"))
      .catch(() => onState(c.id, "idle"));
  }
}

/** Kontrollen av designen för de största klubbarna, innan den går till alla. */
function SampleCheck({ checked }: { checked: ClubCheck[] | null | "error" }) {
  if (checked === null) return <p className="m-dam">Kontrollerar designen för de {SAMPLE} största klubbarna…</p>;
  if (checked === "error") return <p className="m-dam">Kontrollen kunde inte köras just nu.</p>;
  const sum = summera(checked);
  const { flagged } = sum;
  return (
    <div className="text-[13.5px] leading-snug">
      <p className={`font-semibold ${flagged.length ? "text-[var(--m-orange)]" : "text-[var(--m-gron)]"}`}>
        {flagged.length ? "⚠ " : "✓ "}Kontrollerad för de {checked.length} största klubbarna:{" "}
        {kontrollDelar(sum).join(", ") || "alla ser bra ut"}.
      </p>
      {flagged.length ? (
        <details className="m-dam mt-1.5">
          <summary className="m-lank cursor-pointer">Visa klubbarna</summary>
          <ul className="mt-1.5 flex flex-col gap-0.5">
            {flagged.slice(0, 30).map((c) => (
              <li key={c.id}>
                <span className="font-semibold text-[var(--m-ink)]">{c.name}</span> – {worthSeeing(c.notes)[0]?.text}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/**
 * Designen för alla klubbar på en gång, eller för varje vald klubb med klubbens namn, märke och färger – tryckfiler och
 * publicering i klubbens shop per klubb.
 */
export function ClubBatch({ template, variant, onNew, newLabel = "Ladda upp en ny design", initial = [] }: { template: SavedTemplate; variant: WordmarkVariant; onNew: () => void; newLabel?: string; initial?: LabClub[] }) {
  const [clubs, setClubs] = useState<LabClub[]>(initial);
  /** Klubbarna designen redan skapats för när vyn öppnas. */
  const [first] = useState(initial);
  const [state, setState] = useState<Record<string, Publish>>({});
  const [everyone, setEveryone] = useState<Publish>("checking");
  const [detail, setDetail] = useState<LabClub | null>(null);
  const [problem, setProblem] = useState("");
  const [notes, setNotes] = useState<Record<string, Note[]>>({});
  const [sample, setSample] = useState<ClubCheck[] | null | "error">(null);
  const spec = { template: template.id, icon: true, ornament: true };
  const mark = (id: string, s: Publish) => setState((m) => ({ ...m, [id]: s }));

  useEffect(() => {
    let live = true;
    fetch(FEATURED)
      .then((r) => (r.ok ? (r.json() as Promise<{ ids: string[] }>) : null))
      .then((d) => live && setEveryone(d?.ids.includes(template.id) ? "published" : "idle"))
      .catch(() => live && setEveryone("idle"));
    checkClubs({ template: template.id, sample: SAMPLE, variant })
      .then((c) => live && setSample(c))
      .catch(() => live && setSample("error"));
    if (first.length)
      follow(
        template.id,
        variant,
        first,
        (n) => live && setNotes((m) => ({ ...m, ...n })),
        (id, s) => live && setState((m) => ({ ...m, [id]: s })),
      );
    return () => {
      live = false;
    };
  }, [template.id, variant, first]);
  const assignAll = async (on: boolean) => {
    setEveryone("busy");
    setProblem("");
    try {
      const res = await fetch(FEATURED, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: template.id, on }) });
      const data = (await res.json().catch(() => ({}))) as { ids?: string[]; error?: string };
      if (!res.ok || !data.ids) throw new Error(data.error ?? "Kunde inte tilldela designen.");
      setEveryone(data.ids.includes(template.id) ? "published" : "idle");
    } catch (e) {
      setEveryone(on ? "error" : "published");
      setProblem(e instanceof Error ? e.message : "Kunde inte tilldela designen.");
    }
  };

  const add = (list: LabClub[]) => {
    const fresh = list.filter((c) => !clubs.some((x) => x.id === c.id)).slice(0, Math.max(0, MAX_CLUBS - clubs.length));
    if (!fresh.length) return;
    setClubs((cur) => [...cur, ...fresh]);
    follow(template.id, variant, fresh, (n) => setNotes((m) => ({ ...m, ...n })), mark);
  };
  const toggle = (c: LabClub) => (clubs.some((x) => x.id === c.id) ? setClubs((cur) => cur.filter((x) => x.id !== c.id)) : add([c]));
  const publish = async (c: LabClub) => {
    mark(c.id, "busy");
    try {
      await publishTo(c.id, template.id);
      mark(c.id, "published");
    } catch (e) {
      mark(c.id, "error");
      setProblem(e instanceof Error && e.message ? e.message : "Kunde inte publicera.");
    }
  };
  const waiting = clubs.filter((c) => state[c.id] === "idle" || state[c.id] === "error");
  const publishAll = async () => {
    const queue = [...waiting];
    await Promise.all(Array.from({ length: PUBLISH_AT_ONCE }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) await publish(c);
    }));
  };
  const done = clubs.filter((c) => state[c.id] === "published").length;
  const review = clubs.filter((c) => notes[c.id]?.some((n) => n.level === "varning")).length;
  const made = first.filter((c) => state[c.id] !== "idle" && state[c.id] !== "error").length;
  const headline = made ? `skapad för ${made} ${made === 1 ? "klubb" : "klubbar"}` : everyone === "published" ? "skapad för alla klubbar" : "sparad";

  return (
    <div className="flex flex-col gap-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <p className="text-[15px]">
          <span className="font-bold">”{template.name}” är {headline}.</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {template.made ? (
            <Ruta knapp={{ label: "Så gjordes designen", className: "m-knapp-tyst m-liten" }} titel="Så gjordes designen">
              <Provenance made={template.made} />
            </Ruta>
          ) : null}
          <button type="button" onClick={onNew} className="m-knapp-tyst m-liten">
            {newLabel}
          </button>
        </div>
      </div>
      <div className="m-kort flex flex-wrap items-center justify-between gap-4 px-6 py-5">
        <div className="min-w-0">
          <p className="m-rubrik2">{everyone === "published" ? "✓ Tilldelad alla klubbar" : "Alla klubbar"}</p>
          <div className="mt-2">
            <SampleCheck checked={sample} />
          </div>
        </div>
        {everyone === "published" ? (
          <button key="off" type="button" onClick={() => void assignAll(false)} className="m-knapp-tyst m-liten">
            Ta bort från alla
          </button>
        ) : (
          <button key="on" type="button" disabled={everyone === "busy" || everyone === "checking"} onClick={() => void assignAll(true)} className="m-knapp m-liten">
            {everyone === "busy" ? "Tilldelar…" : "Tilldela alla klubbar"}
          </button>
        )}
      </div>
      {problem ? <p className="m-fel px-1">{problem}</p> : null}
      <WordmarkClubs selected={clubs} onToggle={toggle} onPickAll={add} title="Eller välj vissa klubbar" />
      {clubs.length ? (
        <section className="flex flex-col gap-[14px]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <p className="m-dam">
              {clubs.length} {clubs.length === 1 ? "klubb" : "klubbar"} av högst {MAX_CLUBS} · {done} publicerade i sin shop
              {review ? <span className="font-semibold text-[var(--m-orange)]"> · {review} att se över</span> : null}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setClubs([])} className="m-knapp-tyst m-liten">
                Rensa
              </button>
              <button type="button" disabled={!waiting.length} onClick={() => void publishAll()} className="m-knapp m-liten">
                Publicera {waiting.length ? `${waiting.length} ` : ""}i klubbarnas shoppar
              </button>
            </div>
          </div>
          <ul className="grid grid-cols-2 gap-[14px] min-[700px]:grid-cols-3 min-[1100px]:grid-cols-4">
            {clubs.map((c) => {
              const s = state[c.id] ?? "checking";
              return (
                <li key={c.id} className="m-kort flex min-w-0 flex-col gap-1.5 p-3">
                  <button type="button" onClick={() => setDetail(c)} aria-label={`${template.name} för ${c.name}: tryckfiler, pris och digitalt`} className={`${tile(variant)} w-full`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- ritas per klubb */}
                    <img src={wordmarkUrlNu(spec, c.id, variant, 480)} alt={`${template.name} för ${c.name}`} loading="lazy" className={IMG} />
                  </button>
                  <p className="truncate px-0.5 text-[13.5px] font-bold">{c.name}</p>
                  {worthSeeing(notes[c.id] ?? []).map((n) => (
                    <p key={n.text} className={`px-0.5 text-[12px] leading-snug ${n.level === "varning" ? "font-semibold text-[var(--m-orange)]" : "text-[var(--m-muted)]"}`}>
                      {n.level === "varning" ? "⚠ " : "✓ "}
                      {n.text}
                    </p>
                  ))}
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 px-0.5 pt-1 text-[13px]">
                    <button type="button" onClick={() => setDetail(c)} className="m-lank text-[13px] text-[var(--m-muted)]">
                      Tryckfiler
                    </button>
                    {s === "published" ? (
                      <Konceptlank href={`/newwave/klubbar/${c.id}/butik`} className="m-marke m-gron no-underline">
                        ✓ I shoppen ↗
                      </Konceptlank>
                    ) : (
                      <button type="button" disabled={s === "busy" || s === "checking"} onClick={() => void publish(c)} className={`m-lank text-[13px] ${s === "error" ? "text-[var(--m-danger)]" : ""}`}>
                        {s === "busy" ? "Publicerar…" : s === "checking" ? "…" : s === "error" ? "Försök igen" : "Publicera"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {detail ? <WordmarkDetail spec={spec} name={template.name} club={detail} onClose={() => setDetail(null)} /> : null}
    </div>
  );
}
