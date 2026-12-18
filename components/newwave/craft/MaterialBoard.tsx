"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { nwProduct } from "@/lib/newwave/catalog";
import type { CraftMaterial } from "@/lib/newwave/craft";
import { parseMaterialQuery } from "@/lib/newwave/craftQuery";
import { Kryss } from "@/components/newwave/mall/Ruta";
import { StudioButton } from "../studio/StudioButton";
import { Chevron } from "./Fold";
import { STATUS_MARKE } from "./mall";
import { Crest, MaterialThumb, materialImage, fmtDate } from "./parts";
import { SearchBox, Toast } from "./SearchBox";

type BoardClub = { id: string; name: string; colors: [string, string]; logo?: string; logoDark?: string; region: string; sports: string[]; city: string };

const PERIODS = { "30": "30 dagar", "90": "90 dagar", alla: "All tid" } as const;
type Period = keyof typeof PERIODS;
type Tab = "alla" | "granskas" | "väntar" | "godkänd" | "ändring" | "stoppad";
const TABS: [Tab, string][] = [
  ["alla", "Alla"],
  ["granskas", "Hos Craft"],
  ["väntar", "Väntar"],
  ["godkänd", "Godkända"],
  ["ändring", "Ändras"],
  ["stoppad", "Stoppade"],
];
const DAY = 86_400_000;

const tabOf = (m: CraftMaterial): Tab => (m.gate === "släppt" ? m.status : m.gate);
const scoreCls = (s: number) => (s >= 8 ? "m-gron" : s >= 7 ? "bg-[var(--m-surface)] text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line)]" : "m-gul");

function Select<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <label className="relative min-w-0">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="h-[42px] w-full cursor-pointer appearance-none truncate rounded-[var(--m-r-pill)] border-0 bg-[var(--m-surface)] pl-4 pr-9 text-[13.5px] font-semibold text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line)] outline-none focus:shadow-[inset_0_0_0_2px_var(--m-accent)]"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--m-muted)]">
        <Chevron open={false} className="h-3 w-3" />
      </span>
    </label>
  );
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="text-[13px]">
      <div className="flex justify-between">
        <span className="text-[var(--m-muted)]">{label}</span>
        <span className="font-semibold tabular-nums">{value}</span>
      </div>
      <div className="mt-1.5 h-1.5 rounded-full bg-[var(--m-tint)]">
        <div className={`h-full rounded-full ${value >= 7 ? "bg-[var(--m-ink)]" : "bg-[var(--m-orange)]"}`} style={{ width: `${value * 10}%` }} />
      </div>
    </div>
  );
}

function Drawer({ m, club, onClose, onGate }: { m: CraftMaterial; club?: BoardClub; onClose: () => void; onGate: (gate: "släppt" | "stoppad") => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Esc i designstudion stänger bara studion.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".cz-wrap") && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const products = m.products.map(nwProduct).filter((p) => p !== undefined);

  async function gate(g: "släppt" | "stoppad") {
    setBusy(true);
    await onGate(g).finally(() => setBusy(false));
  }

  return createPortal(
    <>
      <div className="m-skugga" aria-hidden onClick={onClose} />
      <div className="m-ruta m-ruta-bred" role="dialog" aria-modal="true" aria-label={m.title}>
        <div className="m-rut-huvud items-start">
          <div className="min-w-0">
            <p className="m-oga-utan">
              {m.kind} · {m.occasion} · {fmtDate(m.createdAt)}
            </p>
            <h2 className="m-rut-titel mt-2 [overflow-wrap:anywhere]">{m.title}</h2>
            {club ? (
              <p className="mt-2.5 flex items-center gap-2 text-[14px]">
                <Crest name={club.name} logo={club.logo} colors={club.colors} size={22} />
                {club.name} · {m.from === "Craft" ? "från Craft" : "klubbens agent"}
              </p>
            ) : null}
          </div>
          <button type="button" onClick={onClose} aria-label="Stäng" className="m-rund m-kryss">
            <Kryss />
          </button>
        </div>

        <div className="m-bild aspect-[4/3] shadow-[inset_0_0_0_1px_var(--m-line)]">
          <MaterialThumb image={materialImage(m)} photo={m.photo} kind={m.kind} title={m.title} occasion={m.occasion} seed={m.id} club={club} />
        </div>

        <section className="mt-4 rounded-[var(--m-r-sm)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
          <div className="flex items-center justify-between gap-3">
            <p className="font-bold">Granskningsagenten</p>
            <span className={`m-marke h-7 text-[14px] tabular-nums ${scoreCls(m.review.score)}`}>{m.review.score.toLocaleString("sv-SE")}</span>
          </div>
          <p className="m-dam mt-1">{m.review.summary}</p>
          <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-3">
            <Bar label="Tryck" value={m.review.parts.realism} />
            <Bar label="Träffsäkerhet" value={m.review.parts.relevance} />
            <Bar label="Varumärke" value={m.review.parts.brandFit} />
            <Bar label="Säljbarhet" value={m.review.parts.sales} />
          </div>
          {m.review.flags.length ? (
            <ul className="mt-4 flex flex-col gap-1.5">
              {m.review.flags.map((f) => (
                <li key={f} className="rounded-[var(--m-r-sm)] bg-[var(--m-gul-bg)] px-3 py-2 text-[13px] text-[var(--m-gul)]">
                  {f}
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <p className="m-dam mt-4">
          {m.gate === "granskas"
            ? "Betyget är under klubbens gräns, så klubben har inte sett materialet än."
            : m.gate === "stoppad"
              ? "Craft stoppade materialet. Klubben ser det inte."
              : m.auto
                ? "Godkänt av autopiloten."
                : `Hos klubben: ${STATUS_MARKE[m.status].label.toLowerCase()}.`}
          {m.sold ? ` ${m.sold} sålda.` : ""}
        </p>

        {products.length ? (
          <>
            <p className="m-oga-utan mt-5">Produkter</p>
            <ul className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {products.map((p) => {
                const saved = m.designs?.[p.id];
                return (
                  <li key={p.id} className="min-w-0">
                    <StudioButton
                      productId={p.id}
                      art={{ light: club?.logo ?? null, dark: club?.logoDark ?? club?.logo ?? null, label: "klubbens logga" }}
                      initial={saved?.design}
                      color={saved?.color}
                      brandColor={club?.colors[0]}
                      target={{ kind: "craft", materialId: m.id }}
                      className="m-bild group relative block w-full text-left shadow-[inset_0_0_0_1px_var(--m-line)]"
                    >
                      {saved ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={saved.mockupUrl} alt="" className="aspect-square w-full object-contain" />
                      ) : (
                        <div className="aspect-square w-full">
                          <MaterialThumb image={p.photo} kind={m.kind} title={m.title} club={club} />
                        </div>
                      )}
                    </StudioButton>
                    <div className="m-dam mt-1.5 truncate text-[12.5px]">
                      {p.name}
                      {saved ? " · anpassad" : ""}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}

        <div className="mt-6 flex flex-wrap gap-2">
          {m.gate === "granskas" ? (
            <>
              <button type="button" disabled={busy} onClick={() => gate("släppt")} className="m-knapp">
                Släpp till klubben
              </button>
              <button type="button" disabled={busy} onClick={() => gate("stoppad")} className="m-knapp-tyst">
                Stoppa
              </button>
            </>
          ) : null}
          {m.gate === "stoppad" ? (
            <button type="button" disabled={busy} onClick={() => gate("släppt")} className="m-knapp-tyst">
              Släpp ändå
            </button>
          ) : null}
          {m.gate === "släppt" && m.products.length ? (
            <Link href={`/newwave/craft/skapa?fran=${m.id}`} className="m-knapp">
              Rulla ut till liknande klubbar
            </Link>
          ) : null}
        </div>
      </div>
    </>,
    document.querySelector(".nw-club") ?? document.body,
  );
}

export function MaterialBoard({
  materials,
  clubs,
  occasions: allOccasions,
  now,
  initial,
}: {
  materials: CraftMaterial[];
  clubs: BoardClub[];
  occasions: string[];
  now: number;
  initial: { klubb?: string; kalla?: string; q?: string };
}) {
  const router = useRouter();
  const [club, setClub] = useState(clubs.some((c) => c.id === initial.klubb) ? initial.klubb! : "alla");
  const [tab, setTab] = useState<Tab>("alla");
  const [source, setSource] = useState<"alla" | "Craft" | "Klubbens agent">(initial.kalla === "Craft" ? "Craft" : "alla");
  const [period, setPeriod] = useState<Period>("90");
  const [q, setQ] = useState(initial.q ?? "");
  const [limit, setLimit] = useState(24);
  const [open, setOpen] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const closeDrawer = useCallback(() => setOpen(null), []);

  const byId = useMemo(() => Object.fromEntries(clubs.map((c) => [c.id, c])), [clubs]);
  const meta = useMemo(
    () => ({ regions: [...new Set(clubs.map((c) => c.region))], sports: [...new Set(clubs.flatMap((c) => c.sports))], cities: [], clubs, occasions: allOccasions }),
    [clubs, allOccasions],
  );
  const query = parseMaterialQuery(q, meta);
  const effTab: Tab = query.gate ?? query.status ?? tab;

  const base = materials
    .filter((m) => club === "alla" || m.clubId === club)
    .filter((m) => !query.clubIds.length || query.clubIds.includes(m.clubId))
    .filter((m) => (query.from ?? source) === "alla" || m.from === (query.from ?? source))
    .filter((m) => period === "alla" || now - new Date(`${m.createdAt}T12:00:00Z`).getTime() <= Number(period) * DAY)
    .filter((m) => !query.occasions.length || query.occasions.includes(m.occasion))
    .filter((m) => !query.regions.length || query.regions.includes(byId[m.clubId]?.region))
    .filter((m) => !query.sports.length || query.sports.some((s) => byId[m.clubId]?.sports.includes(s)))
    .filter((m) => !query.lowScore || m.review.score < 7)
    .filter((m) => !query.flagged || m.review.flags.length > 0)
    .filter((m) => !query.text || `${m.title} ${m.occasion} ${byId[m.clubId]?.name}`.toLowerCase().includes(query.text));
  const shown = base.filter((m) => effTab === "alla" || tabOf(m) === effTab);
  const count = (t: Tab) => (t === "alla" ? base.length : base.filter((m) => tabOf(m) === t).length);
  const current = materials.find((m) => m.id === open);

  async function gate(id: string, g: "släppt" | "stoppad") {
    const res = await fetch("/api/v1/newwave/craft/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "gate", materialId: id, gate: g }) });
    setToast(res.ok ? (g === "släppt" ? "Släppt till klubben" : "Stoppat") : "Något gick fel");
    if (res.ok) {
      setOpen(null);
      router.refresh();
    }
  }

  return (
    <section className="grid gap-[14px]">
      <div className="m-verktyg">
        <SearchBox mall value={q} onChange={setQ} placeholder="Sök eller skriv t.ex. ”fars dag från Craft” eller ”låga betyg i Halland”" />
      </div>
      {query.labels.length ? (
        <p className="m-dam flex flex-wrap items-center gap-1.5">
          Tolkat som
          {query.labels.map((l) => (
            <span key={l} className="m-marke bg-[var(--m-ink)] text-[var(--m-on-ink)]">
              {l}
            </span>
          ))}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Select label="Klubb" value={club} onChange={setClub} options={[["alla", "Alla klubbar"], ...clubs.map((c) => [c.id, c.name] as [string, string])]} />
        <Select label="Avsändare" value={source} onChange={setSource} options={[["alla", "Alla avsändare"], ["Craft", "Från Craft"], ["Klubbens agent", "Klubbens agent"]]} />
        <span className="col-span-2 sm:col-span-1">
          <Select label="Period" value={period} onChange={setPeriod} options={Object.entries(PERIODS) as [Period, string][]} />
        </span>
      </div>

      <div className="m-verktyg">
        <div className="m-filter" role="group" aria-label="Status">
          {TABS.map(([t, l]) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTab(t);
                if (query.gate || query.status) setQ("");
              }}
              aria-pressed={effTab === t}
            >
              {l} <small className={t === "granskas" && count(t) && effTab !== t ? "text-[var(--m-orange)] opacity-100" : ""}>{count(t)}</small>
            </button>
          ))}
        </div>
      </div>

      <ul className="grid grid-cols-2 gap-[14px] sm:grid-cols-3 lg:grid-cols-4">
        {shown.slice(0, limit).map((m, i) => {
          const c = byId[m.clubId];
          const t = tabOf(m);
          return (
            <li key={m.id} className="m-upp min-w-0" style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
              <button type="button" onClick={() => setOpen(m.id)} className={`m-kort m-kort-lyft block h-full w-full p-2.5 text-left ${t === "granskas" ? "shadow-[inset_0_0_0_1.5px_var(--m-orange)]" : ""}`}>
                <div className="m-bild aspect-square">
                  <MaterialThumb image={materialImage(m)} photo={m.photo} kind={m.kind} title={m.title} occasion={m.occasion} seed={m.id} club={c} />
                  <span className={`absolute left-2 top-2 z-[1] ${t === "granskas" ? "m-marke bg-[var(--m-ink)] text-[var(--m-on-ink)]" : t === "stoppad" ? "m-marke m-gra" : m.auto ? "m-marke m-lila" : STATUS_MARKE[m.status].cls}`}>
                    {t === "granskas" ? "Hos Craft" : t === "stoppad" ? "Stoppad" : m.auto ? "Autopilot" : STATUS_MARKE[m.status].label}
                  </span>
                  {m.from === "Craft" ? <span className="m-marke absolute right-2 top-2 z-[1] bg-[var(--m-ink)] text-[var(--m-on-ink)]">Craft</span> : null}
                  <span className={`m-marke absolute bottom-2 right-2 z-[1] gap-1 tabular-nums ${scoreCls(m.review.score)}`}>
                    {m.review.flags.length ? <span aria-label="Varning">!</span> : null}
                    {m.review.score.toLocaleString("sv-SE")}
                  </span>
                </div>
                <span className="mt-3 block truncate px-1.5 font-semibold">{m.title}</span>
                <span className="m-dam block truncate px-1.5 text-[12.5px]">
                  {m.occasion} · {fmtDate(m.createdAt)}
                  {m.sold ? ` · ${m.sold} sålda` : ""}
                </span>
                {c ? (
                  <span className="mt-2 flex items-center gap-2 px-1.5 pb-1 text-[13px]">
                    <Crest name={c.name} logo={c.logo} colors={c.colors} size={20} />
                    <span className="truncate">{c.name}</span>
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 ? (
        <div className="m-kort">
          <p className="m-tomt border-t-0">Inget material matchar.</p>
        </div>
      ) : null}
      {shown.length > limit ? (
        <div className="text-center">
          <button type="button" className="m-knapp-tyst" onClick={() => setLimit(limit + 24)}>
            Visa fler ({shown.length - limit} kvar)
          </button>
        </div>
      ) : null}

      {current ? <Drawer m={current} club={byId[current.clubId]} onClose={closeDrawer} onGate={(g) => gate(current.id, g)} /> : null}
      <Toast message={toast} onClose={closeToast} />
    </section>
  );
}
