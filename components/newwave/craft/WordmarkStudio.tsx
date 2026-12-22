"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Kryss, Ruta } from "@/components/newwave/mall/Ruta";
import { FONT_ROLE_LABEL, FONT_ROLES, FONTS } from "@/lib/newwave/wordmark/fonts";
import { COLOR_SLOTS, type ColorSlot, SHAPES, type ShapeKind, TEXT_SLOTS, type TemplateInput, type TextSlot } from "@/lib/newwave/wordmark/schema";
import type { MatchOption } from "@/lib/newwave/wordmark/match";
import type { ClubCheck, Note } from "@/lib/newwave/wordmark/render";
import type { WordmarkVariant } from "@/lib/newwave/wordmark/spec";
import { likeness } from "@/lib/newwave/wordmark/likeness";
import { ClubBatch, type FromImport, iconBoxes, matchPatch, type SavedTemplate } from "./DesignImport";
import { kontrollDelar, summera, worthSeeing } from "./kontroll";
import { Provenance } from "./Provenance";
import type { LabClub } from "./WordmarkLab";

type LayerIn = TemplateInput["layers"][number];
type TextIn = Extract<LayerIn, { kind: "text" }>;
type ShapeIn = Extract<LayerIn, { kind: "shape" }>;
type ArtIn = Extract<LayerIn, { kind: "art" }>;
type BoxIn = LayerIn["box"];
type Palette = Record<ColorSlot, string>;

const SLOT_LABEL: Record<TextSlot, string> = {
  name: "Hela namnet",
  name1: "Namnets första del",
  name2: "Namnets andra del",
  tagline: "Rad (Sedan 1904)",
  monogram: "Förkortning",
  sport: "Sport eller lag",
  est: "”Est.”",
  year: "Grundandeår",
  player: "Spelarnamn",
  number: "Nummer",
  jubilee: "Jubileum (100 år)",
  span: "Jubileumsår (1926–2026)",
};
const COLOR_LABEL: Record<ColorSlot, string> = { primary: "Huvudfärg", secondary: "Andrafärg", ink: "Svart eller vitt", paper: "Plaggets färg", on: "Mot huvudfärgen" };
const SHAPE_LABEL: Record<ShapeKind, string> = {
  checker: "Rutor",
  stripes: "Ränder",
  stars: "Stjärnor",
  rule: "Linje",
  diamond: "Romb",
  banner: "Banderoll",
  ring: "Ring",
  disc: "Cirkel",
  swash: "Svep",
  shield: "Sköld",
  pill: "Kapsel",
  plate: "Platta",
  laurel: "Lagerkrans",
  burst: "Strålar",
  pennant: "Vimpel",
  tail: "Svans",
  bars: "Staplar",
};
const SQUARE = new Set<ShapeKind>(["diamond", "ring", "disc", "shield", "laurel", "burst"]);
const COUNTED = new Set<ShapeKind>(["checker", "stripes", "stars", "bars"]);
const CASES = [
  { value: "upper", label: "AA", title: "VERSALER" },
  { value: "asis", label: "Aa", title: "Som namnet" },
  { value: "lower", label: "aa", title: "gemener" },
] as const;
const ALIGNS = [
  { value: "left", label: <Icon d="M4 6h16M4 12h10M4 18h13" />, title: "Vänster" },
  { value: "center", label: <Icon d="M4 6h16M7 12h10M5.5 18h13" />, title: "Mitten" },
  { value: "right", label: <Icon d="M4 6h16M10 12h10M7 18h13" />, title: "Höger" },
] as const;
const MAX_LAYERS = 40;
const HISTORY = 50;
/** Hur nära en kant ska vara en linje, i bildpunkter på skärmen, för att fästa vid den. */
const SNAP_PX = 6;
const MIN_BOX = 12;
const [ZOOM_MIN, ZOOM_MAX] = [0.1, 8];
/** Luften runt duken i arbetsytan, i bildpunkter. */
const PAD = 56;
const BLUE = "#0A84FF";
const PREVIEW = "/api/v1/newwave/wordmark/preview";
const CHECK = "/api/v1/newwave/wordmark/check";
const JSON_HEADERS = { "Content-Type": "application/json" };
/** Så många av de största klubbarna kontrollen ritar designen för, och så många klubbar som visas under duken. */
const KONTROLL_KLUBBAR = 200;
const UNDER_DUKEN = 4;
/** Klubbvalet som ritar mallen med originalets egna texter och färger. */
const ORIGINAL = "__original";
/** Det som ritas – inte namnet eller hur mallen kom till – för att se om designen ändrats för hand. */
const drawing = (t: TemplateInput) => JSON.stringify([t.height, t.layers]);

/** Handtagen runt en markerad del: väderstrecken som de flyttar. */
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type Handle = (typeof HANDLES)[number];
const CURSOR: Record<Handle, string> = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };
type Tool = "move" | "text" | "shape" | "icon";
type Guides = { x: number[]; y: number[] };
const NO_GUIDES: Guides = { x: [], y: [] };
const TOOL_KEY: Record<string, Tool> = { v: "move", t: "text", u: "shape", m: "icon" };
/** Kortkommandona, bakom knappen med tangentbordet i studions rad. */
const KORTKOMMANDON = [
  ["V", "Markera och flytta"],
  ["T", "Text"],
  ["U", "Form"],
  ["M", "Klubbens märke"],
  ["Pilar", "Flytta, med Skift tio steg"],
  ["Alt + dra", "Kopiera"],
  ["⌘D", "Duplicera"],
  ["⌘Z", "Ångra, med Skift gör om"],
  ["[ och ]", "Byt ordning"],
  ["Mellanslag + dra", "Flytta vyn"],
  ["⌘ + rullning", "Zooma"],
  ["⌘0", "Anpassa"],
  ["⌘ medan man drar", "Utan fästning"],
] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));
const layerLabel = (l: LayerIn) => (l.kind === "text" ? SLOT_LABEL[l.slot] : l.kind === "shape" ? SHAPE_LABEL[l.shape] : l.kind === "icon" ? "Klubbens märke" : "Grafik från filen");
const artSlots = (l: ArtIn) => COLOR_SLOTS.filter((c) => l.svg.includes(`{${c}}`));
const outlineOf = (l: TextIn) => (Array.isArray(l.outline) ? l.outline[0] : l.outline);
function Icon({ d, children, size = 16 }: { d?: string; children?: ReactNode; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="fill-none stroke-current" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d ? <path d={d} /> : children}
    </svg>
  );
}
const KIND_ICON: Record<LayerIn["kind"], ReactNode> = {
  text: <Icon d="M5 7V5h14v2M12 5v14M9.5 19h5" size={14} />,
  shape: (
    <Icon size={14}>
      <rect x="3.5" y="3.5" width="10.5" height="10.5" rx="1.5" />
      <circle cx="15.5" cy="15.5" r="5" />
    </Icon>
  ),
  icon: <Icon d="M12 3.5 19 6v5.2c0 4.3-2.8 7.5-7 9.3-4.2-1.8-7-5-7-9.300V6Z" size={14} />,
  art: <Icon d="M12 20h8M16.5 4.500a2 2 0 0 1 2.9 2.900L8 18.800l-4 1 1-4Z" size={14} />,
};

/** En knapp med bara en ikon, som verktygsradens och panelernas. */
function IconButton({ label, onClick, disabled, pressed, children, danger }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; children: ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] transition-colors hover:bg-[var(--m-hov)] disabled:pointer-events-none disabled:opacity-30 aria-pressed:bg-[var(--m-ink)] aria-pressed:text-[var(--m-on-ink)] ${danger ? "text-[var(--m-danger)]" : "text-[var(--m-ink)]"}`}
    >
      {children}
    </button>
  );
}

/** Rubriken över en panel, som i ett bildprogram. */
function PanelTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--m-line)] px-3.5">
      <h3 className="m-oga-utan flex min-w-0 items-center gap-2 overflow-hidden">{children}</h3>
      {right}
    </div>
  );
}

/** En rad i egenskaperna: namnet till vänster, reglaget till höger. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[78px_minmax(0,1fr)] items-center gap-2">
      <span className="truncate text-[12.5px] text-[var(--m-muted)]">{label}</span>
      <div className="flex min-w-0 items-center gap-1.5">{children}</div>
    </div>
  );
}

/**
 * Ett sifferfält med sin bokstav framför (X, Y, B, H). Medan man skriver står det man skrivit kvar, och värdet hålls
 * inom gränserna; pil upp och ned stegar ett, med Skift tio. Ett ångra-steg sparas vid första ändringen efter att
 * fältet fått fokus.
 */
function Num({ label, aria, value, min, max, unit, onStart, onChange }: { label?: string; aria: string; value: number; min: number; max: number; unit?: string; onStart: () => void; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const touched = useRef(false);
  const set = (v: number) => {
    if (!Number.isFinite(v)) return;
    if (!touched.current) onStart();
    touched.current = true;
    onChange(Math.min(max, Math.max(min, Math.round(v))));
  };
  return (
    <label className="flex h-8 min-w-0 flex-1 items-center gap-1 rounded-[8px] bg-[var(--m-falt)] px-2 text-[12.5px] shadow-[inset_0_0_0_1px_var(--m-line)] focus-within:shadow-[inset_0_0_0_2px_var(--m-accent)]">
      {label ? <span className="shrink-0 font-[family-name:var(--m-mono)] text-[11px] text-[var(--m-muted)]">{label}</span> : null}
      <input
        type="number"
        inputMode="numeric"
        value={text ?? String(value)}
        min={min}
        max={max}
        aria-label={aria}
        onFocus={(e) => {
          touched.current = false;
          e.currentTarget.select();
        }}
        onBlur={() => setText(null)}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim() !== "") set(Number(e.target.value));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (!e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
          e.preventDefault();
          setText(null);
          set(value + (e.key === "ArrowUp" ? 10 : -10));
        }}
        className="w-full min-w-0 bg-transparent text-right tabular-nums text-[var(--m-ink)] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      {unit ? <span className="shrink-0 text-[var(--m-muted)]">{unit}</span> : null}
    </label>
  );
}

/** Ett reglage med sin siffra bredvid. Ångra-steget sparas när man tar tag i reglaget, inte för varje steg medan man drar. */
function Slide({ label, value, min, max, unit, onStart, onChange }: { label: string; value: number; min: number; max: number; unit?: string; onStart: () => void; onChange: (v: number) => void }) {
  return (
    <Row label={label}>
      <input type="range" min={min} max={max} value={value} aria-label={label} onPointerDown={onStart} onKeyDown={(e) => !e.repeat && onStart()} onChange={(e) => onChange(Number(e.target.value))} className="h-8 min-w-0 flex-1 accent-[var(--m-ink)]" />
      <span className="w-[58px] shrink-0">
        <Num aria={`${label}, siffra`} value={value} min={min} max={max} unit={unit} onStart={onStart} onChange={onChange} />
      </span>
    </Row>
  );
}

function Swatches({ value, palette, onChange, none, label }: { value: ColorSlot | null; palette: Palette | null; onChange: (c: ColorSlot | null) => void; none?: boolean; label: string }) {
  const ring = (on: boolean) => (on ? "ring-2 ring-[var(--m-ink)] ring-offset-2" : "");
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={label}>
      {none ? (
        <button type="button" role="radio" aria-checked={value === null} aria-label="Ingen" title="Ingen" onClick={() => onChange(null)} className={`grid h-[22px] w-[22px] place-items-center rounded-full border border-[var(--m-line-2)] bg-[var(--m-surface)] text-[11px] text-[var(--m-muted)] ${ring(value === null)}`}>
          ∅
        </button>
      ) : null}
      {COLOR_SLOTS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={COLOR_LABEL[c]} title={COLOR_LABEL[c]} onClick={() => onChange(c)} className={`h-[22px] w-[22px] rounded-full border border-black/15 ${ring(value === c)}`} style={{ background: palette?.[c] ?? "#DDD" }} />
      ))}
    </div>
  );
}

function Segments<T extends string>({ value, options, onChange, label }: { value: T; options: readonly { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex h-8 flex-1 rounded-[8px] bg-[var(--m-falt)] p-0.5 shadow-[inset_0_0_0_1px_var(--m-line)]" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" title={o.title} aria-label={o.title} aria-pressed={value === o.value} onClick={() => onChange(o.value)} className="grid flex-1 place-items-center rounded-[6px] text-[12px] text-[var(--m-muted)] aria-pressed:bg-[var(--m-surface)] aria-pressed:font-semibold aria-pressed:text-[var(--m-ink)] aria-pressed:shadow-[inset_0_0_0_1px_var(--m-line)]">
          {o.label}
        </button>
      ))}
    </div>
  );
}

const SELECT = "m-pil h-8 w-full min-w-0 rounded-[8px] border-0 bg-[var(--m-falt)] px-2 text-[12.5px] text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line)] outline-none focus:shadow-[inset_0_0_0_2px_var(--m-accent)]";

/**
 * Designstudion: en arbetsyta som i ett bildprogram. Verktygen står till vänster, duken i mitten, egenskaperna och
 * lagren till höger. Delarna dras på plats och ändrar storlek i handtagen; förhandsvisningen ritas av servern med en
 * riktig klubb. Spara gör en ny design som sedan tilldelas klubbar.
 */
export function WordmarkStudio({
  initial,
  clubs,
  from,
  onSave,
  onClose,
  onKlar,
}: {
  initial: TemplateInput;
  clubs: LabClub[];
  from?: FromImport;
  onSave: (t: TemplateInput) => Promise<SavedTemplate>;
  onClose: () => void;
  /** Klubbflödet: efter Spara tar `onKlar` vid (klubbkollektionen öppnas) i stället för vyn där klubbar tilldelas. */
  onKlar?: (t: SavedTemplate) => void;
}) {
  const [t, setT] = useState<TemplateInput>(() => ({ ...initial, source: undefined, hidden: undefined, small: undefined }));
  const [drawnAtStart] = useState(() => drawing(initial));
  const [past, setPast] = useState<TemplateInput[]>([]);
  const [future, setFuture] = useState<TemplateInput[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [club, setClub] = useState(from ? ORIGINAL : (clubs[0]?.id ?? ""));
  const [ghost, setGhost] = useState(false);
  const [originalHeight] = useState(initial.height);
  const [variant, setVariant] = useState<WordmarkVariant>("light");
  const [shot, setShot] = useState<{ url: string; palette: Palette; text: Palette; notes: Note[] } | null>(null);
  const [broken, setBroken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<SavedTemplate | null>(null);
  const [like, setLike] = useState<number | null>(null);
  const [tool, setTool] = useState<Tool>("move");
  const [shape, setShape] = useState<ShapeKind>("banner");
  const [shapes, setShapes] = useState(false);
  /** Zoomen: "fit" anpassar duken till ytan, annars bildpunkter per enhet på duken (1 = 100 %). */
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [space, setSpace] = useState({ w: 0, h: 0 });
  const [guides, setGuides] = useState<Guides>(NO_GUIDES);
  const [dragging, setDragging] = useState<"move" | "size" | null>(null);
  const [draft, setDraft] = useState<BoxIn | null>(null);
  const [hand, setHand] = useState(false);
  const [over, setOver] = useState<{ row: number; after: boolean } | null>(null);
  /** Samma design för några klubbar under duken (kort, mellanlångt och långt namn), som bildadresser per klubb. */
  const [strip, setStrip] = useState<Record<string, string>>({});
  /** Kontrollen av designen för de största klubbarna: null medan den första körs. */
  const [koll, setKoll] = useState<ClubCheck[] | "fel" | null>(null);
  const [kollOppen, setKollOppen] = useState(false);
  /** Klubbar som lagts till i listan härifrån, för att se en klubb som kontrollen pekat ut. */
  const [extra, setExtra] = useState<LabClub[]>([]);
  const stripUrls = useRef<string[]>([]);
  const view = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  const anchor = useRef<{ ux: number; uy: number; px: number; py: number } | null>(null);
  const rows = useRef<HTMLUListElement>(null);
  const skipClick = useRef(false);
  // Namnet ritas inte: en ändring av det ska inte rita om bilden.
  const key = JSON.stringify({ ...t, name: "Design" });

  const fit = space.w && space.h ? Math.max(ZOOM_MIN, Math.min((space.w - 2 * PAD) / 1000, (space.h - 2 * PAD) / t.height)) : 0.6;
  const scale = zoom === "fit" ? fit : zoom;

  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(PREVIEW, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ template: JSON.parse(key), club: club === ORIGINAL ? (clubs[0]?.id ?? "") : club, variant, canvas: true, ...(club === ORIGINAL && from ? { original: from.sample } : {}) }), signal: ctrl.signal });
        if (!r.ok) throw new Error();
        const palette = JSON.parse(r.headers.get("X-Nw-Palette") ?? "null") as Palette;
        const text = JSON.parse(r.headers.get("X-Nw-Text-Palette") ?? "null") as Palette;
        const notes = JSON.parse(decodeURIComponent(r.headers.get("X-Nw-Notes") ?? "%5B%5D")) as Note[];
        const url = URL.createObjectURL(await r.blob());
        if (shown.current) URL.revokeObjectURL(shown.current);
        shown.current = url;
        setShot({ url, palette, text, notes });
        setBroken(false);
      } catch {
        if (!ctrl.signal.aborted) setBroken(true);
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key, club, variant, from, clubs]);
  // Remsan under duken: designen för några klubbar med olika långa namn, beskuren till sitt innehåll – så syns också
  // det som hamnar utanför duken för ett kort eller långt namn. Ritas om en stund efter senaste ändringen.
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const template = JSON.parse(key);
        const urls = await Promise.all(
          clubs.slice(0, UNDER_DUKEN).map(async (c) => {
            const r = await fetch(PREVIEW, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ template, club: c.id, variant }), signal: ctrl.signal });
            if (!r.ok) throw new Error();
            return [c.id, URL.createObjectURL(await r.blob())] as const;
          }),
        );
        if (ctrl.signal.aborted) return urls.forEach(([, u]) => URL.revokeObjectURL(u));
        const gamla = stripUrls.current;
        stripUrls.current = urls.map(([, u]) => u);
        setStrip(Object.fromEntries(urls));
        // De gamla bilderna släpps när de nya har ritats.
        setTimeout(() => gamla.forEach((u) => URL.revokeObjectURL(u)), 1000);
      } catch {
        /* Remsan står kvar som den var; duken visar felet. */
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key, variant, clubs]);
  // Kontrollen: designen ritas för de största klubbarna, utan AI, och det som blir för litet eller dubbelt räknas.
  // Den körs om när ändringarna har stannat av; under tiden står förra resultatet kvar.
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(CHECK, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ template: JSON.parse(key), sample: KONTROLL_KLUBBAR, variant }), signal: ctrl.signal });
        if (!r.ok) throw new Error();
        const { checked } = (await r.json()) as { checked: ClubCheck[] };
        if (!ctrl.signal.aborted) setKoll(checked);
      } catch {
        if (!ctrl.signal.aborted) setKoll("fel");
      }
    }, 1500);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key, variant]);
  const comparing = Boolean(from) && club === ORIGINAL && variant === "light";
  useEffect(() => {
    if (!comparing || !from || !shot) return;
    let live = true;
    const drawn = JSON.parse(key) as TemplateInput;
    likeness(from.image, shot.url, { height: drawn.height, originalHeight, skip: iconBoxes(drawn) })
      .then((n) => live && setLike(n))
      .catch(() => live && setLike(null));
    return () => {
      live = false;
    };
    // Mäts när en ny bild kommit – inte för varje ändring som ännu inte ritats.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot, comparing]);
  useEffect(
    () => () => {
      if (shown.current) URL.revokeObjectURL(shown.current);
      stripUrls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );
  // Arbetsytans mått, för att kunna anpassa duken till den.
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSpace({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [saved]);
  // Efter en zoom ligger samma punkt på duken kvar under pekaren.
  useLayoutEffect(() => {
    const [a, el, c] = [anchor.current, view.current, canvas.current];
    anchor.current = null;
    if (!a || !el || !c) return;
    const [r, v] = [c.getBoundingClientRect(), el.getBoundingClientRect()];
    el.scrollLeft += r.left - v.left + a.ux * scale - a.px;
    el.scrollTop += r.top - v.top + a.uy * scale - a.py;
  }, [scale]);

  const zoomTo = (next: number, cx?: number, cy?: number) => {
    const [el, c] = [view.current, canvas.current];
    if (!el || !c) return;
    const [r, v] = [c.getBoundingClientRect(), el.getBoundingClientRect()];
    const [px, py] = [cx ?? v.left + v.width / 2, cy ?? v.top + v.height / 2];
    anchor.current = { ux: (px - r.left) / scale, uy: (py - r.top) / scale, px: px - v.left, py: py - v.top };
    setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)));
  };
  // Nyp eller ⌘ + rullning zoomar mot pekaren; lyssnaren får inte vara passiv, för sidan ska inte zooma samtidigt.
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomTo(scale * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });

  const remember = (snapshot = t) => {
    setPast((p) => [...p.slice(1 - HISTORY), snapshot]);
    setFuture([]);
  };
  const change = (next: TemplateInput, record = true) => {
    if (record) remember();
    setT(next);
  };
  /** Ett steg bakåt eller framåt: det senaste i den ena högen blir designen, och designen läggs i den andra. */
  const step = (src: TemplateInput[], setSrc: (l: TemplateInput[]) => void, dst: TemplateInput[], setDst: (l: TemplateInput[]) => void) => {
    const next = src.at(-1);
    if (!next) return;
    setSrc(src.slice(0, -1));
    setDst([...dst.slice(1 - HISTORY), t]);
    setT(next);
    if (sel !== null && sel >= next.layers.length) setSel(null);
  };
  const undo = () => step(past, setPast, future, setFuture);
  const redo = () => step(future, setFuture, past, setPast);
  const setLayer = (i: number, patch: Partial<LayerIn>, record = true) => change({ ...t, layers: t.layers.map((l, j) => (j === i ? ({ ...l, ...patch } as LayerIn) : l)) }, record);
  const setBox = (i: number, patch: Partial<BoxIn>) => setLayer(i, { box: { ...t.layers[i].box, ...patch } }, false);
  const full = t.layers.length >= MAX_LAYERS;
  const addLayer = (l: LayerIn) => {
    if (full) return;
    change({ ...t, layers: [...t.layers, l] });
    setSel(t.layers.length);
  };
  const removeLayer = (i: number) => {
    if (t.layers.length <= 1) return;
    change({ ...t, layers: t.layers.filter((_, j) => j !== i) });
    setSel(null);
  };
  const duplicate = (i: number) => {
    if (full) return;
    const l = t.layers[i];
    const copy = { ...l, box: { ...l.box, x: clamp(l.box.x + 24, -200, 1200), y: clamp(l.box.y + 24, -200, 3000) } } as LayerIn;
    change({ ...t, layers: [...t.layers.slice(0, i + 1), copy, ...t.layers.slice(i + 1)] });
    setSel(i + 1);
  };
  /** Flyttar ett lager till en ny plats i ordningen (0 = underst). */
  const reorder = (i: number, to: number) => {
    const at = Math.min(t.layers.length - 1, Math.max(0, to));
    if (at === i) return;
    const layers = t.layers.filter((_, j) => j !== i);
    layers.splice(at, 0, t.layers[i]);
    change({ ...t, layers });
    setSel(at);
  };
  const nudge = (i: number, dx: number, dy: number, record: boolean) => {
    const b = t.layers[i].box;
    setLayer(i, { box: { ...b, x: clamp(b.x + dx, -200, 1200), y: clamp(b.y + dy, -200, 3000) } }, record);
  };
  const hasIcon = t.layers.some((l) => l.kind === "icon");
  const pick = (next: Tool) => {
    setShapes(false);
    setTool(next !== "move" && (full || (next === "icon" && hasIcon)) ? "move" : next);
  };

  /** Dra en del (flytta) eller ett av dess handtag (ändra storlek). Kanterna fäster vid dukens mitt och kanter och vid de andra delarna. */
  const grab = (e: React.PointerEvent, i: number, mode: "move" | Handle) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setSel(i);
    const start = { x: e.clientX, y: e.clientY, box: { ...t.layers[i].box }, t };
    const fixed = t.layers[i].kind === "icon" || t.layers[i].kind === "art";
    const others = t.layers.filter((_, j) => j !== i).map((l) => l.box);
    const xs = [0, 500, 1000, ...others.flatMap((b) => [b.x, b.x + b.w / 2, b.x + b.w])];
    const ys = [0, t.height / 2, t.height, ...others.flatMap((b) => [b.y, b.y + b.h / 2, b.y + b.h])];
    const reach = SNAP_PX / scale;
    /** Linjen närmast någon av kanterna, inom räckhåll: hur långt det är dit och var den ligger. */
    const snap = (edges: number[], lines: number[]) => {
      let best: { d: number; at: number } | null = null;
      for (const edge of edges) for (const line of lines) if (Math.abs(line - edge) <= reach && (!best || Math.abs(line - edge) < Math.abs(best.d))) best = { d: line - edge, at: line };
      return best;
    };
    // Alt + dra gör en kopia och flyttar den, som i ett bildprogram.
    const copy = mode === "move" && e.altKey && !full;
    let [idx, moved] = [i, false];
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 3) return;
      if (!moved) {
        remember(start.t);
        if (copy) {
          setT((cur) => ({ ...cur, layers: [...cur.layers.slice(0, i + 1), cur.layers[i], ...cur.layers.slice(i + 1)] }));
          idx = i + 1;
          setSel(idx);
        }
        setDragging(mode === "move" ? "move" : "size");
      }
      moved = true;
      const [dx, dy] = [(ev.clientX - start.x) / scale, (ev.clientY - start.y) / scale];
      const b = start.box;
      const free = ev.metaKey || ev.ctrlKey;
      const lines: Guides = { x: [], y: [] };
      let box: BoxIn;
      if (mode === "move") {
        // Skift håller rörelsen rak: bara i sidled eller bara i höjdled.
        let [x, y] = ev.shiftKey ? (Math.abs(dx) > Math.abs(dy) ? [b.x + dx, b.y] : [b.x, b.y + dy]) : [b.x + dx, b.y + dy];
        const [sx, sy] = free ? [null, null] : [snap([x, x + b.w / 2, x + b.w], xs), snap([y, y + b.h / 2, y + b.h], ys)];
        if (sx) {
          x += sx.d;
          lines.x.push(sx.at);
        }
        if (sy) {
          y += sy.d;
          lines.y.push(sy.at);
        }
        box = { ...b, x: clamp(x, -200, 1200), y: clamp(y, -200, 3000) };
      } else {
        let [x0, y0, x1, y1] = [b.x, b.y, b.x + b.w, b.y + b.h];
        const [W, E, N, S] = [mode.includes("w"), mode.includes("e"), mode.includes("n"), mode.includes("s")];
        if (W) x0 = Math.min(x0 + dx, x1 - MIN_BOX);
        if (E) x1 = Math.max(x1 + dx, x0 + MIN_BOX);
        if (N) y0 = Math.min(y0 + dy, y1 - MIN_BOX);
        if (S) y1 = Math.max(y1 + dy, y0 + MIN_BOX);
        // Märket och grafiken behåller sina proportioner; för text och former gör Skift det i hörnen.
        if (mode.length === 2 && fixed !== ev.shiftKey) {
          const k = Math.max((x1 - x0) / b.w, (y1 - y0) / b.h);
          if (W) x0 = x1 - b.w * k;
          else x1 = x0 + b.w * k;
          if (N) y0 = y1 - b.h * k;
          else y1 = y0 + b.h * k;
        } else if (!free) {
          const [sx, sy] = [W || E ? snap([W ? x0 : x1], xs) : null, N || S ? snap([N ? y0 : y1], ys) : null];
          if (sx) {
            if (W) x0 += sx.d;
            else x1 += sx.d;
            lines.x.push(sx.at);
          }
          if (sy) {
            if (N) y0 += sy.d;
            else y1 += sy.d;
            lines.y.push(sy.at);
          }
        }
        box = { x: clamp(x0, -200, 1200), y: clamp(y0, -200, 3000), w: clamp(x1 - x0, 1, 1400), h: clamp(y1 - y0, 1, 3000) };
      }
      setGuides(lines);
      setT((cur) => ({ ...cur, layers: cur.layers.map((l, j) => (j === idx ? ({ ...l, box } as LayerIn) : l)) }));
    };
    const up = () => {
      setGuides(NO_GUIDES);
      setDragging(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  /**
   * Dra en rad i lagerlistan till en ny plats. Egen pekarhantering i stället för webbläsarens dra-och-släpp, som
   * avbryts i vissa lägen och inte finns på pekskärm. Listan är omvänd: rad n i listan är lager (antal − 1 − n).
   */
  const dragRow = (e: React.PointerEvent, i: number) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    const count = t.layers.length;
    let target: { row: number; after: boolean } | null = null;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      moved = true;
      const els = [...(rows.current?.children ?? [])] as HTMLElement[];
      target = null;
      els.forEach((el, n) => {
        const r = el.getBoundingClientRect();
        if (ev.clientY >= r.top && ev.clientY <= r.bottom) target = { row: count - 1 - n, after: ev.clientY > r.top + r.height / 2 };
      });
      // Ovanför listan betyder överst, nedanför betyder underst.
      if (!target && els.length) {
        const [first, last] = [els[0].getBoundingClientRect(), els[els.length - 1].getBoundingClientRect()];
        target = ev.clientY < first.top ? { row: count - 1, after: false } : ev.clientY > last.bottom ? { row: 0, after: true } : null;
      }
      setOver(target);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setOver(null);
      if (!moved) return;
      // Klicket som följer på släppet ska inte markera om raden.
      skipClick.current = true;
      setTimeout(() => (skipClick.current = false), 0);
      const hit = target as { row: number; after: boolean } | null;
      if (!hit || hit.row === i) return;
      // Under en rad i listan betyder strax bakom den i designen. Målets plats räknas som den är när det dragna
      // lagret lyfts ur ordningen.
      const at = hit.row > i ? hit.row - 1 : hit.row;
      reorder(i, hit.after ? at : at + 1);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  /** Arbetsytan: Mellanslag + dra flyttar vyn, ett ritverktyg drar upp en ny del, annars släpps markeringen. */
  const press = (e: React.PointerEvent) => {
    const [el, c] = [view.current, canvas.current];
    if (!el || !c) return;
    setShapes(false);
    if (hand || e.button === 1) {
      e.preventDefault();
      const o = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
      const move = (ev: PointerEvent) => {
        el.scrollLeft = o.left - (ev.clientX - o.x);
        el.scrollTop = o.top - (ev.clientY - o.y);
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      return;
    }
    if (e.button !== 0) return;
    if (tool === "move") return setSel(null);
    e.preventDefault();
    const r = c.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => ({ x: (ev.clientX - r.left) / scale, y: (ev.clientY - r.top) / scale });
    const a = at(e);
    const square = tool === "icon" || (tool === "shape" && SQUARE.has(shape));
    const boxTo = (ev: { clientX: number; clientY: number }): BoxIn => {
      const b = at(ev);
      let [w, h] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
      if (square) w = h = Math.max(w, h);
      return { x: b.x < a.x ? a.x - w : a.x, y: b.y < a.y ? a.y - h : a.y, w, h };
    };
    const move = (ev: PointerEvent) => setDraft(boxTo(ev));
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDraft(null);
      let b = boxTo(ev);
      // Ett klick utan att dra ger en del i vanlig storlek, med mitten där man klickade.
      if (b.w < MIN_BOX && b.h < MIN_BOX) {
        const [w, h] = square ? [200, 200] : tool === "text" ? [500, 80] : [600, 80];
        b = { x: a.x - w / 2, y: a.y - h / 2, w, h };
      }
      const box = { x: clamp(b.x, -200, 1200), y: clamp(b.y, -200, 3000), w: clamp(Math.max(b.w, MIN_BOX), 1, 1400), h: clamp(Math.max(b.h, MIN_BOX), 1, 3000) };
      addLayer(tool === "text" ? { kind: "text", slot: "tagline", font: "role:caps", case: "upper", color: "ink", box } : tool === "icon" ? { kind: "icon", box } : { kind: "shape", shape, colors: ["primary", "secondary"], box });
      setTool("move");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (saved) return;
      const tag = e.target instanceof HTMLElement ? e.target.tagName : "";
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(tag);
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z" && !typing) {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (mod && ["0", "1", "+", "=", "-"].includes(k)) {
        e.preventDefault();
        return k === "0" ? setZoom("fit") : zoomTo(k === "1" ? 1 : k === "-" ? scale / 1.25 : scale * 1.25);
      }
      if (typing) return;
      if (k === " " && !/^(BUTTON|A)$/.test(tag)) {
        e.preventDefault();
        return setHand(true);
      }
      if (mod && k === "d" && sel !== null) {
        e.preventDefault();
        return duplicate(sel);
      }
      if (!mod && !e.altKey && TOOL_KEY[k]) return pick(TOOL_KEY[k]);
      if (k === "escape") {
        if (tool !== "move" || shapes) return pick("move");
        return setSel(null);
      }
      if (sel === null) return;
      const by = e.shiftKey ? 10 : 1;
      const arrow = ({ arrowleft: [-by, 0], arrowright: [by, 0], arrowup: [0, -by], arrowdown: [0, by] } as Record<string, [number, number]>)[k];
      if (arrow) {
        e.preventDefault();
        nudge(sel, arrow[0], arrow[1], !e.repeat);
      } else if (k === "delete" || k === "backspace") {
        e.preventDefault();
        removeLayer(sel);
      } else if (k === "]" || k === "[") reorder(sel, mod ? (k === "]" ? t.layers.length - 1 : 0) : sel + (k === "]" ? 1 : -1));
    };
    const onUp = (e: KeyboardEvent) => e.key === " " && setHand(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
    };
  });

  const close = () => {
    if (!saved && past.length && !window.confirm("Stänga studion utan att spara ändringarna?")) return;
    onClose();
  };
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const edited = drawing(t) !== drawnAtStart;
      // Likheten gäller bara bilden som jämfördes; ändrades designen utan jämförelse är den gamla siffran inaktuell.
      const likeness = comparing && like !== null ? like : edited ? undefined : t.made?.likeness;
      const made = { ...t.made, likeness, ...(edited ? { edited: new Date().toISOString() } : {}) };
      const sparad = await onSave({ ...t, name: t.name.trim().slice(0, 40) || "Egen design", made });
      setPast([]);
      setFuture([]);
      // I klubbflödet lämnas studion direkt; knappen står kvar som "Sparar…" tills nästa sida har öppnats.
      if (onKlar) return onKlar(sparad);
      setSaved(sparad);
      setBusy(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunde inte spara.");
      setBusy(false);
    }
  };

  if (saved)
    return (
      <div role="dialog" aria-modal="true" aria-label={`Tilldela ${saved.name}`} className="fixed inset-0 z-50 overflow-y-auto bg-[var(--m-bg)] px-[clamp(18px,4vw,56px)] py-6 font-[family-name:var(--m-sans)] text-[var(--m-ink)] animate-[m-tona_0.3s_both]">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-[14px]">
          <header className="m-huvud">
            <div>
              <p className="m-oga">{saved.name}</p>
              <h2 className="m-rubrik">Tilldela designen</h2>
            </div>
            <div className="m-knappar">
              <button type="button" onClick={onClose} aria-label="Stäng" className="m-rund m-kryss">
                <Kryss />
              </button>
            </div>
          </header>
          <ClubBatch template={saved} variant={variant} onNew={() => setSaved(null)} newLabel="Tillbaka till studion" />
        </div>
      </div>
    );

  const layer = sel === null ? null : t.layers[sel];
  const palette = shot?.palette ?? null;
  const dark = variant === "dark";
  const notes = club === ORIGINAL ? [] : (shot?.notes.filter((n) => n.kind !== "weak-color") ?? []);
  const worst = notes.find((n) => n.level === "varning") ?? notes[0];
  const px = (v: number) => Math.round(v * scale * 100) / 100;
  const allaKlubbar = [...clubs, ...extra.filter((e) => !clubs.some((c) => c.id === e.id))];
  const klubbNamn = club === ORIGINAL ? "originalets namn" : (allaKlubbar.find((c) => c.id === club)?.name ?? "klubben");
  const summa = Array.isArray(koll) ? summera(koll) : null;
  /** Visar en klubb som kontrollen pekat ut på duken. */
  const visaKlubb = (c: { id: string; name: string }) => {
    setExtra((e) => (e.some((x) => x.id === c.id) || clubs.some((x) => x.id === c.id) ? e : [...e, { id: c.id, name: c.name }]));
    setClub(c.id);
    setKollOppen(false);
  };
  const TOOLS: { id: Tool; label: string; off?: boolean; icon: ReactNode }[] = [
    { id: "move", label: "Markera och flytta (V)", icon: <Icon d="m5 3 14 8.5-6.2 1.800L10.5 20Z" /> },
    { id: "text", label: "Text (T) – dra upp en textruta på duken", off: full, icon: <Icon d="M5 7V5h14v2M12 5v14M9.5 19h5" /> },
    {
      id: "shape",
      label: `Form (U) – ${SHAPE_LABEL[shape]}`,
      off: full,
      icon: (
        <Icon>
          <rect x="3.5" y="3.5" width="10.5" height="10.5" rx="1.5" />
          <circle cx="15.5" cy="15.5" r="5" />
        </Icon>
      ),
    },
    { id: "icon", label: hasIcon ? "Klubbens märke finns redan i designen" : "Klubbens märke (M)", off: hasIcon || full, icon: <Icon d="M12 3.5 19 6v5.200c0 4.3-2.8 7.5-7 9.3-4.2-1.8-7-5-7-9.300V6Z" /> },
  ];
  const HINT: Record<Tool, string> = { move: "", text: "Dra upp en textruta på duken, eller klicka", shape: `Dra upp formen ${SHAPE_LABEL[shape].toLowerCase()} på duken, eller klicka`, icon: "Dra upp rutan för klubbens märke, eller klicka" };

  return (
    <div role="dialog" aria-modal="true" aria-label="Designstudion" className="fixed inset-0 z-50 flex flex-col bg-[var(--m-surface)] font-[family-name:var(--m-sans)] text-[var(--m-ink)] animate-[m-tona_0.3s_both]">
      {/* Raden ligger över duken, så att formlistan inte hamnar under ett markerat lager. */}
      {/* På telefon två rader: stäng, namnet och Spara överst, ångra, klubben och plaggets färg under (order). */}
      <header className="relative z-[70] flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--m-line)] px-2.5 py-2 min-[700px]:h-14 min-[700px]:flex-nowrap min-[700px]:py-0">
        <span className="order-1 flex min-[700px]:order-none">
          <IconButton label="Stäng studion" onClick={close}>
            <Icon d="M6 6l12 12M18 6 6 18" />
          </IconButton>
        </span>
        <input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value.slice(0, 40) })} aria-label="Designens namn" className="order-2 h-9 min-w-0 flex-1 rounded-[10px] border-0 bg-transparent px-2 text-[14.5px] font-bold tracking-[-0.01em] outline-none hover:bg-[var(--m-hov)] focus:bg-[var(--m-falt)] focus:shadow-[inset_0_0_0_2px_var(--m-accent)] min-[700px]:order-none min-[700px]:w-[220px] min-[700px]:flex-none" />
        <Ruta knapp={{ label: <Icon d="M3.5 7.5h17v10h-17zM7 11h.01M10.5 11h.01M14 11h.01M17.5 11h.01M8 14.5h8" />, className: "hidden h-8 w-8 shrink-0 place-items-center rounded-[10px] text-[var(--m-ink)] hover:bg-[var(--m-hov)] min-[700px]:grid", aria: "Kortkommandon" }} titel="Kortkommandon">
          <dl className="m-uppgifter">
            {KORTKOMMANDON.map(([tangent, gor]) => (
              <div key={tangent}>
                <dt>{tangent}</dt>
                <dd className="text-[14px]">{gor}</dd>
              </div>
            ))}
          </dl>
        </Ruta>
        <span className="mx-1 hidden h-5 w-px bg-[var(--m-line-2)] min-[700px]:block" />
        <span aria-hidden className="order-4 h-0 basis-full min-[700px]:hidden" />
        <span className="order-5 flex min-[700px]:order-none">
        <IconButton label="Ångra (⌘Z)" disabled={!past.length} onClick={undo}>
          <Icon d="M9 14 4 9l5-5M4 9h10.500a5.5 5.5 0 0 1 0 11H11" />
        </IconButton>
        <IconButton label="Gör om (⇧⌘Z)" disabled={!future.length} onClick={redo}>
          <Icon d="m15 14 5-5-5-5M20 9H9.500a5.5 5.5 0 0 0 0 11H13" />
        </IconButton>
        </span>
        <span className="hidden flex-1 min-[700px]:block" />
        {from ? (
          <button type="button" aria-pressed={ghost} onClick={() => setGhost((g) => !g)} title="Lägg originalfilen genomskinligt ovanpå" className="hidden h-9 shrink-0 whitespace-nowrap rounded-[var(--m-r-pill)] px-3.5 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--m-line-2)] hover:bg-[var(--m-hov)] aria-pressed:bg-[var(--m-ink)] aria-pressed:text-[var(--m-on-ink)] aria-pressed:shadow-none min-[700px]:block">
            Originalet ovanpå
          </button>
        ) : null}
        <select value={club} onChange={(e) => setClub(e.target.value)} aria-label="Visa med klubben" title="Visa med klubben" className="m-pil order-6 h-9 min-w-0 flex-1 rounded-[var(--m-r-pill)] border-0 bg-[var(--m-falt)] px-3 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--m-line)] outline-none focus:shadow-[inset_0_0_0_2px_var(--m-accent)] min-[700px]:order-none min-[700px]:max-w-[220px] min-[700px]:flex-none">
          {from ? <option value={ORIGINAL}>Originalets namn och färger</option> : null}
          {allaKlubbar.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="order-7 flex h-9 items-center gap-0.5 rounded-[var(--m-r-pill)] bg-[var(--m-falt)] p-[3px] shadow-[inset_0_0_0_1px_var(--m-line)] min-[700px]:order-none" role="group" aria-label="Plaggets färg">
          {(["light", "dark"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={variant === v} aria-label={v === "light" ? "Ljust plagg" : "Mörkt plagg"} title={v === "light" ? "Ljust plagg" : "Mörkt plagg"} onClick={() => setVariant(v)} className="grid h-[30px] w-[30px] place-items-center rounded-full aria-pressed:bg-[var(--m-surface)] aria-pressed:shadow-[inset_0_0_0_1px_var(--m-line-2)]">
              <span className={`h-3.5 w-3.5 rounded-full border ${v === "light" ? "border-black/25 bg-white" : "border-black bg-[#1C1C1E]"}`} />
            </button>
          ))}
        </div>
        <button type="button" disabled={busy} onClick={() => void save()} title={onKlar ? "Spara och välj plagg i klubbkollektionen" : "Spara och välj klubbar"} className="m-knapp m-liten order-3 ml-1 min-[700px]:order-none">
          {busy ? "Sparar…" : "Spara"}
        </button>
      </header>
      {error ? <p className="m-fel bg-[var(--m-danger-bg)] px-4 py-2.5">{error}</p> : null}

      <div className="grid min-h-0 flex-1 grid-cols-[44px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_minmax(0,44%)] min-[900px]:grid-cols-[44px_minmax(0,1fr)_292px] min-[900px]:grid-rows-1">
        {/* Verktygen. Ett ritverktyg gäller för en del: sedan går man tillbaka till att markera. */}
        <nav aria-label="Verktyg" className="relative z-[65] flex flex-col items-center gap-1 border-r border-[var(--m-line)] py-2.5">
          {TOOLS.map((b) => (
            <IconButton
              key={b.id}
              label={b.label}
              disabled={b.off}
              pressed={tool === b.id}
              onClick={() => {
                if (b.id !== "shape") return pick(b.id);
                // Formverktyget öppnar listan med former; den valda formen dras sedan upp på duken.
                setShapes((o) => !o);
                setTool("shape");
              }}
            >
              {b.icon}
            </IconButton>
          ))}
          {shapes ? (
            <div role="menu" aria-label="Välj form" className="m-upp absolute left-[46px] top-[76px] grid w-[240px] grid-cols-2 gap-0.5 rounded-[var(--m-r-sm)] bg-[var(--m-surface)] p-1.5 shadow-[inset_0_0_0_1px_var(--m-line),0_24px_50px_-20px_var(--m-djup)]">
              {SHAPES.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="menuitemradio"
                  aria-checked={shape === s}
                  onClick={() => {
                    setShape(s);
                    setShapes(false);
                    setTool(full ? "move" : "shape");
                  }}
                  className="h-8 rounded-[8px] px-2.5 text-left text-[13px] hover:bg-[var(--m-hov)] aria-checked:bg-[var(--m-ink)] aria-checked:font-semibold aria-checked:text-[var(--m-on-ink)]"
                >
                  {SHAPE_LABEL[s]}
                </button>
              ))}
            </div>
          ) : null}
        </nav>

        {/* Arbetsytan: duken ligger mitt i, med luft runt om, och går att rulla när den är större än ytan. */}
        <div className="flex min-h-0 min-w-0 flex-col">
          <div ref={view} onPointerDown={press} className={`relative min-h-0 flex-1 overflow-auto bg-[var(--m-tint)] ${hand ? "cursor-grab" : tool === "move" ? "" : "cursor-crosshair"}`}>
            <div className="flex min-h-full min-w-full w-max" style={{ padding: PAD }}>
              <div ref={canvas} className={`relative m-auto shrink-0 select-none shadow-[0_1px_3px_rgba(0,0,0,0.12),0_12px_32px_-16px_rgba(0,0,0,0.25)] ${dark ? "bg-[#1C1C1E]" : "bg-white"}`} style={{ width: px(1000), height: px(t.height) }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern vid varje ändring */}
                {shot ? <img src={shot.url} alt={`${t.name} med ${klubbNamn}`} draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" /> : null}
                {/* eslint-disable-next-line @next/next/no-img-element -- originalfilen över exakt mallens duk */}
                {from && ghost ? <img src={from.image} alt="" aria-hidden draggable={false} className="pointer-events-none absolute left-0 top-0 w-full opacity-45" style={{ height: `${(originalHeight / t.height) * 100}%` }} /> : null}
                {t.layers.map((l, i) => {
                  const on = sel === i;
                  const corners = l.kind === "icon" || l.kind === "art";
                  return (
                    <div
                      key={i}
                      role="button"
                      tabIndex={-1}
                      aria-label={`Flytta ${layerLabel(l)}`}
                      aria-pressed={on}
                      onPointerDown={(e) => (tool === "move" && !hand && e.button === 0 ? grab(e, i, "move") : undefined)}
                      className={`absolute touch-none ${tool === "move" && !hand ? "cursor-move" : "pointer-events-none"} ${on ? "" : "hover:outline hover:outline-1 hover:outline-[#0A84FF]/60"}`}
                      style={{ left: px(l.box.x), top: px(l.box.y), width: Math.max(px(l.box.w), 4), height: Math.max(px(l.box.h), 4), zIndex: on ? 50 : i + 1, outline: on ? `1.5px solid ${BLUE}` : undefined }}
                    >
                      {on && tool === "move"
                        ? HANDLES.filter((h) => !corners || h.length === 2).map((h) => (
                            <span
                              key={h}
                              aria-hidden
                              data-handle={h}
                              onPointerDown={(e) => grab(e, i, h)}
                              className="absolute h-[9px] w-[9px] touch-none rounded-[2px] border bg-white"
                              style={{ borderColor: BLUE, cursor: CURSOR[h], left: h.includes("w") ? -5 : h.includes("e") ? "calc(100% - 4px)" : "calc(50% - 4.5px)", top: h.includes("n") ? -5 : h.includes("s") ? "calc(100% - 4px)" : "calc(50% - 4.5px)" }}
                            />
                          ))
                        : null}
                      {on && dragging ? (
                        <span className="pointer-events-none absolute left-1/2 top-[calc(100%+8px)] -translate-x-1/2 whitespace-nowrap rounded-[5px] bg-[#0A84FF] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white">{dragging === "move" ? `${l.box.x}, ${l.box.y}` : `${l.box.w} × ${l.box.h}`}</span>
                      ) : null}
                    </div>
                  );
                })}
                {guides.x.map((x) => (
                  <div key={`x${x}`} className="pointer-events-none absolute z-[60] w-px bg-[#FF2D55]" style={{ left: px(x), top: -PAD / 2, bottom: -PAD / 2 }} />
                ))}
                {guides.y.map((y) => (
                  <div key={`y${y}`} className="pointer-events-none absolute z-[60] h-px bg-[#FF2D55]" style={{ top: px(y), left: -PAD / 2, right: -PAD / 2 }} />
                ))}
                {draft ? <div className="pointer-events-none absolute z-[60] border border-dashed bg-[#0A84FF]/10" style={{ borderColor: BLUE, left: px(draft.x), top: px(draft.y), width: px(draft.w), height: px(draft.h) }} /> : null}
              </div>
            </div>
          </div>
          {/* Under duken: samma design för några klubbar med olika långa namn. Ett klick visar klubben på duken. */}
          <div className="flex shrink-0 items-stretch gap-1.5 overflow-x-auto border-t border-[var(--m-line)] bg-[var(--m-surface)] px-2 py-2" role="group" aria-label="Designen för klubbar med olika långa namn">
            {clubs.slice(0, UNDER_DUKEN).map((c) => (
              <button key={c.id} type="button" aria-pressed={club === c.id} onClick={() => setClub(c.id)} title={`Visa ${c.name} på duken`} className="group flex w-[150px] shrink-0 flex-col gap-1 rounded-[10px] p-1 text-left hover:bg-[var(--m-hov)] aria-pressed:shadow-[inset_0_0_0_2px_var(--m-ink)]">
                <span className={`relative block h-[66px] overflow-hidden rounded-[8px] ${dark ? "bg-[#1C1C1E]" : "bg-[var(--m-bg)]"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- ritas av servern vid varje ändring */}
                  {strip[c.id] ? <img src={strip[c.id]} alt={`${t.name} med ${c.name}`} draggable={false} className="absolute inset-0 h-full w-full object-contain p-1.5" /> : null}
                </span>
                <span className="truncate px-0.5 text-[11.5px] text-[var(--m-muted)] group-aria-pressed:font-semibold group-aria-pressed:text-[var(--m-ink)]">{c.name}</span>
              </button>
            ))}
          </div>
          {/* Statusraden: zoomen, det verktyget väntar på och det kontrollen säger om designen med den valda klubben. */}
          <footer className="relative flex h-9 shrink-0 items-center gap-1 border-t border-[var(--m-line)] px-2 text-[12.5px] text-[var(--m-muted)]">
            <button type="button" aria-label="Zooma ut (⌘−)" title="Zooma ut (⌘−)" onClick={() => zoomTo(scale / 1.25)} className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--m-hov)]">
              −
            </button>
            <button type="button" title="Visa i 100 % (⌘1)" onClick={() => zoomTo(1)} className="h-7 w-[54px] shrink-0 whitespace-nowrap rounded-full text-center font-semibold tabular-nums text-[var(--m-ink)] hover:bg-[var(--m-hov)]" data-zoom={Math.round(scale * 100)}>
              {Math.round(scale * 100)} %
            </button>
            <button type="button" aria-label="Zooma in (⌘+)" title="Zooma in (⌘+)" onClick={() => zoomTo(scale * 1.25)} className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--m-hov)]">
              +
            </button>
            <button type="button" aria-pressed={zoom === "fit"} title="Anpassa duken till ytan (⌘0)" onClick={() => setZoom("fit")} className="h-7 rounded-full px-2.5 hover:bg-[var(--m-hov)] aria-pressed:font-semibold aria-pressed:text-[var(--m-ink)]">
              Anpassa
            </button>
            <span className="mx-1 h-4 w-px bg-[var(--m-line-2)]" />
            <span className="min-w-0 flex-1 truncate" role="status">
              {broken ? (
                <span className="font-semibold text-[var(--m-danger)]">Kunde inte rita – ångra den senaste ändringen.</span>
              ) : tool !== "move" ? (
                `${HINT[tool]} · Esc avbryter`
              ) : worst ? (
                <span className={worst.level === "varning" ? "font-semibold text-[var(--m-orange)]" : ""} title={notes.map((n) => n.text).join("\n")}>
                  {worst.level === "varning" ? "⚠ " : "✓ "}
                  {worst.text}
                  {notes.length > 1 ? ` · ${notes.length - 1} till` : ""}
                </span>
              ) : null}
            </span>
            {summa ? (
              <button
                type="button"
                aria-expanded={kollOppen}
                data-kontroll={summa.flagged.length}
                onClick={() => setKollOppen((o) => !o)}
                title={`Designen ritad för de ${summa.antal} största klubbarna – klicka för att se klubbarna`}
                className={`h-7 shrink-0 rounded-full px-2.5 hover:bg-[var(--m-hov)] aria-expanded:bg-[var(--m-hov)] ${summa.flagged.length ? "font-semibold text-[var(--m-orange)]" : ""}`}
              >
                {summa.antal} klubbar: {kontrollDelar(summa).slice(0, 2).join(" · ") || "alla ser bra ut"}
              </button>
            ) : koll === "fel" ? null : (
              <span className="shrink-0 px-2">Kontrollerar…</span>
            )}
            {summa && kollOppen ? (
              <div role="dialog" aria-label="Kontrollen av designen" className="m-upp absolute bottom-[calc(100%+6px)] right-2 z-[80] flex max-h-[min(420px,60vh)] w-[min(360px,calc(100vw-16px))] flex-col rounded-[var(--m-r-sm)] bg-[var(--m-surface)] shadow-[inset_0_0_0_1px_var(--m-line),0_24px_50px_-20px_var(--m-djup)]">
                <p className="border-b border-[var(--m-line)] px-4 py-3 text-[13px] leading-snug text-[var(--m-ink)]">
                  Designen är ritad för de {summa.antal} största klubbarna. {kontrollDelar(summa).join(", ") || "Alla ser bra ut"}.
                </p>
                {summa.flagged.length ? (
                  <ul className="flex min-h-0 flex-col overflow-y-auto p-1">
                    {summa.flagged.slice(0, 60).map((c) => (
                      <li key={c.id}>
                        <button type="button" onClick={() => visaKlubb(c)} title="Visa klubben på duken" className="flex w-full flex-col rounded-[8px] px-2.5 py-2 text-left hover:bg-[var(--m-hov)]">
                          <span className="text-[13px] font-semibold text-[var(--m-ink)]">{c.name}</span>
                          <span className="text-[12px] leading-snug text-[var(--m-muted)]">{worthSeeing(c.notes)[0]?.text}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {comparing && like !== null ? (
              <span data-likeness={like} title="Mallen med originalets texter och färger jämförd pixel för pixel med filen – klubbmärkets ruta räknas inte" className="shrink-0 whitespace-nowrap">
                <span className="hidden min-[700px]:inline">Likhet med originalet</span>
                <span className="min-[700px]:hidden">Likhet</span> <span className="font-semibold tabular-nums text-[var(--m-ink)]">{like} %</span>
              </span>
            ) : null}
            <span className="ml-3 hidden tabular-nums min-[700px]:inline">1000 × {Math.round(t.height)}</span>
          </footer>
        </div>

        {/* Panelerna: under varandra till höger på en bred skärm, sida vid sida under duken på en smal. */}
        <aside className="col-span-2 flex min-h-0 flex-row border-t border-[var(--m-line)] min-[900px]:col-span-1 min-[900px]:flex-col min-[900px]:border-l min-[900px]:border-t-0">
          <section aria-label="Egenskaper" className="flex min-h-0 min-w-0 flex-1 flex-col">
            <PanelTitle>
              {layer ? (
                <>
                  <span className="text-[var(--m-ink)]">{KIND_ICON[layer.kind]}</span>
                  <span className="truncate font-[family-name:var(--m-sans)] text-[13px] font-bold normal-case tracking-normal text-[var(--m-ink)]">{layerLabel(layer)}</span>
                </>
              ) : (
                "Duken"
              )}
            </PanelTitle>
            <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3.5">
              {layer && sel !== null ? (
                <>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Num label="X" aria="Läge i sidled" value={layer.box.x} min={-200} max={1200} onStart={() => remember()} onChange={(x) => setBox(sel, { x })} />
                    <Num label="Y" aria="Läge i höjdled" value={layer.box.y} min={-200} max={3000} onStart={() => remember()} onChange={(y) => setBox(sel, { y })} />
                    <Num label="B" aria="Bredd" value={layer.box.w} min={1} max={1400} onStart={() => remember()} onChange={(w) => setBox(sel, layer.kind === "icon" || layer.kind === "art" ? { w, h: clamp((w * layer.box.h) / layer.box.w, 1, 3000) } : { w })} />
                    <Num label="H" aria="Höjd" value={layer.box.h} min={1} max={3000} onStart={() => remember()} onChange={(h) => setBox(sel, layer.kind === "icon" || layer.kind === "art" ? { h, w: clamp((h * layer.box.w) / layer.box.h, 1, 1400) } : { h })} />
                  </div>
                  <div className="h-px shrink-0 bg-[var(--m-line)]" />
                  {layer.kind === "text" ? <TextProps l={layer} palette={palette} matches={from?.matches[layer.slot as keyof FromImport["matches"]]} weak={Boolean(shot && shot.text[layer.color] !== shot.palette[layer.color])} set={(p, r) => setLayer(sel, p, r)} remember={() => remember()} /> : null}
                  {layer.kind === "shape" ? <ShapeProps l={layer} palette={palette} set={(p, r) => setLayer(sel, p, r)} remember={() => remember()} /> : null}
                  {layer.kind === "art" ? <ArtProps l={layer} palette={palette} set={(p) => setLayer(sel, p)} /> : null}
                  {layer.kind === "icon" ? <p className="m-dam">Varje klubb får sitt eget märke här.</p> : null}
                </>
              ) : (
                <>
                  <Slide label="Höjd" value={Math.round(t.height)} min={100} max={1600} onStart={() => remember()} onChange={(height) => change({ ...t, height }, false)} />
                  {t.made ? (
                    <div className="mt-1 flex flex-col gap-1 border-t border-[var(--m-line)] pt-3.5">
                      <h4 className="m-oga-utan">Så gjordes designen</h4>
                      <Provenance made={t.made} />
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </section>

          <section aria-label="Lager" className="flex min-h-0 w-[48%] shrink-0 flex-col border-l border-[var(--m-line)] min-[900px]:max-h-[45%] min-[900px]:min-h-[116px] min-[900px]:w-auto min-[900px]:border-l-0 min-[900px]:border-t">
            <PanelTitle
              right={
                <span className="-mr-1.5 flex">
                  <IconButton label="Flytta framåt ( ] )" disabled={sel === null || sel === t.layers.length - 1} onClick={() => sel !== null && reorder(sel, sel + 1)}>
                    <Icon d="M12 19V5M6 11l6-6 6 6" size={14} />
                  </IconButton>
                  <IconButton label="Flytta bakåt ( [ )" disabled={sel === null || sel === 0} onClick={() => sel !== null && reorder(sel, sel - 1)}>
                    <Icon d="M12 5v14M6 13l6 6 6-6" size={14} />
                  </IconButton>
                  <IconButton label="Duplicera (⌘D)" disabled={sel === null || full} onClick={() => sel !== null && duplicate(sel)}>
                    <Icon size={14}>
                      <rect x="9" y="9" width="11" height="11" rx="2" />
                      <path d="M5 15V6a1 1 0 0 1 1-1h9" />
                    </Icon>
                  </IconButton>
                  <IconButton label="Ta bort (Delete)" danger disabled={sel === null || t.layers.length <= 1} onClick={() => sel !== null && removeLayer(sel)}>
                    <Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" size={14} />
                  </IconButton>
                </span>
              }
            >
              Lager
            </PanelTitle>
            {/* Överst i listan ligger överst i designen. En rad dras till en ny plats. */}
            <ul ref={rows} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-1.5">
              {t.layers
                .map((l, i) => ({ l, i }))
                .reverse()
                .map(({ l, i }) => (
                  <li key={i} onPointerDown={(e) => dragRow(e, i)} className={`relative select-none ${over?.row === i ? (over.after ? "after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:bg-[var(--m-ink)]" : "before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:bg-[var(--m-ink)]") : ""}`}>
                    {/* Klick markerar lagret; raden dras med pekaren (dragRow). */}
                    <div role="button" tabIndex={0} aria-pressed={sel === i} aria-label={`Lager: ${layerLabel(l)}`} onClick={() => (skipClick.current ? undefined : setSel(i))} onKeyDown={(e) => (e.key === "Enter" ? setSel(i) : undefined)} className="flex h-9 w-full cursor-default items-center gap-2 rounded-[8px] px-2 text-left text-[13px] outline-none hover:bg-[var(--m-hov)] focus-visible:shadow-[inset_0_0_0_2px_var(--m-accent)] aria-pressed:bg-[var(--m-ink)] aria-pressed:font-semibold aria-pressed:text-[var(--m-on-ink)]">
                      <span aria-hidden className="grid w-4 shrink-0 place-items-center opacity-60">
                        {KIND_ICON[l.kind]}
                      </span>
                      <span className="truncate">{layerLabel(l)}</span>
                    </div>
                  </li>
                ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

type PropsOf<L> = { l: L; palette: Palette | null; set: (patch: Partial<L>, record?: boolean) => void; remember: () => void };

function TextProps({ l, palette, weak, matches, set, remember }: PropsOf<TextIn> & { weak: boolean; matches?: MatchOption[] }) {
  const outline = outlineOf(l);
  const tracking = l.tracking ?? [0, 0];
  const share = tracking[0] > 0 ? tracking[1] / tracking[0] : 0.5;
  return (
    <>
      <Row label="Innehåll">
        <select value={l.slot} onChange={(e) => set({ slot: e.target.value as TextSlot })} aria-label="Innehåll – byts mot varje klubbs" className={SELECT}>
          {TEXT_SLOTS.map((s) => (
            <option key={s} value={s}>
              {SLOT_LABEL[s]}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Typsnitt">
        <select
          value={l.font}
          onChange={(e) => {
            // Bredden och lutningen mättes för typsnittet som stod här. Ett annat typsnitt får sina egna uppmätta mått
            // om det också är mätt mot originalet, annars inga – så att en gammal lutning inte följer med.
            const matt = matches?.find((o) => o.font === e.target.value);
            set(matt ? matchPatch(matt) : { font: e.target.value, condense: undefined, skew: undefined });
          }}
          aria-label="Typsnitt"
          className={SELECT}
        >
          <optgroup label="Stil">
            {FONT_ROLES.map((r) => (
              <option key={r} value={`role:${r}`}>
                {FONT_ROLE_LABEL[r]}
              </option>
            ))}
          </optgroup>
          <optgroup label="Typsnitt">
            {Object.entries(FONTS).map(([id, f]) => (
              <option key={id} value={id}>
                {f.label}
              </option>
            ))}
          </optgroup>
        </select>
      </Row>
      {matches?.length ? (
        <div className="flex flex-col gap-0.5 rounded-[10px] bg-[var(--m-falt)] p-1 shadow-[inset_0_0_0_1px_var(--m-line)]" role="group" aria-label="Närmast originalet – mätt mot filens bokstäver">
          <span className="m-oga-utan px-1.5 pb-0.5 pt-1">Närmast originalet</span>
          {matches.slice(0, 4).map((o) => (
            <button key={o.font} type="button" aria-pressed={l.font === o.font} onClick={() => set(matchPatch(o))} className="flex h-7 items-center justify-between gap-2 rounded-[6px] px-1.5 text-left text-[12.5px] hover:bg-[var(--m-surface)] aria-pressed:bg-[var(--m-surface)] aria-pressed:font-semibold aria-pressed:shadow-[inset_0_0_0_1px_var(--m-line-2)]">
              <span className="truncate">{o.label}</span>
              <span className="shrink-0 tabular-nums text-[var(--m-muted)]">{o.score} %</span>
            </button>
          ))}
        </div>
      ) : null}
      <Row label="Bokstäver">
        <Segments label="Bokstäver" value={l.case ?? "asis"} options={CASES} onChange={(v) => set({ case: v })} />
        <Segments label="Placering i rutan" value={l.align ?? "center"} options={ALIGNS} onChange={(v) => set({ align: v })} />
      </Row>
      <Row label="Rader">
        <Segments
          label="Rader för långa namn"
          value={String(l.maxLines ?? 1) as "1" | "2"}
          options={[
            { value: "1", label: "En rad", title: "Alltid en rad" },
            { value: "2", label: "Upp till två", title: "Långa namn får två rader" },
          ]}
          onChange={(v) => set({ maxLines: Number(v) })}
        />
      </Row>
      <Row label="Färg">
        <Swatches label={`Färg: ${COLOR_LABEL[l.color]}`} value={l.color} palette={palette} onChange={(c) => c && set({ color: c })} />
      </Row>
      {weak ? <p className="text-[12px] font-semibold leading-snug text-[var(--m-orange)]">{COLOR_LABEL[l.color]} syns för svagt mot det här plagget, så bokstäverna blir svarta eller vita här. Som kontur syns färgen.</p> : null}
      <Row label="Kontur">
        <Swatches none label={`Kontur: ${outline ? COLOR_LABEL[outline.color] : "ingen"}`} value={outline?.color ?? null} palette={palette} onChange={(c) => set({ outline: c ? { color: c, width: outline?.width ?? 6 } : undefined })} />
      </Row>
      {outline ? <Slide label="Konturbredd" value={Math.round(outline.width)} min={1} max={30} onStart={remember} onChange={(width) => set({ outline: { color: outline.color, width } }, false)} /> : null}
      <Slide label="Lutning" value={Math.round(l.rotate ?? 0)} min={-45} max={45} unit="°" onStart={remember} onChange={(rotate) => set({ rotate: rotate || undefined }, false)} />
      <Slide label="Båge" value={Math.round(l.arc ?? 0)} min={-120} max={120} unit="°" onStart={remember} onChange={(arc) => set({ arc: arc || undefined }, false)} />
      <Slide label="Spärrning" value={Math.round(tracking[0] * 100)} min={0} max={150} onStart={remember} onChange={(v) => set({ tracking: v ? [v / 100, Math.round(v * share) / 100] : undefined }, false)} />
      {/* Bredden och den kursiva lutningen sätts av mätningen mot originalet vid en uppladdning. De hör till typsnittet
          som mättes: byts typsnittet för hand ska de gå att se och ställa om här. */}
      <Slide label="Teckenbredd" value={Math.round((l.condense ?? 1) * 100)} min={40} max={160} unit="%" onStart={remember} onChange={(v) => set({ condense: v === 100 ? undefined : v / 100 }, false)} />
      <Slide label="Kursiv" value={Math.round(l.skew ?? 0)} min={-30} max={30} unit="°" onStart={remember} onChange={(skew) => set({ skew: skew || undefined }, false)} />
    </>
  );
}

function ShapeProps({ l, palette, set, remember }: PropsOf<ShapeIn>) {
  return (
    <>
      <Row label="Form">
        <select value={l.shape} onChange={(e) => set({ shape: e.target.value as ShapeKind })} aria-label="Form" className={SELECT}>
          {SHAPES.map((s) => (
            <option key={s} value={s}>
              {SHAPE_LABEL[s]}
            </option>
          ))}
        </select>
      </Row>
      {l.colors.map((c, i) => (
        <Row key={i} label={l.colors.length > 1 ? `Färg ${i + 1}` : "Färg"}>
          <Swatches label={`${l.colors.length > 1 ? `Färg ${i + 1}` : "Färg"}: ${COLOR_LABEL[c]}`} value={c} palette={palette} onChange={(next) => next && set({ colors: l.colors.map((x, j) => (j === i ? next : x)) })} />
        </Row>
      ))}
      {COUNTED.has(l.shape) ? <Slide label="Antal" value={l.count ?? 8} min={1} max={40} onStart={remember} onChange={(count) => set({ count }, false)} /> : null}
      <Slide label="Lutning" value={Math.round(l.rotate ?? 0)} min={-45} max={45} unit="°" onStart={remember} onChange={(rotate) => set({ rotate: rotate || undefined }, false)} />
    </>
  );
}

/** Grafiken från originalfilen behåller formen; varje klubbfärg i den kan bytas mot en annan. Förklaringen står i `layerHelp`. */
function ArtProps({ l, palette, set }: Omit<PropsOf<ArtIn>, "remember">) {
  const slots = artSlots(l);
  if (!slots.length) return <p className="m-dam">Grafiken har fasta färger och ser likadan ut för alla klubbar.</p>;
  return (
    <>
      {slots.map((from) => (
        <Row key={from} label={COLOR_LABEL[from]}>
          <Swatches label={`Det som är ${COLOR_LABEL[from].toLowerCase()} nu`} value={from} palette={palette} onChange={(to) => to && to !== from && set({ svg: l.svg.replaceAll(`{${from}}`, `{${to}}`) })} />
        </Row>
      ))}
    </>
  );
}
