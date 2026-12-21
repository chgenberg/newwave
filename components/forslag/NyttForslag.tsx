"use client";

import { useState, useTransition } from "react";
import type { SortimentRad } from "@/lib/b2b/order";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import { GruppKort } from "@/components/newwave/mall/Grupp";
import { perKollektion, sok } from "@/components/newwave/mall/grupper";
import { kr } from "@/lib/b2b/belopp";
import { nyttForslag } from "./actions";

/** Ett nytt förslag: produkterna som väljs ur klubbens sortiment, rubriken och meddelandet; sedan länken och PDF:en. */
export function NyttForslag({ klubb, sortiment, priser }: { klubb: { id: string; namn: string }; sortiment: SortimentRad[]; priser: boolean }) {
  const [val, setVal] = useState<Set<string>>(() => new Set());
  const [q, setQ] = useState("");
  const [oppna, setOppna] = useState<Record<string, boolean>>({});
  const grupper = perKollektion(sok(sortiment, q, (p) => [p.title, p.designName, p.sku]));
  // Den senaste kollektionen står öppen; en sökning visar allt som matchar.
  const arOppen = (id: string) => (q.trim() ? true : (oppna[id] ?? id === sortiment[0]?.designId));
  const [rubrik, setRubrik] = useState(`Klubbkollektion till ${klubb.namn}`);
  const [meddelande, setMeddelande] = useState("");
  const [visaPriser, setVisaPriser] = useState(priser);
  const [svar, setSvar] = useState<{ url?: string; fel?: string } | null>(null);
  const [kopierad, setKopierad] = useState(false);
  const [vantar, start] = useTransition();
  return (
    <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="grid min-w-0 gap-[14px]">
        <div className="m-verktyg">
          <SearchBox mall value={q} onChange={setQ} placeholder={`Sök bland ${sortiment.length} produkter`} />
          <span className="m-dam" aria-live="polite">
            {val.size ? `${val.size} ${val.size === 1 ? "vald" : "valda"}` : "Inga valda"}
          </span>
          {val.size ? (
            <button type="button" className="m-knapp-tyst m-liten" onClick={() => setVal(new Set())}>
              Rensa valet
            </button>
          ) : null}
        </div>
        {grupper.map((g) => {
          const ids = g.rader.map((s) => s.clubProductId);
          const valda = ids.filter((id) => val.has(id)).length;
          const alla = valda === ids.length;
          return (
            <GruppKort
              key={g.id}
              namn={g.namn}
              antal={valda ? `${valda} av ${ids.length} valda` : `${ids.length} ${ids.length === 1 ? "produkt" : "produkter"}`}
              slut={
                <button type="button" className="m-knapp-tyst m-liten shrink-0" onClick={() => setVal((v) => (alla ? new Set([...v].filter((x) => !ids.includes(x))) : new Set([...v, ...ids])))}>
                  {alla ? "Avmarkera" : "Välj alla"}
                </button>
              }
              oppen={arOppen(g.id)}
              onVaxla={() => setOppna((o) => ({ ...o, [g.id]: !arOppen(g.id) }))}
            >
              <ul>
                {g.rader.map((s) => (
                  <li key={s.clubProductId}>
                    <label className="m-rad m-rad-klick grid-cols-[20px_56px_minmax(0,1fr)_auto]">
                      <input type="checkbox" checked={val.has(s.clubProductId)} onChange={(e) => setVal((v) => (e.target.checked ? new Set([...v, s.clubProductId]) : new Set([...v].filter((x) => x !== s.clubProductId))))} />
                      <span className="m-bild h-14 w-14">
                        {/* eslint-disable-next-line @next/next/no-img-element -- mockuperna ritas av sajten själv */}
                        {s.mockupUrl ? <img src={s.mockupUrl.replace("&s=800", "&s=480")} alt="" loading="lazy" /> : null}
                      </span>
                      <span className="min-w-0 truncate font-semibold">{s.title}</span>
                      <span className="text-right">
                        {priser ? <span className="block font-semibold">{s.pris === null ? "–" : kr(s.pris)}</span> : null}
                        <span className="m-dam">minst {s.minQty}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </GruppKort>
          );
        })}
        {!grupper.length ? <p className="m-kort m-tomt border-t-0">{sortiment.length ? "Inga produkter matchar." : "Klubben har inga publicerade produkter än."}</p> : null}
      </div>
      <aside className="m-kort grid gap-4 p-5 lg:sticky lg:top-6">
        <div className="m-falt">
          <label htmlFor="fs-rubrik">Rubrik</label>
          <input id="fs-rubrik" value={rubrik} onChange={(e) => setRubrik(e.target.value)} />
        </div>
        <div className="m-falt">
          <label htmlFor="fs-medd">Meddelande</label>
          <textarea id="fs-medd" rows={6} value={meddelande} onChange={(e) => setMeddelande(e.target.value)} />
        </div>
        {priser ? (
          <label className="flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={visaPriser} onChange={(e) => setVisaPriser(e.target.checked)} />
            Visa priser
          </label>
        ) : null}
        <button
          type="button"
          className="m-knapp m-bred"
          disabled={vantar || !val.size}
          onClick={() => start(async () => setSvar(await nyttForslag({ clubId: klubb.id, rubrik, meddelande, produkter: [...val], visaPriser })))}
        >
          {vantar ? "Skapar…" : "Skapa förslaget"}
        </button>
        {svar?.fel ? (
          <p role="alert" className="m-fel">
            {svar.fel}
          </p>
        ) : null}
        {svar?.url ? (
          <div className="grid gap-2">
            <p className="m-dam break-all">{svar.url}</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="m-knapp-tyst m-liten" onClick={() => void navigator.clipboard.writeText(svar.url!).then(() => setKopierad(true))}>
                {kopierad ? "Kopierad" : "Kopiera länken"}
              </button>
              <a href={svar.url} target="_blank" rel="noopener" className="m-knapp-tyst m-liten">
                Öppna
              </a>
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
