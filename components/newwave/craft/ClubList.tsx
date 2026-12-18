"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import type { ClubRow } from "@/lib/newwave/craft";
import { ONBOARD_STEPS, parseClubQuery } from "@/lib/newwave/craftQuery";
import { Chevron } from "./Fold";
import { KLUBB_MARKE, STATUS_MARKE } from "./mall";
import { Crest, MaterialThumb, materialImage, Sparkline, fmtDate, fmtN } from "./parts";
import { SearchBox, Toast, useSavedViews } from "./SearchBox";

const SORTS = {
  aktiv: { label: "Senast aktiv", fn: (a: ClubRow, b: ClubRow) => (b.lastActive ?? "").localeCompare(a.lastActive ?? "") },
  material: { label: "Mest material", fn: (a: ClubRow, b: ClubRow) => b.stats.created30 - a.stats.created30 || b.stats.total - a.stats.total },
  salt: { label: "Mest sålt", fn: (a: ClubRow, b: ClubRow) => b.stats.sold - a.stats.sold },
  namn: { label: "Namn", fn: (a: ClubRow, b: ClubRow) => a.name.localeCompare(b.name, "sv") },
};
type Sort = keyof typeof SORTS;

const VIEWS = ["Aktiva", "Behöver en knuff", "Väntar på svar", "Uppstart pågår", "Autopilot av"];

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/v1/newwave/craft/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Något gick fel");
}

function Check({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-label={label} className="grid h-11 w-8 shrink-0 place-items-center">
      <span className={`grid h-[18px] w-[18px] place-items-center rounded-[6px] transition-colors ${on ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "bg-[var(--m-surface)] shadow-[inset_0_0_0_1.5px_var(--m-line-2)]"}`}>
        {on ? (
          <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden>
            <path d="m2.5 6.2 2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : null}
      </span>
    </button>
  );
}

/** Ett litet kort i den utfällda raden. */
const RUTA = "rounded-[var(--m-r-sm)] bg-[var(--m-surface)] shadow-[inset_0_0_0_1px_var(--m-line)]";

function ClubDetail({ r, onDone }: { r: ClubRow; onDone: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const missing = ONBOARD_STEPS.filter((_, i) => !r.onboarding.steps[i]);

  async function run(body: Record<string, unknown>, msg: string) {
    setBusy(true);
    try {
      await post(body);
      onDone(msg);
    } catch (e) {
      onDone(e instanceof Error ? e.message : "Något gick fel");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="m-upp border-t border-[var(--m-line)] px-4 py-5 sm:px-6">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          ["Material totalt", fmtN(r.stats.total)],
          ["Väntar på svar", r.stats.pending ? `${r.stats.pending} · ${r.stats.oldestPending} d` : "0"],
          ["Snittbetyg", r.stats.avgScore.toLocaleString("sv-SE")],
          ["Till föreningen", `${fmtN(r.stats.revenue)} kr`],
        ].map(([l, v]) => (
          <div key={l} className={`${RUTA} min-w-0 px-4 py-3.5`}>
            <div className="m-oga-utan truncate">{l}</div>
            <div className="mt-2 truncate text-[20px] font-extrabold tracking-[-0.03em] tabular-nums">{v}</div>
          </div>
        ))}
      </div>

      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
        <div className={`${RUTA} p-4`}>
          <div className="flex items-center justify-between gap-3">
            <p className="font-bold">Uppstart</p>
            <p className="m-dam tabular-nums">
              {r.onboarding.done} av {ONBOARD_STEPS.length}
            </p>
          </div>
          <div className="mt-3 flex gap-1" aria-hidden>
            {r.onboarding.steps.map((ok, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${ok ? "bg-[var(--m-ink)]" : "bg-[var(--m-line-2)]"}`} />
            ))}
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[13px]">
            {ONBOARD_STEPS.map((s, i) => (
              <li key={s} className={r.onboarding.steps[i] ? "" : "text-[var(--m-muted)]"}>
                {r.onboarding.steps[i] ? "✓" : "○"} {s}
              </li>
            ))}
          </ul>
          {missing.length ? (
            r.onboarding.linkSent ? (
              <p className="m-dam mt-3">Uppstartslänk skickad – väntar på {missing.join(" och ").toLowerCase()}.</p>
            ) : (
              <button type="button" disabled={busy} onClick={() => run({ action: "onboard", clubIds: [r.id] }, "Uppstartslänk skickad")} className="m-knapp m-liten mt-3">
                Skicka uppstartslänk
              </button>
            )
          ) : null}
        </div>

        <div className={`${RUTA} p-4`}>
          <div className="flex items-center justify-between gap-3">
            <p className="font-bold">Autopilot</p>
            <button
              type="button"
              role="switch"
              aria-checked={r.settings.autopilot}
              aria-label="Autopilot"
              disabled={busy}
              onClick={() => run({ action: "autopilot", clubIds: [r.id], on: !r.settings.autopilot }, r.settings.autopilot ? "Autopilot av" : "Autopilot på")}
              className="m-brytare"
            />
          </div>
          <div className="mt-3 flex items-center gap-3">
            <span className="m-oga-utan">Gräns</span>
            <div className="m-filter" role="group" aria-label="Lägsta betyg">
              {[6, 7, 8, 9].map((t) => (
                <button key={t} type="button" disabled={busy} aria-pressed={r.settings.threshold === t} onClick={() => run({ action: "threshold", clubId: r.id, threshold: t }, `Gräns ${t}`)} className="h-8 w-9 justify-center px-0 tabular-nums">
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {r.materials.length ? (
        <ul className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {r.materials.slice(0, 4).map((m) => (
            <li key={m.id} className={`${RUTA} min-w-0 p-2`}>
              <div className="m-bild aspect-square">
                <MaterialThumb image={materialImage(m)} photo={m.photo} kind={m.kind} title={m.title} occasion={m.occasion} seed={m.id} club={r} />
              </div>
              <div className="mt-2 truncate px-1 text-[13.5px] font-semibold">{m.title}</div>
              <p className="flex items-center justify-between gap-2 px-1 pb-1">
                <span className="m-dam truncate text-[12.5px]">
                  {m.occasion} · {fmtDate(m.createdAt)}
                </span>
                {m.gate === "granskas" ? <span className="m-marke shrink-0 bg-[var(--m-ink)] text-[var(--m-on-ink)]">Hos Craft</span> : <span className={`${STATUS_MARKE[m.status].cls} shrink-0`}>{STATUS_MARKE[m.status].label}</span>}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`${RUTA} m-dam mt-2.5 p-4`}>Inget material än.</p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={`/newwave/craft/skapa?klubb=${r.id}`} className="m-knapp m-liten">
          Skapa åt {r.name}
        </Link>
        <Link href={`/newwave/craft/material?klubb=${r.id}`} className="m-knapp-tyst m-liten">
          Allt material
        </Link>
        {r.dashboard ? (
          <Link href={r.dashboard} className="m-knapp-tyst m-liten">
            Klubbens dashboard
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/** Kolumnerna efter kryssrutan, lika i rubrikraden och raderna. */
const KOLUMNER = "grid-cols-[minmax(0,1fr)_36px] lg:grid-cols-[minmax(0,1fr)_96px_repeat(3,56px)_84px_36px]";

export function ClubList({ rows, initialQuery = "" }: { rows: ClubRow[]; initialQuery?: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initialQuery);
  const [sort, setSort] = useState<Sort>("aktiv");
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const views = useSavedViews("craft-club-views", VIEWS);
  const closeToast = useCallback(() => setToast(null), []);

  const meta = useMemo(
    () => ({ regions: [...new Set(rows.map((r) => r.region))], sports: [...new Set(rows.flatMap((r) => r.sports))], cities: [...new Set(rows.map((r) => r.city))], clubs: rows }),
    [rows],
  );
  const query = parseClubQuery(q, meta);

  const shown = rows
    .filter((r) => !query.statuses.length || query.statuses.includes(r.status))
    .filter((r) => !query.regions.length || query.regions.includes(r.region))
    .filter((r) => !query.cities.length || query.cities.includes(r.city))
    .filter((r) => !query.sports.length || query.sports.some((s) => r.sports.includes(s)))
    .filter((r) => !query.pending || r.stats.pending > 0)
    .filter((r) => !query.onboarding || r.onboarding.done < ONBOARD_STEPS.length)
    .filter((r) => !query.queue || r.stats.queue > 0)
    .filter((r) => query.autopilot === undefined || r.settings.autopilot === query.autopilot)
    .filter((r) => !query.text || `${r.name} ${r.city}`.toLowerCase().includes(query.text))
    .sort(SORTS[query.sort ?? sort].fn);

  const allPicked = shown.length > 0 && shown.every((r) => picked.includes(r.id));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  function done(msg: string) {
    setToast(msg);
    router.refresh();
  }

  async function bulk(body: Record<string, unknown>, msg: string) {
    setBusy(true);
    try {
      await post({ ...body, clubIds: picked });
      setPicked([]);
      done(msg);
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Något gick fel");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-[14px]">
      <div className="m-verktyg">
        <SearchBox mall value={q} onChange={setQ} placeholder="Sök, t.ex. ”inaktiva fotbollsklubbar i Halland”" />
        <label className="relative shrink-0 max-sm:w-full">
          <span className="sr-only">Sortera</span>
          <select
            value={query.sort ?? sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            disabled={Boolean(query.sort)}
            className="h-[42px] w-full cursor-pointer appearance-none rounded-[var(--m-r-pill)] border-0 bg-[var(--m-surface)] pl-4 pr-10 text-[13.5px] font-semibold text-[var(--m-ink)] shadow-[inset_0_0_0_1px_var(--m-line)] outline-none focus:shadow-[inset_0_0_0_2px_var(--m-accent)] disabled:opacity-60 sm:w-auto"
          >
            {Object.entries(SORTS).map(([k, s]) => (
              <option key={k} value={k}>
                {s.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--m-muted)]">
            <Chevron open={false} className="h-3 w-3" />
          </span>
        </label>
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

      <div className="m-verktyg">
        <div className="m-filter" role="group" aria-label="Vyer">
          {views.all.map((v) => {
            const on = q.toLowerCase() === v.toLowerCase();
            const egen = views.saved.includes(v);
            return (
              <span key={v} className="relative inline-flex">
                <button type="button" onClick={() => setQ(on ? "" : v)} aria-pressed={on} className={egen ? "pr-8" : ""}>
                  {v}
                </button>
                {egen ? (
                  <button type="button" onClick={() => views.remove(v)} aria-label={`Ta bort vyn ${v}`} className={`absolute right-1.5 top-1/2 h-6 w-6 -translate-y-1/2 justify-center px-0 text-[14px] ${on ? "text-[var(--m-on-ink)] hover:text-[var(--m-on-ink)]" : ""}`}>
                    ×
                  </button>
                ) : null}
              </span>
            );
          })}
        </div>
        {q.trim() && !views.all.some((v) => v.toLowerCase() === q.trim().toLowerCase()) ? (
          <button type="button" onClick={() => views.add(q.trim())} className="m-knapp-tyst m-liten">
            + Spara vy
          </button>
        ) : null}
      </div>

      <section className="m-kort m-lista">
        <div className="m-rad m-th grid-cols-[32px_minmax(0,1fr)] gap-2 pl-3 sm:pl-4">
          <Check on={allPicked} onClick={() => setPicked(allPicked ? [] : shown.map((r) => r.id))} label="Markera alla" />
          <div className={`grid items-center gap-x-4 ${KOLUMNER}`}>
            <span>
              Klubb <span className="normal-case tracking-normal">· {shown.length} av {rows.length}</span>
            </span>
            <span className="hidden lg:block">12 veckor</span>
            <span className="hidden text-right lg:block">30 d</span>
            <span className="hidden text-right lg:block">I butik</span>
            <span className="hidden text-right lg:block">Sålt</span>
            <span className="hidden lg:block">Status</span>
            <span />
          </div>
        </div>
        <ul>
          {shown.map((r) => {
            const isOpen = open === r.id;
            const on = picked.includes(r.id);
            const setup = r.onboarding.done < ONBOARD_STEPS.length;
            return (
              <li key={r.id}>
                <div className={`m-rad m-rad-klick grid-cols-[32px_minmax(0,1fr)] gap-2 py-0 pl-3 pr-0 sm:pl-4 ${on ? "shadow-[inset_3px_0_0_var(--m-accent)]" : ""}`}>
                  <Check on={on} onClick={() => toggle(r.id)} label={`Markera ${r.name}`} />
                  <button type="button" onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen} className={`grid min-h-[66px] min-w-0 items-center gap-x-4 gap-y-1.5 py-3 pr-4 text-left sm:pr-[22px] ${KOLUMNER}`}>
                    <span className="flex min-w-0 items-center gap-3">
                      <Crest name={r.name} logo={r.logo} colors={r.colors} size={36} />
                      <span className="min-w-0">
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 lg:flex-nowrap">
                          <span className="min-w-0 font-semibold lg:truncate">{r.name}</span>
                          {r.settings.autopilot ? (
                            <span title="Autopilot på" className="m-marke m-gra h-[22px] shrink-0 px-2 text-[11.5px]">
                              Autopilot
                            </span>
                          ) : null}
                          {setup ? (
                            <span title="Uppstart pågår" className="m-marke m-bla h-[22px] shrink-0 px-2 text-[11.5px] tabular-nums">
                              {r.onboarding.done}/{ONBOARD_STEPS.length}
                            </span>
                          ) : null}
                        </span>
                        <span className="m-dam block truncate">
                          {r.city} · {r.sports.join(", ")}
                        </span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 lg:hidden">
                          <span className={KLUBB_MARKE[r.status].cls}>{KLUBB_MARKE[r.status].label}</span>
                          <span className="m-dam tabular-nums">
                            {r.stats.created30} på 30 d · {r.stats.inShop} i butik · {fmtN(r.stats.sold)} sålt
                          </span>
                        </span>
                      </span>
                    </span>
                    <span className="hidden lg:block">
                      <Sparkline values={r.weekly} />
                    </span>
                    <span className="hidden text-right font-semibold tabular-nums lg:block">{r.stats.created30}</span>
                    <span className="hidden text-right tabular-nums lg:block">{r.stats.inShop}</span>
                    <span className="hidden text-right tabular-nums lg:block">{fmtN(r.stats.sold)}</span>
                    <span className={`${KLUBB_MARKE[r.status].cls} hidden lg:inline-flex`}>{KLUBB_MARKE[r.status].label}</span>
                    <span className="m-rund" aria-hidden>
                      <Chevron open={isOpen} />
                    </span>
                  </button>
                </div>
                {isOpen ? <ClubDetail r={r} onDone={done} /> : null}
              </li>
            );
          })}
        </ul>
        {shown.length === 0 ? <p className="m-tomt">Inga klubbar matchar.</p> : null}
      </section>

      {picked.length ? (
        <div className="m-upp sticky bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center gap-2 rounded-[var(--m-r)] bg-[var(--m-ink)] p-2 pl-5 text-[var(--m-on-ink)] shadow-[0_24px_50px_-18px_var(--m-djup)] min-[900px]:bottom-4">
          <span className="mr-auto text-[14px] font-semibold">{picked.length} valda</span>
          <Link href={`/newwave/craft/skapa?klubbar=${picked.join(",")}`} className="m-knapp m-liten bg-[var(--m-on-ink)] text-[var(--m-ink)]">
            Skicka kampanj
          </Link>
          <button type="button" disabled={busy} onClick={() => bulk({ action: "remind" }, `Påminde ${picked.length} klubbar`)} className="m-knapp m-liten hover:bg-[var(--m-ljus-stor)]">
            Påminn
          </button>
          <button type="button" disabled={busy} onClick={() => bulk({ action: "autopilot", on: true }, "Autopilot på")} className="m-knapp m-liten hover:bg-[var(--m-ljus-stor)]">
            Autopilot på
          </button>
          <button type="button" disabled={busy} onClick={() => bulk({ action: "autopilot", on: false }, "Autopilot av")} className="m-knapp m-liten hover:bg-[var(--m-ljus-stor)]">
            Av
          </button>
          <button type="button" onClick={() => setPicked([])} aria-label="Avmarkera" className="m-rund text-[var(--m-on-ink)] shadow-[inset_0_0_0_1px_var(--m-stor-line)]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      ) : null}

      <Toast message={toast} onClose={closeToast} />
    </section>
  );
}
