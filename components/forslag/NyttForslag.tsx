"use client";

import { useState, useTransition } from "react";
import type { SortimentRad } from "@/lib/b2b/order";
import { nyttForslag } from "./actions";

const kr = (n: number) => `${Math.round(n).toLocaleString("sv-SE")} kr`;

/** Ett nytt förslag: produkterna ur klubbens sortiment, rubriken och meddelandet; sedan länken och PDF:en. */
export function NyttForslag({ klubb, sortiment }: { klubb: { id: string; namn: string }; sortiment: SortimentRad[] }) {
  const [val, setVal] = useState<Set<string>>(() => new Set(sortiment.map((s) => s.clubProductId)));
  const [rubrik, setRubrik] = useState(`Klubbkollektion till ${klubb.namn}`);
  const [meddelande, setMeddelande] = useState("");
  const [svar, setSvar] = useState<{ url?: string; fel?: string } | null>(null);
  const [kopierad, setKopierad] = useState(false);
  const [vantar, start] = useTransition();
  return (
    <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className="m-kort m-lista">
        <div className="m-list-huvud">
          <h2 className="m-rubrik2">Produkter</h2>
          <span className="m-antal">{val.size}</span>
        </div>
        <ul>
          {sortiment.map((s) => (
            <li key={s.clubProductId}>
              <label className="m-rad m-rad-klick grid-cols-[20px_56px_minmax(0,1fr)_auto]">
                <input type="checkbox" checked={val.has(s.clubProductId)} onChange={(e) => setVal((v) => (e.target.checked ? new Set([...v, s.clubProductId]) : new Set([...v].filter((x) => x !== s.clubProductId))))} />
                <span className="m-bild h-14 w-14">
                  {/* eslint-disable-next-line @next/next/no-img-element -- mockuperna ritas av sajten själv */}
                  {s.mockupUrl ? <img src={s.mockupUrl} alt="" loading="lazy" /> : null}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{s.title}</span>
                  <span className="m-dam">{s.designName}</span>
                </span>
                <span className="text-right">
                  <span className="block font-semibold">{s.pris === null ? "–" : kr(s.pris)}</span>
                  <span className="m-dam">minst {s.minQty}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </section>
      <aside className="m-kort grid gap-4 p-5 lg:sticky lg:top-6">
        <div className="m-falt">
          <label htmlFor="fs-rubrik">Rubrik</label>
          <input id="fs-rubrik" value={rubrik} onChange={(e) => setRubrik(e.target.value)} />
        </div>
        <div className="m-falt">
          <label htmlFor="fs-medd">Meddelande</label>
          <textarea id="fs-medd" rows={6} value={meddelande} onChange={(e) => setMeddelande(e.target.value)} />
        </div>
        <button
          type="button"
          className="m-knapp m-bred"
          disabled={vantar || !val.size}
          onClick={() => start(async () => setSvar(await nyttForslag({ clubId: klubb.id, rubrik, meddelande, produkter: [...val] })))}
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
