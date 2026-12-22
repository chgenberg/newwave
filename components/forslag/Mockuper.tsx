"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import { sok } from "@/components/newwave/mall/grupper";
import { skapaMockuper } from "./actions";
import type { Motiv, Plaggval } from "./val";

const FORST = 12;

/** Designerna och plaggen till förslagets mockuper. Varje vald design visas på varje valt plagg. */
export function Mockuper({ bas, till, motiv, plagg, priser, max }: { bas: string; till: { klubb: string } | { kund: string }; motiv: Motiv[]; plagg: Plaggval[]; priser: boolean; max: number }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [alla, setAlla] = useState(false);
  const [design, setDesign] = useState<Set<string>>(() => new Set());
  const [skus, setSkus] = useState<Set<string>>(() => new Set());
  const [farger, setFarger] = useState<Record<string, string>>({});
  const [visaPriser, setVisaPriser] = useState(priser);
  const [klart, setKlart] = useState<{ id: string; stoppade: { titel: string; skal: string }[] } | null>(null);
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  const vaxla = (s: Set<string>, id: string) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id]));
  const traffar = sok(motiv, q, (m) => [m.namn, m.stil]);
  // De valda syns alltid, också när listan är kort.
  const visas = alla || q.trim() ? traffar : traffar.filter((m, i) => i < FORST || design.has(m.id));
  const antal = design.size * skus.size;
  const bild = (m: Motiv) => `/api/v1/b2b/forslag/bild?${new URLSearchParams({ [m.slag === "mall" ? "mall" : "design"]: m.id, ..."klubb" in till ? { klubb: till.klubb } : { kund: till.kund } })}`;
  const oppna = (id: string) => router.push(`${bas}/${id}`);
  return (
    <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="grid min-w-0 gap-[14px]">
        <section className="m-kort grid gap-4 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="m-rubrik2 mr-auto">Design</h2>
            <span className="min-w-[220px] max-sm:w-full">
              <SearchBox mall value={q} onChange={setQ} placeholder={`Sök bland ${motiv.length}`} />
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visas.map((m) => (
              <button key={m.id} type="button" aria-pressed={design.has(m.id)} onClick={() => setDesign((s) => vaxla(s, m.id))} className={`grid gap-2 rounded-[var(--m-r-sm)] p-3 text-left transition-shadow ${design.has(m.id) ? "shadow-[inset_0_0_0_2px_var(--m-ink)]" : "shadow-[inset_0_0_0_1px_var(--m-line)] hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`}>
                <span className="m-bild aspect-[4/3] [&>img]:absolute [&>img]:inset-0 [&>img]:p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- wordmarket ritas av sajten själv */}
                  <img src={bild(m)} alt="" loading="lazy" />
                </span>
                <span className="truncate text-[13.5px] font-semibold">{m.namn}</span>
              </button>
            ))}
          </div>
          {!visas.length ? <p className="m-dam">Ingen design matchar.</p> : null}
          {!alla && !q.trim() && motiv.length > FORST ? (
            <button type="button" className="m-knapp-tyst m-liten justify-self-start" onClick={() => setAlla(true)}>
              Visa alla {motiv.length}
            </button>
          ) : null}
        </section>
        <section className="m-kort grid gap-4 p-5">
          <h2 className="m-rubrik2">Plagg</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {plagg.map((p) => {
              const vald = skus.has(p.sku);
              const farg = p.farger.find((f) => f.hex === farger[p.sku]);
              return (
                <div key={p.sku} className={`grid content-start gap-2 rounded-[var(--m-r-sm)] p-3 transition-shadow ${vald ? "shadow-[inset_0_0_0_2px_var(--m-ink)]" : "shadow-[inset_0_0_0_1px_var(--m-line)] hover:shadow-[inset_0_0_0_1px_var(--m-line-2)]"}`}>
                  <button type="button" aria-pressed={vald} onClick={() => setSkus((s) => vaxla(s, p.sku))} className="grid gap-2 text-left">
                    <span className="m-bild aspect-square">
                      {/* eslint-disable-next-line @next/next/no-img-element -- plaggets foto */}
                      {p.foto ? <img src={farg?.foto ?? p.foto} alt="" loading="lazy" /> : null}
                    </span>
                    <span className="line-clamp-2 text-[13.5px] font-semibold leading-[1.3]">{p.namn}</span>
                  </button>
                  {vald && p.farger.length > 1 ? (
                    <select aria-label={`Färg på ${p.namn}`} value={farger[p.sku] ?? ""} onChange={(e) => setFarger((f) => ({ ...f, [p.sku]: e.target.value }))} className="m-in m-pil min-h-9 pl-3 text-[13px]">
                      <option value="">Färg som passar</option>
                      {p.farger.map((f) => (
                        <option key={f.hex} value={f.hex}>
                          {f.namn}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              );
            })}
          </div>
          {!plagg.length ? <p className="m-dam">Inga produkter i bolagets katalog än.</p> : null}
        </section>
      </div>
      <aside className="m-kort grid gap-4 p-5 lg:sticky lg:top-6">
        {klart ? (
          <>
            <p className="font-semibold">
              {klart.stoppade.length} {klart.stoppade.length === 1 ? "mockup gick" : "mockuper gick"} inte att göra
            </p>
            <ul className="m-dam grid max-h-[40dvh] gap-2 overflow-y-auto">
              {klart.stoppade.map((x, i) => (
                <li key={i}>{[x.titel, x.skal].filter(Boolean).join(". ")}</li>
              ))}
            </ul>
            <button type="button" className="m-knapp m-bred" onClick={() => oppna(klart.id)}>
              Öppna förslaget
            </button>
          </>
        ) : (
          <>
            <p className="font-semibold" aria-live="polite">
              {antal} {antal === 1 ? "mockup" : "mockuper"}
            </p>
            {priser ? (
              <label className="flex items-center gap-2 text-[14px]">
                <input type="checkbox" checked={visaPriser} onChange={(e) => setVisaPriser(e.target.checked)} />
                Visa priser
              </label>
            ) : null}
            {antal > max ? <p className="m-dam">Högst {max} i ett förslag.</p> : null}
            {fel ? (
              <p role="alert" className="m-fel">
                {fel}
              </p>
            ) : null}
            <button
              type="button"
              className="m-knapp m-bred"
              disabled={vantar || !antal || antal > max}
              onClick={() =>
                start(async () => {
                  setFel("");
                  const vald = (slag: Motiv["slag"]) => motiv.filter((m) => m.slag === slag && design.has(m.id)).map((m) => m.id);
                  const r = await skapaMockuper({ ...till, mallar: vald("mall"), designer: vald("design"), skus: [...skus], farger: Object.fromEntries(Object.entries(farger).filter(([s, h]) => h && skus.has(s))), visaPriser }).catch(() => ({ fel: "Det gick inte just nu. Försök igen." }));
                  if ("fel" in r) setFel(r.fel);
                  else if (r.stoppade.length) setKlart(r);
                  else oppna(r.id);
                })
              }
            >
              {vantar ? "Gör mockuperna…" : "Gör mockuperna"}
            </button>
          </>
        )}
      </aside>
    </div>
  );
}
