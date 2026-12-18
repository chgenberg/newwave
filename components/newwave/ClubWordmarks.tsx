"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { genitive } from "@/lib/newwave/newsletterHtml";
import { wordmarkUrl } from "@/lib/newwave/wordmark/spec";

type Issue = { id: string; level: "fel" | "varning" | "info"; text: string; fix: string };
type Prefs = { colors?: string[]; names?: { name1?: string; name2?: string }; favorites: string[]; approved?: { at: string; by: string }; updatedAt?: string };
type Loaded = { club: { id: string; name: string; logo?: string; colors: string[]; founded?: number; names: { name1: string; name2: string } }; prefs: Prefs; issues: Issue[] };
type Listed = { id: string; name: string; style: string };

const SHOWN = 12;
const MAX_FAV = 12;
const dateFmt = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "long", year: "numeric" });

async function put(clubId: string, body: unknown): Promise<{ prefs: Prefs; issues: Issue[] }> {
  const res = await fetch(`/api/v1/newwave/wordmark/club/${clubId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Kunde inte spara.");
  return json;
}

/**
 * Klubbens egna wordmarks: rätta namn och färger, välj favoriter och godkänn att Craft trycker dem. Det klubben
 * rättar gäller överallt där klubbens wordmarks ritas; ändras något efter godkännandet behöver det godkännas igen.
 */
export function ClubWordmarks({ clubId, colorsHref, className = "mt-4" }: { clubId: string; colorsHref?: string; className?: string }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [list, setList] = useState<Listed[]>([]);
  const [names, setNames] = useState({ name1: "", name2: "" });
  const [colors, setColors] = useState<string[]>([]);
  const [by, setBy] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const router = useRouter();

  const load = useCallback(async () => {
    const [club, templates] = await Promise.all([
      fetch(`/api/v1/newwave/wordmark/club/${clubId}`).then((r) => (r.ok ? (r.json() as Promise<Loaded>) : null)),
      fetch(`/api/v1/newwave/wordmark/templates?c=${clubId}`).then((r) => (r.ok ? r.json() : { templates: [] })),
    ]);
    return { club, templates: (templates.templates ?? []) as Listed[] };
  }, [clubId]);

  useEffect(() => {
    let live = true;
    load().then(({ club, templates }) => {
      if (!live || !club) return;
      setData(club);
      setList(templates);
      setNames({ name1: club.prefs.names?.name1 ?? "", name2: club.prefs.names?.name2 ?? "" });
      setColors(club.prefs.colors ?? club.club.colors.slice(0, 4));
    });
    return () => {
      live = false;
    };
  }, [load]);

  if (!data) return <p className={`m-dam ${className}`}>Hämtar wordmarken…</p>;
  const { club, prefs } = data;
  const version = encodeURIComponent(prefs.updatedAt ?? "");
  const favs = new Set(prefs.favorites);
  const shown = [...list.filter((t) => favs.has(t.id)), ...list.filter((t) => !favs.has(t.id))].slice(0, Math.max(SHOWN, favs.size));

  const save = async (body: unknown, done: string) => {
    setBusy(true);
    setMsg("");
    try {
      const r = await put(clubId, body);
      setData({ ...data, prefs: r.prefs, issues: r.issues });
      setMsg(done);
      // Sidan runt omkring (förhandsvisningar och mockups) ritas om med det klubben rättat.
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Kunde inte spara.");
    } finally {
      setBusy(false);
    }
  };
  const toggleFav = (id: string) => {
    const next = favs.has(id) ? prefs.favorites.filter((f) => f !== id) : [...prefs.favorites, id].slice(-MAX_FAV);
    void save({ favorites: next }, favs.has(id) ? "Borttagen från favoriterna" : "Sparad som favorit");
  };
  const ownColors = Boolean(prefs.colors);
  const colorsChanged = colors.length > 0 && JSON.stringify(colors) !== JSON.stringify(prefs.colors ?? club.colors.slice(0, 4));
  const issues = data.issues.filter((i) => i.level !== "info");

  return (
    <div className={`grid gap-[14px] ${className}`}>
      {prefs.approved ? (
        <div className="m-kort flex flex-wrap items-center justify-between gap-3 px-6 py-5">
          <div className="min-w-0 flex-1">
            <span className="m-marke m-gron">Godkänt för tryck</span>
            <p className="m-dam mt-2">{`${prefs.approved.by} godkände ${dateFmt.format(new Date(prefs.approved.at))}. Ändrar ni namn eller färger behöver det godkännas igen.`}</p>
          </div>
          <button type="button" disabled={busy} onClick={() => void save({ approve: null }, "Godkännandet är återkallat")} className="m-knapp-tyst m-liten">
            Återkalla
          </button>
        </div>
      ) : null}

      {issues.length ? (
        <section className="m-kort m-lista">
          <div className="m-list-huvud">
            <h3 className="m-rubrik2">Titta på det här</h3>
            <span className="m-antal">{issues.length}</span>
          </div>
          <ul>
            {issues.map((i) => (
              <li key={i.id} className="m-rad grid-cols-[minmax(0,1fr)] gap-1.5 py-3 sm:grid-cols-[120px_minmax(0,1fr)]">
                <span className={i.level === "fel" ? "m-marke m-rod" : "m-marke m-orange"}>{i.level === "fel" ? "Måste rättas" : "Kontrollera"}</span>
                <span className="min-w-0 text-[14px]">
                  {i.text} <span className="text-[var(--m-muted)]">{i.fix}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="m-kort grid gap-5 p-6 min-[760px]:grid-cols-2">
        <div className="min-w-0">
          <h3 className="m-rubrik2">Namnet</h3>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <label className="m-falt">
              <span className="m-falt-namn">Namn 1</span>
              <input value={names.name1} maxLength={30} placeholder={club.names.name1 || "—"} onChange={(e) => setNames((n) => ({ ...n, name1: e.target.value }))} />
            </label>
            <label className="m-falt">
              <span className="m-falt-namn">Namn 2</span>
              <input value={names.name2} maxLength={30} placeholder={club.names.name2 || "—"} onChange={(e) => setNames((n) => ({ ...n, name2: e.target.value }))} />
            </label>
          </div>
        </div>
        <div className="min-w-0">
          <h3 className="m-rubrik2">Färgerna</h3>
          {colorsHref ? (
            <p className="mt-4 text-[14px]">
              <Link href={colorsHref} className="m-lank">
                Ändra under Varumärke →
              </Link>
            </p>
          ) : (
            <>
              <p className="m-dam mt-1">{ownColors ? "Ni har rättat färgerna." : "Hämtade från er webbplats."}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {colors.map((c, i) => (
                  <span key={i} className="relative">
                    <input type="color" value={c} aria-label={`Färg ${i + 1}`} onChange={(e) => setColors((cs) => cs.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)))} className="h-11 w-12 cursor-pointer rounded-[12px] border-0 bg-[var(--m-surface)] p-1 shadow-[inset_0_0_0_1px_var(--m-line-2)]" />
                    {colors.length > 1 ? (
                      <button type="button" aria-label={`Ta bort färg ${i + 1}`} onClick={() => setColors((cs) => cs.filter((_, j) => j !== i))} className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-[var(--m-surface)] text-[12px] shadow-[0_1px_4px_var(--m-djup)]">
                        ×
                      </button>
                    ) : null}
                  </span>
                ))}
                {colors.length < 4 ? (
                  <button type="button" onClick={() => setColors((cs) => [...cs, "#111111"])} className="m-knapp-tyst m-liten">
                    + Färg
                  </button>
                ) : null}
                {ownColors ? (
                  <button type="button" disabled={busy} onClick={() => void save({ colors: null }, "Färgerna är återställda").then(() => setColors(club.colors.slice(0, 4)))} className="m-lank text-[var(--m-muted)]">
                    Återställ
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 min-[760px]:col-span-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void save({ names: names.name1 || names.name2 ? names : null, ...(colorsHref || !colorsChanged ? {} : { colors }) }, "Rättelserna är sparade")}
            className="m-knapp"
          >
            Spara rättelser
          </button>
          {msg ? (
            <p role="status" className="m-dam">
              {msg}
            </p>
          ) : null}
        </div>
      </section>

      <section className="grid gap-[14px]">
        <div className="mt-2 flex items-center justify-between gap-3">
          <h3 className="m-rubrik2">Välj favoriter</h3>
          {favs.size ? <span className="m-antal">{favs.size}</span> : null}
        </div>
        <ul className="grid grid-cols-2 gap-[14px] min-[700px]:grid-cols-3 min-[1100px]:grid-cols-4">
          {shown.map((t) => (
            <li key={t.id} className="min-w-0">
              <button
                type="button"
                aria-pressed={favs.has(t.id)}
                onClick={() => toggleFav(t.id)}
                disabled={busy}
                className="m-kort m-kort-lyft group relative block w-full p-2 text-left aria-pressed:shadow-[inset_0_0_0_2px_var(--m-ink)]"
              >
                <span className="m-bild aspect-[4/3] w-full bg-[var(--m-falt)]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- ritas per klubb */}
                  <img src={`${wordmarkUrl({ template: t.id, icon: true, ornament: true }, clubId, "light", 480)}&u=${version}`} alt={`${t.name} med ${club.name}`} loading="lazy" className="absolute inset-0 p-[9%]" />
                </span>
                <span className="mt-2 flex items-center justify-between gap-2 px-1.5 pb-1 text-[13.5px]">
                  <span className="truncate font-semibold">{t.name}</span>
                  <span aria-hidden className={`text-[16px] ${favs.has(t.id) ? "text-[var(--m-danger)]" : "text-[var(--m-muted)] group-hover:text-[var(--m-ink)]"}`}>
                    {favs.has(t.id) ? "♥" : "♡"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {!prefs.approved ? (
        <section className="m-kort mt-2 p-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="m-rubrik2">Godkänn</h3>
            <span className="m-marke m-gul">Inte godkänt än</span>
          </div>
          <label className="mt-3 flex items-start gap-2.5 text-[14px]">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 accent-[var(--m-ink)]" />
            Vi godkänner att Craft och New Wave trycker {genitive(club.name)} namn, märke och färger i de här wordmarken på klubbens produkter.
          </label>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input value={by} onChange={(e) => setBy(e.target.value)} maxLength={60} placeholder="Ert namn och roll, t.ex. Anna, kansliet" aria-label="Ert namn och roll" className="m-in w-[300px] max-w-full" />
            <button type="button" disabled={busy || !agree || by.trim().length < 2} onClick={() => void save({ approve: { by: by.trim() } }, "Tack! Wordmarken är godkända.")} className="m-knapp">
              Godkänn wordmarken
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
