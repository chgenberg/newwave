"use client";

import { useEffect, useState } from "react";
import { useFar } from "@/components/newwave/Behorighet";
import { fmtN } from "@/components/newwave/craft/parts";
import type { SavedDesign, TemplateOption } from "./CollectionBuilder";

type Version = { id: string; name: string; version: number; createdAt: string; publicerade: number; klubbar: number };
type Klubb = { id: string; name: string; produkter: number };
type Ersatt = { omjusteras?: number; material?: number; stoppade: { skal?: string }[]; publicerade: number; klubbar: number; borttagna: number; stoppadeAntal: number };
type Svar = { design: { id: string; name: string; source: { type: "ordmall" | "fil"; template?: string }; art?: string; createdAt: string }; ersatt?: Ersatt };

/** Det som ändrades: en ny version (eller en som redan fanns, `id`) och hur mycket som bytte plats i shopparna. */
export type VersionBytt = { ny?: SavedDesign; id: string; publicerade: number; klubbar: number; borttagna: number; klubbarKvar: number };

const NY = "ny";
/** Så många klubbar visas utan att söka. */
const VISAS = 40;
const klubbar = (n: number) => `${fmtN(n)} ${n === 1 ? "klubb" : "klubbar"}`;
const produkter = (n: number) => `${fmtN(n)} ${n === 1 ? "produkt" : "produkter"}`;

/**
 * Designens versioner (krav 4.4): kedjan med varje versions klubbar, och en ny version – ett annat wordmark, en ny fil
 * eller ett annat namn – som kan ta den förras plats i shopparna, hos alla klubbar eller några. Plagg, färger, ytor,
 * priser och texter följer med. Bildgranskaren ser varje ny produkt.
 */
export function Versioner({ design, templates, onBytt }: { design: SavedDesign; templates: TemplateOption[]; onBytt: (b: VersionBytt) => void }) {
  const far = useFar();
  const [kedja, setKedja] = useState<Version[] | null>(null);
  const [har, setHar] = useState<Klubb[]>([]);
  const [till, setTill] = useState(NY);
  const [mall, setMall] = useState(design.template ?? "");
  const [namn, setNamn] = useState(design.name);
  const [fil, setFil] = useState<File | null>(null);
  const [ratt, setRatt] = useState<string | null>(null);
  const [ersattVal, setErsatt] = useState(true);
  const [nagra, setNagra] = useState(false);
  const [valda, setValda] = useState<string[]>([]);
  const [sok, setSok] = useState("");
  const [behall, setBehall] = useState(false);
  const [busy, setBusy] = useState(false);
  const [besked, setBesked] = useState<{ ok?: string; fel?: string } | null>(null);
  const [gang, setGang] = useState(0);

  useEffect(() => {
    let av = false;
    void fetch(`/api/v1/craft/designs/${design.id}/version`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((j: { versioner?: Version[]; klubbar?: Klubb[] }) => {
        if (av) return;
        setKedja(j.versioner ?? []);
        setHar(j.klubbar ?? []);
        setValda((v) => v.filter((id) => j.klubbar?.some((k) => k.id === id)));
      });
    return () => {
      av = true;
    };
  }, [design.id, gang]);

  const andra = (kedja ?? []).filter((v) => v.id !== design.id);
  const bytTill = till !== NY;
  // Att byta till en version som redan finns är att ersätta i shopparna.
  const ersatt = bytTill || (!far.hinder.shoppar && far.publicera && ersattVal);
  const saknas = !bytTill && design.type === "fil" && fil && !ratt ? "Bekräfta rätten först" : ersatt && nagra && !valda.length ? "Välj minst en klubb" : null;

  const skapa = async () => {
    setBusy(true);
    setBesked(null);
    try {
      const val = {
        ...(bytTill ? { till } : { name: namn.trim() || undefined, template: design.type === "ordmall" && mall && mall !== design.template ? mall : undefined }),
        ersatt,
        ...(ersatt && nagra ? { klubbar: valda } : {}),
        ...(ersatt && behall ? { gamla: "kvar" } : {}),
      };
      let init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(val) };
      if (!bytTill && fil) {
        const form = new FormData();
        form.set("file", fil);
        if (ratt) form.set("ratt", ratt);
        form.set("val", JSON.stringify(val));
        init = { method: "POST", body: form };
      }
      const res = await fetch(`/api/v1/craft/designs/${design.id}/version`, init);
      const r = (await res.json().catch(() => ({}))) as Svar & { error?: string };
      if (!res.ok || !r.design) throw new Error(r.error ?? "Det gick inte att göra en ny version.");
      const e = r.ersatt;
      const bytta = { publicerade: e?.publicerade ?? 0, klubbar: e?.klubbar ?? 0, borttagna: e?.borttagna ?? 0 };
      onBytt({
        ...bytta,
        id: r.design.id,
        klubbarKvar: Math.max(0, har.length - (e?.borttagna ? e.klubbar : 0)),
        ...(bytTill ? {} : { ny: { id: r.design.id, name: r.design.name, type: r.design.source.type, template: r.design.source.template, art: r.design.art, createdAt: r.design.createdAt, published: bytta.publicerade, clubs: bytta.klubbar } }),
      });
      setGang((n) => n + 1);
      setTill(NY);
      setFil(null);
      setRatt(null);
      setBesked({
        ok: e && (e.publicerade || e.stoppadeAntal)
          ? `${produkter(e.publicerade)} i ${klubbar(e.klubbar)} har ${behall ? "lagts till" : "bytts"}${e.stoppadeAntal ? `; ${fmtN(e.stoppadeAntal)} stoppades och står kvar i den förra versionen${e.stoppade[0]?.skal ? ` (${e.stoppade[0].skal.replace(/\.$/, "")})` : ""}` : ""}${e.omjusteras ? `; ${fmtN(e.omjusteras)} justerade tryck fick inte plats och ligger på standardplatsen` : ""}${e.material ? `; nytt material till ${klubbar(e.material)}` : ""}.`
          : "Den nya versionen är sparad.",
      });
    } catch (fel) {
      setBesked({ fel: fel instanceof Error ? fel.message : "Det gick inte att göra en ny version." });
    } finally {
      setBusy(false);
    }
  };

  const ord = sok.trim().toLocaleLowerCase("sv-SE");
  const traffar = har.filter((k) => k.name.toLocaleLowerCase("sv-SE").includes(ord));
  return (
    <div className="mb-8 grid gap-4" data-versioner>
      <p className="m-oga-utan">Versioner</p>
      {kedja?.length ? (
        <ul className="m-kort m-lista">
          {kedja.map((v) => (
            <li key={v.id} className="m-rad min-h-[52px] grid-cols-[44px_minmax(0,1fr)_auto]" aria-current={v.id === design.id ? "true" : undefined}>
              <span className="m-marke">v{v.version}</span>
              <span className="truncate font-semibold">{v.name}</span>
              <span className="m-dam">{v.publicerade ? klubbar(v.klubbar) : "Inte i shopparna"}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {andra.length && har.length && far.publicera && !far.hinder.shoppar ? (
        <div className="m-falt">
          <label htmlFor={`ver-till-${design.id}`}>Byt till</label>
          <select id={`ver-till-${design.id}`} value={till} onChange={(e) => setTill(e.target.value)}>
            <option value={NY}>Ny version</option>
            {andra.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.version} {v.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {bytTill ? null : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="m-falt">
            <label htmlFor={`ver-namn-${design.id}`}>Namn</label>
            <input id={`ver-namn-${design.id}`} value={namn} onChange={(e) => setNamn(e.target.value)} maxLength={60} />
          </div>
          {design.type === "ordmall" ? (
            <div className="m-falt">
              <label htmlFor={`ver-mall-${design.id}`}>Wordmark</label>
              <select id={`ver-mall-${design.id}`} value={mall} onChange={(e) => setMall(e.target.value)}>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="grid min-w-0 content-start gap-1.5">
              <div className="m-falt">
                <span className="m-falt-namn">Fil</span>
              </div>
              <label className="m-knapp-tyst min-w-0 cursor-pointer justify-self-start">
                <span className="truncate">{fil ? fil.name : "Välj ny fil"}</span>
                <input type="file" accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => setFil(e.target.files?.[0] ?? null)} data-ver-fil />
              </label>
            </div>
          )}
        </div>
      )}
      {!bytTill && fil ? (
        <label className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-snug">
          <input type="checkbox" checked={Boolean(ratt)} onChange={(e) => setRatt(e.target.checked ? new Date().toISOString() : null)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" data-ratt />
          <span>Vi har rätt att använda designen – den är vår egen, beställarens eller klubbens, eller köpt med licens för tryck.</span>
        </label>
      ) : null}
      {!far.hinder.shoppar && far.publicera ? (
        <>
          {bytTill || !har.length ? null : (
            <label className="flex items-center justify-between gap-3">
              <span className="text-[14px] font-semibold">Lägg ut i shopparna</span>
              <button type="button" role="switch" aria-checked={ersatt} className="m-brytare" onClick={() => setErsatt((v) => !v)} />
            </label>
          )}
          {ersatt && har.length ? (
            <div className="grid gap-3">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <div className="m-filter" role="group" aria-label="Klubbar som får den nya versionen">
                  <button type="button" aria-pressed={!nagra} onClick={() => setNagra(false)}>
                    {har.length === 1 ? "1 klubb" : `Alla ${fmtN(har.length)} klubbar`}
                  </button>
                  {har.length > 1 ? (
                    <button type="button" aria-pressed={nagra} onClick={() => setNagra(true)} data-ver-nagra>
                      Välj klubbar{nagra ? <small>{valda.length}</small> : null}
                    </button>
                  ) : null}
                </div>
                <div className="m-filter" role="group" aria-label="Den förra versionen i shopparna">
                  <button type="button" aria-pressed={!behall} onClick={() => setBehall(false)}>
                    Ta bort den gamla
                  </button>
                  <button type="button" aria-pressed={behall} onClick={() => setBehall(true)} data-ver-behall>
                    Behåll båda
                  </button>
                </div>
              </div>
              {nagra ? (
                <div className="grid gap-2">
                  {har.length > 8 ? <input value={sok} onChange={(e) => setSok(e.target.value)} placeholder="Sök klubb" aria-label="Sök klubb" className="m-in" /> : null}
                  <ul className="m-kort m-lista max-h-[300px] overflow-y-auto">
                    {traffar.slice(0, VISAS).map((k) => (
                      <li key={k.id}>
                        <label className="m-rad min-h-[46px] cursor-pointer grid-cols-[22px_minmax(0,1fr)_auto]">
                          <input type="checkbox" checked={valda.includes(k.id)} onChange={() => setValda((v) => (v.includes(k.id) ? v.filter((x) => x !== k.id) : [...v, k.id]))} className="h-[18px] w-[18px] accent-[var(--m-ink)]" data-ver-klubb={k.id} />
                          <span className="truncate font-semibold">{k.name}</span>
                          <span className="m-dam">{fmtN(k.produkter)} st</span>
                        </label>
                      </li>
                    ))}
                    {!traffar.length ? <li className="m-tomt">Inga klubbar matchar.</li> : null}
                  </ul>
                  {traffar.length > VISAS ? <p className="m-dam">{fmtN(traffar.length - VISAS)} till. Sök för att hitta dem.</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
      <button type="button" className="m-knapp m-bred" disabled={busy || Boolean(saknas)} title={saknas ?? undefined} onClick={skapa} data-ver-skapa>
        {busy ? (bytTill ? "Byter version…" : "Gör en ny version…") : bytTill ? "Byt version" : "Ny version"}
      </button>
      {besked?.fel ? (
        <p role="alert" className="m-fel">
          {besked.fel}
        </p>
      ) : besked?.ok ? (
        <p role="status" className="m-dam">
          {besked.ok}
        </p>
      ) : null}
    </div>
  );
}
