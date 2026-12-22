"use client";

import { useShopadress } from "@/components/koppling/Shoplank";
import { useFar } from "@/components/newwave/Behorighet";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";

/**
 * "Replikera förra säsongen": en tidigare publicerad design förs över till den nya säsongen som en ny design – samma
 * mall eller en ny – till samma klubbar och produkter. Går förra designens produkter inte att välja längre (äldre
 * designer ligger på platshållarplagg; nu väljs bara New Waves blankplagg) förväljs säsongens förslag i stället.
 * Designen skapas och publiceras med klubbkollektionens routes
 * (POST /api/v1/craft/designs och /api/v1/craft/designs/[id]/publish, i omgångar om 250 klubbar). "Planera" sparar i
 * stället en plan som publiceras när dagen kommer.
 */

/** `skus`: säsongens föreslagna produkter (New Waves blankplagg). */
export type ReplicateSeason = { id: string; key: string; label: string; date: string; name: string; template: string; skus: string[] };
export type ReplicateSource = { id: string; name: string; type: "ordmall" | "fil"; template?: string; clubIds: string[]; skus: string[]; season?: string };

const SAME = "samma";
const BATCH = 250;

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Något gick fel.");
  return json;
}

type Props = { season: ReplicateSeason; sources: ReplicateSource[]; templates: { id: string; name: string }[]; products: { sku: string; name: string }[]; today: string };

/** Knappen, och formuläret i rutan från höger (mallen). */
export function Replicate(props: Props) {
  if (!props.sources.length) return null;
  return (
    <Ruta knapp={{ label: "Replikera förra säsongen", className: "m-knapp-tyst m-liten" }} titel={`Replikera till ${props.season.label.toLocaleLowerCase("sv-SE")}`} bred>
      <ReplicateForm {...props} />
    </Ruta>
  );
}

function ReplicateForm({ season, sources, templates, products, today }: Props) {
  const router = useRouter();
  // Förra säsongens design med samma säsong om det finns en, annars den senast publicerade.
  const first = sources.find((s) => s.season?.startsWith(`${season.key}-`) && s.season !== season.id) ?? sources[0];
  const [sourceId, setSourceId] = useState(first?.id ?? "");
  const source = sources.find((s) => s.id === sourceId);
  const [template, setTemplate] = useState(SAME);
  /** Förra designens produkter som går att välja nu, annars säsongens förslag. */
  const startSkus = (s?: ReplicateSource) => {
    const offered = (list: string[]) => list.filter((sku) => products.some((p) => p.sku === sku));
    const own = offered(s?.skus ?? []);
    return own.length ? own : offered(season.skus);
  };
  const [skus, setSkus] = useState<string[]>(() => startSkus(first));
  const [name, setName] = useState(season.name);
  const [date, setDate] = useState(season.date > today ? season.date : today);
  const [content, setContent] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const shopadress = useShopadress();
  const [done, setDone] = useState<{ text: string; shop?: string } | null>(null);

  const templateName = useMemo(() => new Map(templates.map((t) => [t.id, t.name])), [templates]);

  const pick = (id: string) => {
    setSourceId(id);
    setSkus(startSkus(sources.find((s) => s.id === id)));
  };

  /** Den nya designen, med klubbkollektionens route. Samma uppladdade fil laddas upp igen som en ny design. */
  const createDesign = async (): Promise<string> => {
    if (!source) throw new Error("Välj förra säsongens design.");
    const title = name.trim().slice(0, 60) || season.name;
    if (template === SAME && source.type === "fil") {
      const art = await fetch(`/api/v1/craft/designs/${source.id}/art`);
      if (!art.ok) throw new Error("Förra designens fil gick inte att hämta.");
      const form = new FormData();
      form.set("name", title);
      form.set("fran", source.id);
      form.set("file", new File([await art.blob()], "design.png", { type: "image/png" }));
      const res = await fetch("/api/v1/craft/designs", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { design?: { id: string }; error?: string };
      if (!res.ok || !json.design) throw new Error(json.error ?? "Kunde inte skapa designen.");
      return json.design.id;
    }
    const made = await post<{ design: { id: string } }>("/api/v1/craft/designs", { name: title, template: template === SAME ? source.template : template });
    return made.design.id;
  };

  const hinder = useFar().hinder.shoppar;
  const run = async (now: boolean) => {
    if (!source || !skus.length) return;
    setError("");
    setDone(null);
    try {
      setBusy("Skapar designen…");
      const designId = await createDesign();
      const clubIds = source.clubIds;
      if (!now) {
        await post("/api/v1/craft/sasong", { season: season.id, designId, sourceDesignId: source.id, clubIds, skus, runAt: new Date(`${date}T06:00:00`).toISOString(), content });
        setDone({ text: `”${name}” är planerad till ${date} för ${clubIds.length} ${clubIds.length === 1 ? "klubb" : "klubbar"}.` });
      } else {
        let published = 0;
        let drafts = 0;
        const okClubs: string[] = [];
        for (let i = 0; i < clubIds.length; i += BATCH) {
          setBusy(`Publicerar… ${Math.min(i + BATCH, clubIds.length)} av ${clubIds.length} klubbar`);
          const res = await post<{ published: number; clubIds: string[] }>(`/api/v1/craft/designs/${designId}/publish`, { clubIds: clubIds.slice(i, i + BATCH), skus });
          published += res.published;
          okClubs.push(...res.clubIds);
          if (content && res.clubIds.length) drafts += (await post<{ drafts: number }>("/api/v1/craft/innehall", { designId, clubIds: res.clubIds, season: season.id })).drafts;
        }
        await post("/api/v1/craft/sasong", { season: season.id, designId, sourceDesignId: source.id, clubIds, skus, runAt: new Date().toISOString(), content, done: { published, clubs: okClubs.length, drafts } });
        setDone({ text: `”${name}” är publicerad: ${published} produkter i ${okClubs.length} klubbshoppar${content ? `, ${drafts} mejlutkast` : ""}.`, shop: (okClubs[0] && shopadress(okClubs[0])) || undefined });
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Något gick fel.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="m-falt min-w-0">
          <label htmlFor="replikera-kalla">Förra säsongens design</label>
          <select id="replikera-kalla" value={sourceId} onChange={(e) => pick(e.target.value)}>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.clubIds.length} {s.clubIds.length === 1 ? "klubb" : "klubbar"}
              </option>
            ))}
          </select>
        </div>
        <div className="m-falt min-w-0">
          <label htmlFor="replikera-mall">Ny design</label>
          <select id="replikera-mall" value={template} onChange={(e) => setTemplate(e.target.value)}>
            <option value={SAME}>Samma som förra{source?.template ? ` (${templateName.get(source.template) ?? source.template})` : source?.type === "fil" ? " (uppladdad fil)" : ""}</option>
            <option value={season.template}>Säsongens förslag: {templateName.get(season.template) ?? season.template}</option>
            {templates
              .filter((t) => t.id !== season.template)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        </div>
        <div className="m-falt min-w-0">
          <label htmlFor="replikera-namn">Namn</label>
          <input id="replikera-namn" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </div>
        <div className="m-falt min-w-0">
          <label htmlFor="replikera-dag">Publiceras</label>
          <input id="replikera-dag" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      <div className="m-falt">
        <span className="m-falt-namn">Produkter</span>
        <div className="m-val" role="group" aria-label="Produkter">
          {products.map((p) => {
            const on = skus.includes(p.sku);
            return (
              <button key={p.sku} type="button" aria-pressed={on} onClick={() => setSkus((s) => (on ? s.filter((x) => x !== p.sku) : [...s, p.sku]))}>
                {p.name}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span id="replikera-innehall" className="text-[14px]">
          Skapa innehåll och mejlutkast till klubbarna
        </span>
        <button type="button" role="switch" aria-checked={content} aria-labelledby="replikera-innehall" onClick={() => setContent(!content)} className="m-brytare" />
      </div>
      {source ? (
        <p className="m-dam">
          {source.clubIds.length} {source.clubIds.length === 1 ? "klubb" : "klubbar"} från ”{source.name}”.
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" disabled={!!hinder || !!busy || !skus.length || !source} onClick={() => run(true)} className="m-knapp">
          Publicera nu
        </button>
        <button type="button" disabled={!!hinder || !!busy || !skus.length || !source || !date} onClick={() => run(false)} className="m-knapp-tyst">
          Planera till {date}
        </button>
      </div>
      {hinder ? <p className="m-dam">{hinder}</p> : null}
      {busy ? (
        <p role="status" className="m-dam m-vanta w-fit pb-2">
          {busy}
        </p>
      ) : null}
      {error ? <p className="m-fel">{error}</p> : null}
      {done ? (
        <p role="status" className="text-[13.5px] font-semibold text-[var(--m-gron)]">
          {done.text}{" "}
          {done.shop ? (
            <a href={done.shop} target="_blank" rel="noreferrer" className="underline underline-offset-4">
              Öppna en shop
            </a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
