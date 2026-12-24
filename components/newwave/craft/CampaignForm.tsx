"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { CATEGORIES, NW_CATALOG } from "@/lib/newwave/catalog";
import { AgentStrip } from "./AgentStrip";
import { Pil } from "./mall";
import { Crest } from "./parts";
import type { Suggestion } from "@/lib/newwave/craftAgent";
import { SASONGEN } from "@/lib/newwave/craftCalendar";

export type PickClub = { id: string; name: string; city: string; region: string; sports: string[]; colors: [string, string]; logo?: string; live: boolean };
export type CalendarMonth = { label: string; items: { occasion: string; date: string; planned?: { title: string; scheduled: boolean; clubs: number } }[] };
export type Draft = { title?: string; occasion?: string; date?: string; brief?: string; products?: string[]; clubIds?: string[]; note?: string; sourceId?: string };
type Template = { occasion: string; title: string; brief: string; products: string[] };

const SEASON_OF = (m: number) => (m === 12 || m <= 2 ? "vinter" : m <= 5 ? "vår" : m <= 8 ? "sommar" : "höst");
const addDays = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const fmt = (iso: string) => new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00Z`));

/** Ett steg i formuläret som ett kort (mallen): rubriken, ett läge till höger (t.ex. ”3 valda”) och ett val bredvid det. */
function Step({ title, sub, children, aside }: { title: string; sub?: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="m-kort overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 pb-4 pt-[22px]">
        <h2 className="m-rubrik2">{title}</h2>
        {sub || aside ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {sub ? <span className="m-dam">{sub}</span> : null}
            {aside}
          </div>
        ) : null}
      </div>
      <div className="px-6 pb-6">{children}</div>
    </section>
  );
}

const Bock = () => (
  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden>
    <path d="m2.5 6.2 2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function CampaignForm({
  clubs,
  allowed,
  templates,
  calendar,
  today,
  initial = {},
  plan,
  approveAt = {},
  autoBrief,
  suggestions = [],
}: {
  clubs: PickClub[];
  allowed: string[];
  templates: Template[];
  calendar: CalendarMonth[];
  today: string;
  initial?: Draft;
  /** Ett tillfälle att planera, t.ex. från agentens "Planera kampanj": fylls i som ett klick i kalendern. */
  plan?: { occasion: string; date: string };
  /** Godkännandesidan per klubb som har egen dashboard, t.ex. `{ "asa-if": "/newwave/klubb/godkann" }`. */
  approveAt?: Record<string, string>;
  autoBrief?: string;
  suggestions?: Suggestion[];
}) {
  const [title, setTitle] = useState(initial.title ?? "");
  const [occasion, setOccasion] = useState(initial.occasion ?? "");
  const [date, setDate] = useState(initial.date ?? "");
  const [brief, setBrief] = useState(initial.brief ?? "");
  const [products, setProducts] = useState<string[]>(initial.products ?? []);
  const [picked, setPicked] = useState<string[]>(initial.clubIds ?? []);
  const [region, setRegion] = useState<string | null>(null);
  const [sport, setSport] = useState<string | null>(null);
  const [cat, setCat] = useState("Förslag");
  const [when, setWhen] = useState<"nu" | "senare">("nu");
  const [sendAt, setSendAt] = useState(addDays(today, 7));
  const [deadline, setDeadline] = useState("");
  const [remind, setRemind] = useState(true);
  const [ask, setAsk] = useState(autoBrief ?? "");
  const [thinking, setThinking] = useState(false);
  const [reasoning, setReasoning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ title: string; clubs: PickClub[]; sendAt?: string; approvals: Record<string, string> } | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const catalog = useMemo(() => NW_CATALOG.filter((p) => allowed.includes(p.id)), [allowed]);
  const regions = useMemo(() => [...new Set(clubs.map((c) => c.region))].sort(), [clubs]);
  const sports = useMemo(() => [...new Set(clubs.flatMap((c) => c.sports))].sort(), [clubs]);
  const visible = clubs.filter((c) => (!region || c.region === region) && (!sport || c.sports.includes(sport)));
  const allVisible = visible.length > 0 && visible.every((c) => picked.includes(c.id));
  const season = date ? SEASON_OF(Number(date.slice(5, 7))) : null;
  const suggested = [...new Set([...products, ...catalog.filter((p) => p.seasons.includes((season ?? SEASON_OF(new Date(`${today}T12:00:00Z`).getUTCMonth() + 1)) as never) && p.seasons.length < 4).map((p) => p.id)])].slice(0, Math.max(12, products.length));
  const shownProducts = cat === "Förslag" ? catalog.filter((p) => suggested.includes(p.id)) : catalog.filter((p) => cat === "Alla" || p.category === cat);
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  function apply(d: Draft) {
    if (d.title !== undefined) setTitle(d.title);
    if (d.occasion !== undefined) setOccasion(d.occasion);
    if (d.date !== undefined) setDate(d.date);
    if (d.brief !== undefined) setBrief(d.brief);
    if (d.products) setProducts(d.products.filter((id) => allowed.includes(id)));
    if (d.clubIds) setPicked(d.clubIds);
  }

  function fromCalendar(o: string, d: string) {
    const t = templates.find((x) => x.occasion === o);
    const m = Number(d.slice(5, 7));
    apply({
      occasion: o,
      date: d,
      title: t?.title ?? o,
      brief: t?.brief ?? `Material till ${o.toLowerCase()} i varje klubbs färger och ton.`,
      products: t?.products ?? catalog.filter((p) => p.seasons.includes(SEASON_OF(m) as never) && p.seasons.length < 4).slice(0, 3).map((p) => p.id),
    });
    setDeadline(addDays(d, -10) > today ? addDays(d, -10) : "");
    const send = addDays(d, -21);
    if (send > today) {
      setWhen("senare");
      setSendAt(send);
    }
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function fill(text = ask) {
    if (text.trim().length < 4) return;
    setThinking(true);
    setReasoning(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/newwave/craft/brief", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Agenten svarade inte");
      apply(json.draft);
      setReasoning(json.draft.reasoning);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Agenten svarade inte");
    } finally {
      setThinking(false);
    }
  }

  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    /* eslint-disable react-hooks/set-state-in-effect -- utkastet i adressen fylls i efter mount, som ett klick i kalendern */
    if (autoBrief) void fill(autoBrief);
    else if (plan) fromCalendar(plan.occasion, plan.date);
    else if (initial.title || initial.clubIds?.length) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps -- körs en gång per förifyllt utkast; formuläret får ny key när adressen ändras
  }, []);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/newwave/craft/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          occasion,
          date: date || undefined,
          brief,
          products,
          clubIds: picked,
          sendAt: when === "senare" ? sendAt : undefined,
          deadline: deadline || undefined,
          remind: Boolean(deadline) && remind,
          sourceId: initial.sourceId,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Något gick fel");
      setSent({ title, clubs: clubs.filter((c) => picked.includes(c.id)), sendAt: json.campaign.sendAt, approvals: json.campaign.approvals ?? {} });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Något gick fel");
    } finally {
      setBusy(false);
    }
  }

  if (sent)
    return (
      <div className="m-kort m-upp grid gap-6 p-6 sm:p-8">
        <div>
          <span className={sent.sendAt ? "m-marke m-bla" : "m-marke m-gron"}>{sent.sendAt ? "Schemalagd" : "Skickad"}</span>
          <h2 className="m-rubrik mt-4 text-[clamp(26px,3vw,36px)]">
            ”{sent.title}” <em>{sent.sendAt ? `når ${sent.clubs.length} klubbar ${fmt(sent.sendAt)}` : `ligger hos ${sent.clubs.length} klubbar`}</em>
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {sent.clubs.slice(0, 12).map((c) => (
            <span key={c.id} className="m-etikett gap-2 py-1 pl-1 font-sans text-[13px] font-semibold tracking-normal text-[var(--m-ink)]">
              <Crest name={c.name} logo={c.logo} colors={c.colors} size={24} />
              {c.name}
            </span>
          ))}
          {sent.clubs.length > 12 ? <span className="m-dam self-center">+{sent.clubs.length - 12}</span> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={sent.sendAt ? "/newwave/craft/insikter" : "/newwave/craft/material?kalla=Craft"} className="m-knapp">
            {sent.sendAt ? "Se kampanjerna" : "Se kampanjmaterialet"}
          </Link>
          <Link href="/newwave/craft/skapa" className="m-knapp-tyst">
            Ny kampanj
          </Link>
        </div>
        {Object.entries(sent.approvals).flatMap(([clubId, approvalId]) => (approveAt[clubId] ? [[clubId, `${approveAt[clubId]}/${approvalId}`] as const] : [])).slice(0, 1).map(([clubId, href]) => (
          <Link key={clubId} href={href} className="m-rad m-rad-klick -mx-6 -mb-6 grid-cols-[minmax(0,1fr)_36px] rounded-b-[var(--m-r)] sm:-mx-8 sm:-mb-8 sm:px-8">
            <span className="font-semibold">Så ser det ut hos {sent.clubs.find((c) => c.id === clubId)?.name ?? "klubben"}</span>
            <Pil />
          </Link>
        ))}
      </div>
    );

  const ready = title.trim().length >= 2 && occasion.trim().length >= 2 && brief.trim().length >= 10 && products.length > 0 && picked.length > 0;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-[14px]">
      <AgentStrip suggestions={suggestions}>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void fill();
          }}
        >
          <input
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
            maxLength={400}
            placeholder="Beskriv kampanjen, t.ex. ”Vintermerch till innebandyklubbarna inför jul”"
            aria-label="Beskriv kampanjen"
            className="m-in min-w-0 rounded-[var(--m-r-pill)] px-5 text-[16px] sm:flex-1 sm:text-[14.5px]"
          />
          <button type="submit" disabled={thinking || ask.trim().length < 4} className="m-knapp">
            {thinking ? "Agenten tänker…" : "Fyll i åt mig"}
          </button>
        </form>
        {thinking ? <div className="m-vanta mt-3 h-[3px] rounded-full bg-[var(--m-tint)]" aria-hidden /> : null}
        {reasoning ? (
          <p className="m-upp mt-3 rounded-[var(--m-r-sm)] bg-[var(--m-tint)] px-4 py-3 text-[14px]">
            <span className="font-semibold">Agenten:</span> {reasoning}
          </p>
        ) : null}
      </AgentStrip>

      {initial.note ? <p className="m-kort px-6 py-4 text-[14.5px]">{initial.note}</p> : null}

      <section aria-label="Kampanjkalender" className="m-kort">
        <h2 className="m-rubrik2 px-6 pb-4 pt-[22px]">Kampanjkalender</h2>
        <div className="grid grid-cols-2 gap-2 px-6 pb-6 sm:grid-cols-3 lg:grid-cols-6">
          {calendar.map((m) => (
            <div key={m.label} className="min-w-0">
              <p className="m-oga-utan px-1">{m.label}</p>
              <ul className="mt-2.5 flex flex-col gap-1.5">
                {m.items.length === 0 ? <li className="m-dam px-1">Inget</li> : null}
                {m.items.map((it) =>
                  it.planned ? (
                    <li key={`${it.occasion}${it.date}`} title={`${it.planned.title} · ${it.planned.clubs} klubbar`} className="rounded-[var(--m-r-sm)] bg-[var(--m-ink)] px-3 py-2 text-[var(--m-on-ink)]">
                      <span className="block truncate text-[13px] font-semibold">{it.occasion}</span>
                      <span className="block truncate text-[11.5px] opacity-60">
                        {it.planned.scheduled ? "Schemalagd" : "Skickad"} · {it.planned.clubs} kl.
                      </span>
                    </li>
                  ) : (
                    <li key={`${it.occasion}${it.date}`}>
                      <button
                        type="button"
                        onClick={() => fromCalendar(it.occasion, it.date)}
                        aria-pressed={occasion === it.occasion && date === it.date}
                        className="w-full rounded-[var(--m-r-sm)] px-3 py-2 text-left shadow-[inset_0_0_0_1px_var(--m-line-2)] transition-colors hover:bg-[var(--m-hov)] aria-pressed:bg-[var(--m-tint)] aria-pressed:shadow-[inset_0_0_0_1.5px_var(--m-ink)]"
                      >
                        <span className="block truncate text-[13px] font-semibold">+ {it.occasion}</span>
                        <span className="block text-[11.5px] text-[var(--m-muted)]">{fmt(it.date)}</span>
                      </button>
                    </li>
                  ),
                )}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <div ref={formRef} className="grid scroll-mt-24 gap-[14px]">
        <Step title="Kampanjen">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_170px]">
            <div className="m-falt min-w-0">
              <label htmlFor="kampanj-titel">Titel</label>
              <input id="kampanj-titel" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Pappa på läktaren" />
            </div>
            <div className="m-falt min-w-0">
              <label htmlFor="kampanj-tillfalle">Tillfälle</label>
              <input id="kampanj-tillfalle" value={occasion} onChange={(e) => setOccasion(e.target.value)} maxLength={60} placeholder="Fars dag" />
            </div>
            <div className="m-falt min-w-0">
              <label htmlFor="kampanj-datum">Datum</label>
              <input id="kampanj-datum" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="m-falt mt-4">
            <label htmlFor="kampanj-brief">Brief till klubbarnas agenter</label>
            <textarea id="kampanj-brief" value={brief} onChange={(e) => setBrief(e.target.value)} maxLength={1200} rows={3} placeholder="Vad ska kampanjen säga och till vem?" className="resize-y" />
          </div>
        </Step>

        <Step
          title="Produkter"
          sub={[products.length ? `${products.length} valda` : "", season ? `säsong: ${season}` : ""].filter(Boolean).join(" · ") || undefined}
          aside={
            season ? (
              <button type="button" className="m-lank" onClick={() => setProducts(catalog.filter((p) => p.seasons.includes(season as never) && p.seasons.length < 4).slice(0, 4).map((p) => p.id))}>
                Föreslå för {SASONGEN[season]}
              </button>
            ) : null
          }
        >
          <div className="m-filter max-w-full">
            {["Förslag", "Alla", ...CATEGORIES.filter((c) => catalog.some((p) => p.category === c))].map((c) => (
              <button key={c} type="button" onClick={() => setCat(c)} aria-pressed={cat === c}>
                {c}
              </button>
            ))}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-2.5 min-[480px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-6">
            {shownProducts.map((p) => {
              const on = products.includes(p.id);
              const off = season && !p.seasons.includes(season as never);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setProducts(toggle(products, p.id))}
                    aria-pressed={on}
                    className={`relative w-full rounded-[var(--m-r-sm)] p-1.5 text-left transition-[box-shadow,opacity] ${on ? "shadow-[inset_0_0_0_2px_var(--m-ink)]" : "shadow-[inset_0_0_0_1px_var(--m-line)] hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]"} ${off && !on ? "opacity-45" : ""}`}
                  >
                    <span className="m-bild aspect-square">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.photo} alt="" loading="lazy" className="absolute inset-0" />
                    </span>
                    <span className="mt-1.5 block truncate px-1 text-[13px] font-semibold">{p.name}</span>
                    <span className="block truncate px-1 pb-0.5 text-[12px] text-[var(--m-muted)]">{p.priceSek} kr</span>
                    {on ? (
                      <span className="absolute right-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full bg-[var(--m-ink)] text-[var(--m-on-ink)]">
                        <Bock />
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </Step>

        <Step
          title="Klubbar"
          sub={picked.length ? `${picked.length} av ${clubs.length} valda` : undefined}
          aside={
            <button
              type="button"
              className="m-lank"
              onClick={() => setPicked(allVisible ? picked.filter((id) => !visible.some((c) => c.id === id)) : [...new Set([...picked, ...visible.map((c) => c.id)])])}
            >
              {allVisible ? "Avmarkera" : "Välj"} {region || sport ? "filtrerade" : "alla"}
            </button>
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="m-val" role="group" aria-label="Region">
              {regions.map((r) => (
                <button key={r} type="button" onClick={() => setRegion(region === r ? null : r)} aria-pressed={region === r}>
                  {r}
                </button>
              ))}
            </div>
            <span className="mx-1 hidden h-6 w-px bg-[var(--m-line-2)] sm:block" aria-hidden />
            <div className="m-val" role="group" aria-label="Sport">
              {sports.map((sp) => (
                <button key={sp} type="button" onClick={() => setSport(sport === sp ? null : sp)} aria-pressed={sport === sp}>
                  {sp}
                </button>
              ))}
            </div>
          </div>
          <ul className="-mx-6 -mb-6 mt-4 grid sm:grid-cols-2">
            {visible.map((c) => {
              const on = picked.includes(c.id);
              return (
                <li key={c.id} className="min-w-0">
                  <button type="button" onClick={() => setPicked(toggle(picked, c.id))} aria-pressed={on} className="m-rad m-rad-klick h-full grid-cols-[34px_minmax(0,1fr)_22px] aria-pressed:bg-[var(--m-tint)]">
                    <Crest name={c.name} logo={c.logo} colors={c.colors} size={34} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{c.name}</span>
                      <span className="m-dam block truncate">
                        {c.city} · {c.sports.join(", ")}
                      </span>
                    </span>
                    <span className={`grid h-[22px] w-[22px] place-items-center rounded-[7px] ${on ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "shadow-[inset_0_0_0_1.5px_var(--m-line-2)]"}`} aria-hidden>
                      {on ? <Bock /> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Step>

        <Step title="Utskick">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
            <div className="m-filter" role="group" aria-label="När">
              {(
                [
                  ["nu", "Skicka nu"],
                  ["senare", "Schemalägg"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setWhen(k)} aria-pressed={when === k}>
                  {l}
                </button>
              ))}
            </div>
            {when === "senare" ? (
              <div className="m-falt">
                <label htmlFor="kampanj-skickas">Skickas</label>
                <input id="kampanj-skickas" type="date" min={addDays(today, 1)} value={sendAt} onChange={(e) => setSendAt(e.target.value)} className="w-auto" />
              </div>
            ) : null}
            <div className="m-falt">
              <label htmlFor="kampanj-sista">Sista dag att godkänna</label>
              <input id="kampanj-sista" type="date" min={when === "senare" ? sendAt : today} value={deadline} onChange={(e) => setDeadline(e.target.value)} className="w-auto" />
            </div>
            {deadline ? (
              <label className="flex min-h-[44px] items-center gap-2.5 text-[14px]">
                <input type="checkbox" checked={remind} onChange={(e) => setRemind(e.target.checked)} className="h-4 w-4 accent-[var(--m-ink)]" />
                Påminn automatiskt tre dagar innan
              </label>
            ) : null}
          </div>
        </Step>
      </div>

      <div className="m-kort sticky bottom-4 z-10 flex items-center justify-between gap-3 p-2 pl-5 shadow-[inset_0_0_0_1px_var(--m-line),0_24px_50px_-24px_var(--m-djup)] sm:p-2.5 sm:pl-6">
        <p className="min-w-0 flex-1 truncate text-[14px]">
          {error ? (
            <span className="m-fel">{error}</span>
          ) : ready ? (
            `${products.length} produkter till ${picked.length} klubbar${when === "senare" ? ` · ${fmt(sendAt)}` : ""}`
          ) : (
            <span className="text-[var(--m-muted)]">Fyll i kampanj, produkter och klubbar</span>
          )}
        </p>
        <button type="button" disabled={!ready || busy} onClick={send} className="m-knapp shrink-0">
          {busy ? "Skickar…" : when === "senare" ? "Schemalägg" : picked.length === 1 ? "Skicka till 1 klubb" : picked.length ? `Skicka till ${picked.length} klubbar` : "Skicka"}
        </button>
      </div>
    </div>
  );
}
