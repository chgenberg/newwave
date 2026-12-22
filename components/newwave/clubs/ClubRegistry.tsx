"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Konceptlank } from "@/components/koppling/Shoplank";
import { registryAsset } from "@/lib/newwave/clubAssets";
import type { ClubDetail, ClubItem } from "@/lib/newwave/clubRegistry";
import { VECTOR_LABEL, vectorAsset, type VectorKind } from "@/lib/newwave/clubVector";
import { Kryss } from "@/components/newwave/mall/Ruta";
import { ClubProfileEditor } from "./ClubProfileEditor";

type Facet = { name: string; n: number };
type Stats = { clubs: number; counties: number; sports: number; builtAt: string };
type Page = { total: number; items: ClubItem[]; facets: { counties: Facet[]; sports: Facet[]; vectors?: { name: VectorKind; n: number }[] }; stats: Stats };

const API = "/api/v1/newwave/registry";
const PAGE = 60;
const num = new Intl.NumberFormat("sv-SE");
const SORT = [
  { id: "vector", label: "Godkända först" },
  { id: "name", label: "A–Ö" },
  { id: "recent", label: "Senast hämtade" },
  { id: "colors", label: "Efter färg" },
] as const;
const SOCIAL: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok", x: "X", linkedin: "LinkedIn" };

const asset = (c: ClubItem, file: "logo.png" | "bild.jpg") => registryAsset(c.id, c.at, file);
const approved = (c: ClubItem) => c.vector?.k === "godkand";
/** Kortens märke: den godkända vektorn, annars registrets bild. */
const mark = (c: ClubItem) => (approved(c) ? vectorAsset(c.id, c.vector?.at, "vektor.png") : asset(c, "logo.png"));
const kindOf = (c: ClubItem): VectorKind => c.vector?.k ?? "ovrigt";
const share = (m: number) => `${(m * 100).toFixed(1).replace(".", ",")} %`;

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function mix(hex: string, to: number, t: number) {
  return `rgb(${rgb(hex)
    .map((v) => Math.round(v + (to - v) * t))
    .join(",")})`;
}
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Ljusa loggor på en mörk ton av klubbfärgen, övriga på en blek ton av den. */
function backdrop(c: ClubItem) {
  const primary = c.colors?.[0];
  if (c.onDark) return primary && luminance(primary) < 0.2 ? primary : "#1D1D1F";
  return primary ? mix(primary, 255, 0.9) : "#F2F1EE";
}

export function ClubRegistry() {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [county, setCounty] = useState("");
  const [sport, setSport] = useState("");
  const [vector, setVector] = useState("");
  const [sort, setSort] = useState<(typeof SORT)[number]["id"]>("vector");
  const [data, setData] = useState<Page | null>(null);
  const [items, setItems] = useState<ClubItem[]>([]);
  const [error, setError] = useState("");
  const [want, setWant] = useState({ params: "", offset: 0 });
  const [got, setGot] = useState("");
  const [open, setOpen] = useState<ClubItem | null>(null);
  const [wall, setWall] = useState<ClubItem[]>([]);
  const request = useRef(0);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const params = useMemo(() => {
    const p = new URLSearchParams({ sort, limit: String(PAGE) });
    if (q) p.set("q", q);
    if (county) p.set("county", county);
    if (sport) p.set("sport", sport);
    if (vector) p.set("vector", vector);
    return p.toString();
  }, [q, county, sport, vector, sort]);

  /** Nya filter börjar om från första sidan; rullningen ber om nästa sida för samma filter. */
  const offset = want.params === params ? want.offset : 0;
  const key = `${params}|${offset}`;
  const loading = got !== key;

  useEffect(() => {
    const id = ++request.current;
    void (async () => {
      try {
        const res = await fetch(`${API}?${params}&offset=${offset}`, { cache: "no-store" });
        const body = await res.json();
        if (id !== request.current) return;
        if (!res.ok) throw new Error(body.error ?? "Kunde inte läsa registret.");
        setData(body);
        // Skrapningen lägger till klubbar under tiden, så nästa sida kan börja med några som redan visas.
        setItems((prev) => (offset === 0 ? body.items : [...prev, ...(body.items as ClubItem[]).filter((c) => !prev.some((p) => p.id === c.id))]));
        setError("");
      } catch (e) {
        if (id === request.current) setError(e instanceof Error ? e.message : "Kunde inte läsa registret.");
      } finally {
        if (id === request.current) setGot(`${params}|${offset}`);
      }
    })();
  }, [params, offset]);

  useEffect(() => {
    let live = true;
    const refresh = async () => {
      const res = await fetch(`${API}?sort=recent&limit=48`, { cache: "no-store" }).catch(() => null);
      const body = res?.ok ? await res.json() : null;
      if (!live || !body) return;
      setWall(body.items);
      setData((d) => (d ? { ...d, stats: body.stats } : d));
    };
    void refresh();
    const t = setInterval(refresh, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  const more = data ? items.length < data.total : false;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && !loading && setWant({ params, offset: items.length }), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, loading, items.length, params]);

  const stats = data?.stats;
  const filtered = Boolean(q || county || sport || vector);
  const vectorFacets = data?.facets.vectors ?? [];
  const vectorCount = (k: VectorKind) => vectorFacets.find((f) => f.name === k)?.n ?? 0;
  const grouped = sort === "vector";

  return (
    <>
      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <section className="m-stor relative flex flex-col justify-end overflow-hidden p-6 min-[900px]:p-7 lg:min-h-[200px]">
          <LogoWall items={wall} onPick={setOpen} />
          <div className="relative">
            <p className="m-oga-utan">Klubbar</p>
            <p className="m-varde m-num mt-2 lg:mt-3">{stats ? num.format(stats.clubs) : "–"}</p>
          </div>
        </section>
        <div className="grid grid-cols-3 gap-[14px] lg:grid-cols-1">
          <Stat label="Län" value={stats?.counties} />
          <Stat label="Idrotter" value={stats?.sports} />
          <Stat label="Uppdaterat" value={stats ? new Date(stats.builtAt).toLocaleDateString("sv-SE", { day: "numeric", month: "short" }) : undefined} />
        </div>
      </div>

      <div className="mt-2 flex flex-col gap-[14px] lg:flex-row lg:items-start">
        <aside className="hidden w-[260px] shrink-0 gap-[14px] overscroll-contain rounded-[var(--m-r)] lg:sticky lg:top-4 lg:grid lg:max-h-[calc(100dvh-32px)] lg:overflow-y-auto [scrollbar-width:thin]">
          {vectorFacets.length > 0 && <FacetBars title="Klubbmärke" facets={vectorFacets} value={vector} onPick={setVector} label={(k) => VECTOR_LABEL[k as VectorKind]?.title ?? k} />}
          <FacetBars title="Län" facets={data?.facets.counties ?? []} value={county} onPick={setCounty} />
          <div className="m-kort p-4">
            <p className="m-oga-utan mb-3 px-1">Idrott</p>
            <div className="m-val [&_button]:h-8 [&_button]:px-3 [&_button]:text-[12.5px]">
              {(data?.facets.sports ?? []).slice(0, 24).map((f) => (
                <button key={f.name} type="button" onClick={() => setSport(sport === f.name ? "" : f.name)} aria-pressed={sport === f.name}>
                  {f.name}&nbsp;<span className="opacity-50">{num.format(f.n)}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <div className="sticky top-0 z-20 -mx-1 flex flex-col gap-2 bg-[var(--m-bg)]/95 px-1 py-2 backdrop-blur-xl min-[700px]:flex-row min-[700px]:items-center">
            <label className="m-sok h-11 w-full min-w-0 min-[700px]:w-auto min-[700px]:flex-1">
              <span className="sr-only">Sök förening</span>
              <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4 4" />
              </svg>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Sök förening, ort eller idrott" />
            </label>
            <div className="flex flex-wrap gap-2 min-[700px]:flex-nowrap">
              {vectorFacets.length > 0 && (
                <select value={vector} onChange={(e) => setVector(e.target.value)} aria-label="Klubbmärke" className="m-in w-auto min-w-0 basis-full rounded-full bg-[var(--m-surface)] text-[13.5px] min-[700px]:basis-auto lg:hidden">
                  <option value="">Alla klubbmärken</option>
                  {vectorFacets.map((f) => (
                    <option key={f.name} value={f.name}>
                      {VECTOR_LABEL[f.name].title} ({num.format(f.n)})
                    </option>
                  ))}
                </select>
              )}
              <select value={county} onChange={(e) => setCounty(e.target.value)} aria-label="Län" className="m-in w-auto min-w-0 flex-1 rounded-full bg-[var(--m-surface)] text-[13.5px] lg:hidden">
                <option value="">Alla län</option>
                {(data?.facets.counties ?? []).map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.name} ({num.format(f.n)})
                  </option>
                ))}
              </select>
              <select value={sport} onChange={(e) => setSport(e.target.value)} aria-label="Idrott" className="m-in w-auto min-w-0 flex-1 rounded-full bg-[var(--m-surface)] text-[13.5px] lg:hidden">
                <option value="">Alla idrotter</option>
                {(data?.facets.sports ?? []).map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.name} ({num.format(f.n)})
                  </option>
                ))}
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sortering" className="m-in w-auto min-w-0 flex-1 rounded-full bg-[var(--m-surface)] text-[13.5px] min-[700px]:flex-none">
                {SORT.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex min-h-8 items-center gap-1.5 pb-1">
            <span className="m-dam m-num ml-auto shrink-0 pl-3">{data ? `${num.format(data.total)} träffar` : ""}</span>
            {filtered && (
              <button
                type="button"
                onClick={() => {
                  setText("");
                  setCounty("");
                  setSport("");
                  setVector("");
                }}
                className="m-lank shrink-0 px-3"
              >
                Rensa
              </button>
            )}
          </div>

          {error && (
            <p role="alert" className="m-fel m-kort mt-3 px-5 py-4">
              {error}
            </p>
          )}
          <ul className="mt-2 grid grid-cols-2 gap-[14px] min-[640px]:grid-cols-3 min-[1100px]:grid-cols-4 2xl:grid-cols-5">
            {items.flatMap((c, i) => [
              ...(grouped && (i === 0 || kindOf(items[i - 1]) !== kindOf(c)) ? [<GroupHeading key={`grupp-${kindOf(c)}`} kind={kindOf(c)} n={vectorCount(kindOf(c))} first={i === 0} />] : []),
              <li key={c.id} className="min-w-0">
                <Card club={c} onOpen={() => setOpen(c)} />
              </li>,
            ])}
            {loading && items.length === 0 && Array.from({ length: 12 }, (_, i) => <li key={i} className="m-kort aspect-[4/4.4] animate-pulse" />)}
          </ul>
          {!loading && data && items.length === 0 && <p className="m-tomt m-kort mt-3 text-center">Inga föreningar matchar filtret.</p>}
          <div ref={sentinel} className="h-10" />
        </div>
      </div>

      <AnimatePresence>{open && <Drawer key={open.id} club={open} onClose={() => setOpen(null)} />}</AnimatePresence>
    </>
  );
}

function Stat({ label, value }: { label: string; value?: number | string }) {
  return (
    <div className="m-kort min-w-0 px-3.5 py-4 min-[900px]:px-5">
      <span className="m-oga-utan block truncate tracking-[0.1em] min-[700px]:tracking-[0.16em]">{label}</span>
      <span className="m-tal m-num mt-2 block truncate text-[22px] min-[700px]:text-[28px]">{value === undefined ? "–" : typeof value === "number" ? num.format(value) : value}</span>
    </div>
  );
}

/** De senast hämtade klubbmärkena glider förbi i det mörka kortet. */
function LogoWall({ items, onPick }: { items: ClubItem[]; onPick: (c: ClubItem) => void }) {
  if (items.length < 8) return null;
  const rows = [items.filter((_, i) => i % 2 === 0), items.filter((_, i) => i % 2 === 1)];
  return (
    <div className="absolute inset-y-0 right-0 hidden w-[62%] flex-col justify-center gap-3 [mask-image:linear-gradient(90deg,transparent,#000_40%)] min-[1100px]:flex" aria-hidden>
      {rows.map((row, r) => (
        <div key={r} className="flex w-max gap-3" style={{ animation: `nw-wall ${60 + r * 14}s linear infinite${r ? " reverse" : ""}` }}>
          {[...row, ...row].map((c, i) => (
            <button key={`${c.id}-${i}`} type="button" tabIndex={-1} onClick={() => onPick(c)} className="flex h-[84px] w-[108px] shrink-0 items-center justify-center rounded-[var(--m-r-sm)] p-3 transition-transform duration-300 hover:scale-[1.04]" style={{ background: backdrop(c) }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={asset(c, "logo.png")} alt="" className="max-h-full max-w-full object-contain" loading="lazy" />
            </button>
          ))}
        </div>
      ))}
      <style>{"@keyframes nw-wall{from{transform:translateX(0)}to{transform:translateX(-50%)}}@media (prefers-reduced-motion:reduce){[style*='nw-wall']{animation:none!important}}"}</style>
    </div>
  );
}

function FacetBars({ title, facets, value, onPick, label = (n) => n }: { title: string; facets: Facet[]; value: string; onPick: (v: string) => void; label?: (name: string) => string }) {
  const max = Math.max(1, ...facets.map((f) => f.n));
  return (
    <div className="m-kort p-4">
      <div className="mb-3 flex items-baseline justify-between px-1">
        <p className="m-oga-utan">{title}</p>
        {value && (
          <button type="button" onClick={() => onPick("")} className="m-lank text-[12.5px]">
            Alla
          </button>
        )}
      </div>
      <ul className="space-y-0.5">
        {facets.map((f) => (
          <li key={f.name}>
            <button type="button" onClick={() => onPick(value === f.name ? "" : f.name)} aria-pressed={value === f.name} className={`group relative flex h-8 w-full items-center justify-between gap-2 overflow-hidden rounded-[10px] px-2.5 text-left text-[13px] ${value && value !== f.name ? "opacity-45 hover:opacity-100" : ""}`}>
              <span className={`absolute inset-y-0 left-0 rounded-[10px] transition-[width] duration-500 ${value === f.name ? "bg-[var(--m-ink)]" : "bg-[var(--m-tint)] group-hover:bg-[var(--m-gra-bg)]"}`} style={{ width: value === f.name ? "100%" : `${(f.n / max) * 100}%` }} />
              <span className={`relative truncate font-medium ${value === f.name ? "text-[var(--m-on-ink)]" : ""}`}>{label(f.name)}</span>
              <span className={`m-num relative ${value === f.name ? "text-[var(--m-on-ink)]" : "text-[var(--m-muted)]"}`}>{num.format(f.n)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Rubriken över varje grupp när listan visar de godkända märkena först. */
function GroupHeading({ kind, n, first }: { kind: VectorKind; n: number; first: boolean }) {
  const g = VECTOR_LABEL[kind];
  return (
    <li className={`col-span-full flex items-center gap-2.5 px-1 ${first ? "pt-1" : "pt-6"}`}>
      <h2 className="m-rubrik2">{g.title}</h2>
      <span className="m-marke m-num">{num.format(n)}</span>
    </li>
  );
}

const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

function Card({ club: c, onOpen }: { club: ClubItem; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="m-kort m-kort-lyft group block w-full overflow-hidden p-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--m-ink)]">
      <span className="m-bild relative aspect-[4/3]" style={c.onDark ? { background: backdrop(c) } : undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={mark(c)} alt={`${c.name} – klubbmärke`} loading="lazy" className="absolute inset-0 m-auto h-auto w-auto max-h-[58%] max-w-[64%] translate-y-[5%] object-contain transition-transform duration-300 group-hover:scale-[1.04]" />
        {c.platform && <span className="m-marke absolute left-2 top-2 h-[22px] px-2 text-[11px]">{c.platform}</span>}
        {approved(c) && <span className="m-marke m-gron absolute right-2 top-2 h-[22px] px-2 text-[11px]">Vektor</span>}
        {c.colors && c.colors.length > 0 && (
          <span className="absolute inset-x-0 bottom-0 flex h-1.5">
            {c.colors.map((hex) => (
              <span key={hex} className="flex-1" style={{ background: hex }} />
            ))}
          </span>
        )}
      </span>
      <span className="flex items-center gap-2 px-2 pb-1.5 pt-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-bold leading-tight tracking-[-0.01em]">{c.name}</span>
          <span className="mt-1 block truncate text-[12.5px] text-[var(--m-muted)]">{[c.municipality, c.sport].filter(Boolean).join(" · ") || c.org}</span>
        </span>
        <span className="m-rund hidden h-8 w-8 group-hover:translate-x-[3px] group-hover:bg-[var(--m-ink)] group-hover:text-[var(--m-on-ink)] group-hover:shadow-none min-[640px]:grid" aria-hidden>
          <Pil />
        </span>
      </span>
    </button>
  );
}

function Drawer({ club, onClose }: { club: ClubItem; onClose: () => void }) {
  const [d, setD] = useState<ClubDetail | null>(null);
  const [copied, setCopied] = useState("");
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let live = true;
    void fetch(`${API}/${club.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => live && setD(body));
    close.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => {
      live = false;
      window.removeEventListener("keydown", key);
    };
  }, [club.id, onClose]);

  const c = d ?? club;
  const copy = (hex: string) => {
    void navigator.clipboard?.writeText(hex);
    setCopied(hex);
    setTimeout(() => setCopied(""), 1400);
  };
  const facts: [string, string][] = d
    ? (
        [
          ["Län", d.county],
          ["Kommun", d.municipality],
          ["Idrott", d.sport],
          ["Organisation", d.org],
          ["Organisationsnummer", d.orgNr],
          ["Grundad", d.founded ?? ""],
        ] as [string, string][]
      ).filter(([, v]) => v)
    : [];

  return (
    <>
      <motion.div className="m-skugga animate-none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} onClick={onClose} />
      <motion.aside
        role="dialog"
        aria-modal="true"
        aria-label={c.name}
        className="m-ruta animate-none p-0"
        initial={{ x: 24, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: 24, opacity: 0 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="relative">
          {c.hero ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={asset(c, "bild.jpg")} alt="" className="h-[170px] w-full object-cover" />
          ) : (
            <div className="h-[110px] w-full" style={{ background: c.colors?.[0] ? `linear-gradient(120deg, ${c.colors[0]}, ${c.colors[1] ?? mix(c.colors[0], 0, 0.4)})` : "var(--m-tint)" }} />
          )}
          <button ref={close} type="button" onClick={onClose} aria-label="Stäng" className="m-rund m-kryss absolute right-4 top-4 bg-[var(--m-surface)] hover:bg-[var(--m-surface)]">
            <Kryss />
          </button>
        </div>
        <div className="px-7 pb-8">
          <div className="relative -mt-12 flex gap-2.5">
            <LogoTile club={c} bg={c.onDark ? "#1D1D1F" : "var(--m-bild)"} />
            {c.colors?.[0] && <LogoTile club={c} bg={c.colors[0]} />}
          </div>
          <h2 className="m-rut-titel mt-5">{c.name}</h2>
          <p className="m-dam mt-1.5">{[c.municipality, c.county && `${c.county} län`, c.sport].filter(Boolean).join(" · ")}</p>

          <div className="mt-5 flex flex-wrap gap-2 empty:hidden">
            <Konceptlank flik={false} href={`/newwave/klubbar/${c.id}`} className="m-knapp m-liten">
              Wordmarks och förhandsvisning för klubben
            </Konceptlank>
            <Konceptlank flik={false} href={`/newwave/klubbar/${c.id}/butik`} className="m-knapp-tyst m-liten">
              Klubbens butik
            </Konceptlank>
          </div>

          {d?.url && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Chip href={d.url}>
                {d.host}
                {d.platform ? ` · ${d.platform}` : ""}
              </Chip>
              {d.shop && <Chip href={d.shop}>Klubbshop</Chip>}
              {Object.entries(d.socialLinks ?? {}).map(([k, href]) => (
                <Chip key={k} href={href}>
                  {SOCIAL[k] ?? k}
                </Chip>
              ))}
            </div>
          )}

          {c.vector && <VectorNote club={c} />}

          {d?.description && <p className="m-dam mt-5">{d.description}</p>}

          {d?.colorInfo && d.colorInfo.length > 0 && (
            <Section title="Färger">
              <div className="grid grid-cols-4 gap-2">
                {d.colorInfo.map((x) => (
                  <button key={x.hex} type="button" onClick={() => copy(x.hex)} className="group text-left" title="Kopiera färgkoden">
                    <span className="block aspect-square rounded-[var(--m-r-sm)] shadow-[inset_0_0_0_1px_var(--m-line)] transition-transform group-hover:scale-[1.03]" style={{ background: x.hex }} />
                    <span className="mt-1.5 block font-[family-name:var(--m-mono)] text-[11px]">{copied === x.hex ? "Kopierad" : x.hex}</span>
                    <span className="block text-[11px] text-[var(--m-muted)]">{x.source}</span>
                  </button>
                ))}
              </div>
            </Section>
          )}

          {/* Klubbens egna färger och instruktion till halsduksagenten och klubbagenten (`ClubProfileEditor`). */}
          <ClubProfileEditor id={c.id} scraped={d?.colorInfo?.map((x) => x.hex) ?? c.colors ?? []} />

          {d?.fonts && (d.fonts.heading || d.fonts.body) && (
            <Section title="Typsnitt på webbplatsen">
              <dl className="m-uppgifter">
                {[
                  ["Rubriker", d.fonts.heading],
                  ["Brödtext", d.fonts.body],
                ]
                  .filter(([, f]) => f)
                  .map(([k, f]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd className="truncate">{f}</dd>
                    </div>
                  ))}
              </dl>
            </Section>
          )}

          {facts.length > 0 && (
            <Section title="Fakta">
              <dl className="m-uppgifter">
                {facts.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}

          {d && (
            <p className="m-dam mt-6 text-[12px]">
              Klubbmärket hämtades från {d.logoInfo.source}
              {d.logoInfo.vector ? " (vektor)" : ""}. 
              Säkerhet att webbplatsen är föreningens: {d.confidence} %.{d.at ? ` Hämtad ${new Date(d.at).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : ""}
            </p>
          )}
        </div>
      </motion.aside>
    </>
  );
}

/** Hur det gick när märket ritades om; den godkända vektorn går att ladda ner. */
function VectorNote({ club: c }: { club: ClubItem }) {
  const v = c.vector!;
  const g = VECTOR_LABEL[v.k];
  if (v.k !== "godkand")
    return (
      <div className="mt-5 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
        <span className="m-marke m-orange">{g.title}</span>
        <p className="m-dam mt-2">{g.text}</p>
      </div>
    );
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
      <div className="min-w-0 flex-1">
        <span className="m-marke m-gron">Godkänt som vektor</span>
        <p className="m-dam mt-2">{[v.n && `${v.n} färger`, v.m !== undefined && (v.m < 0.0005 ? "ingen mätbar avvikelse från originalet" : `avviker ${share(v.m)} från originalet`)].filter(Boolean).join(" · ")}</p>
      </div>
      <a href={vectorAsset(c.id, v.at, "vektor.svg")} download={`${c.id}.svg`} className="m-knapp m-liten">
        Ladda ner SVG
      </a>
    </div>
  );
}

function LogoTile({ club, bg }: { club: ClubItem; bg: string }) {
  return (
    <div className="flex h-[104px] w-[132px] items-center justify-center rounded-[var(--m-r-sm)] p-3.5 shadow-[0_0_0_1px_var(--m-line),0_12px_30px_-18px_var(--m-djup)]" style={{ background: bg }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={mark(club)} alt={`${club.name} – klubbmärke`} className="max-h-full max-w-full object-contain" />
    </div>
  );
}

function Chip({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="m-knapp-tyst m-liten min-h-8 px-3.5 text-[12.5px]">
      {children}
    </a>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h3 className="m-oga-utan mb-3">{title}</h3>
      {children}
    </section>
  );
}
