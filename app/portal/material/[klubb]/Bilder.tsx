"use client";

/* eslint-disable @next/next/no-img-element -- bilderna hämtas med inloggningen */
import { useState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";

type Bild = { run: string; namn: string; format: string[] };
type Format = { id: string; namn: string; matt: string };

/** Klubbens godkända bilder: större med ett klick, och hämtade en och en eller alla på en gång. */
export function Bilder({ oga, klubb, bilder, format }: { oga: React.ReactNode; klubb: { id: string; namn: string }; bilder: Bild[]; format: Format[] }) {
  const [stor, setStor] = useState<Bild | null>(null);
  const [valda, setValda] = useState<Set<string>>(() => new Set(["webbshop", "inlagg", "story"]));
  const bas = `/api/v1/b2b/bilder/${encodeURIComponent(klubb.id)}`;
  return (
    <div className="m-sida">
      <Sidhuvud oga={oga} titel={klubb.namn}>
        <Ruta knapp={{ label: "Ladda ner alla" }} titel="Ladda ner">
          <div className="grid gap-4">
            <ul className="grid gap-1">
              {format.map((f) => (
                <li key={f.id}>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--m-r-sm)] px-3 py-2.5 hover:bg-[var(--m-hov)]">
                    <span className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={valda.has(f.id)}
                        onChange={(e) =>
                          setValda((s) => {
                            const n = new Set(s);
                            if (e.target.checked) n.add(f.id);
                            else n.delete(f.id);
                            return n;
                          })
                        }
                        className="h-4 w-4 accent-[var(--m-ink)]"
                      />
                      <span className="font-semibold">{f.namn}</span>
                    </span>
                    <span className="m-dam font-mono text-[12px]">{f.matt}</span>
                  </label>
                </li>
              ))}
            </ul>
            <a href={`${bas}?format=${[...valda].join(",")}`} download className={`m-knapp m-bred ${valda.size ? "" : "pointer-events-none opacity-45"}`} aria-disabled={!valda.size} data-zip>
              Ladda ner {bilder.length} {bilder.length === 1 ? "bild" : "bilder"}
            </a>
          </div>
        </Ruta>
      </Sidhuvud>
      <ul className="grid grid-cols-2 gap-[14px] sm:grid-cols-3 lg:grid-cols-4">
        {bilder.map((b) => (
          <li key={b.run} className="m-kort grid grid-cols-[minmax(0,1fr)] content-start gap-3 p-3" data-bild={b.run}>
            <button type="button" className="m-bild aspect-[4/5] cursor-zoom-in border-0 p-0" onClick={() => setStor(b)} aria-label={`Visa ${b.namn} större`}>
              <img src={`${bas}/${b.run}?w=480`} alt="" loading="lazy" />
            </button>
            <span className="truncate px-1 pb-1 text-[14px] font-semibold">{b.namn}</span>
          </li>
        ))}
      </ul>
      <Ruta titel={stor?.namn ?? ""} bred oppen={Boolean(stor)} onStang={() => setStor(null)}>
        {stor ? (
          <div className="grid gap-4">
            <div className="m-bild aspect-[4/5]">
              <img src={`${bas}/${stor.run}?w=1200`} alt={stor.namn} />
            </div>
            <div className="m-val">
              {format
                .filter((f) => stor.format.includes(f.id))
                .map((f) => (
                  <a key={f.id} href={`${bas}/${stor.run}?format=${f.id}&ladda`} download>
                    {f.namn}
                  </a>
                ))}
            </div>
          </div>
        ) : null}
      </Ruta>
    </div>
  );
}
