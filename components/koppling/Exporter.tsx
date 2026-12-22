"use client";

import { useCallback, useEffect, useState } from "react";
import { Kryss, Ruta } from "@/components/newwave/mall/Ruta";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import type { Export, ExportStatus } from "@/lib/koppling/export";

const VAG = "/api/v1/craft/export";
const st = (n: number) => n.toLocaleString("sv-SE");
const mb = (b: number) => `${(b / 1024 / 1024).toLocaleString("sv-SE", { maximumFractionDigits: b < 10 * 1024 * 1024 ? 1 : 0 })} MB`;
const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
const MARKE: Record<ExportStatus, [string, string]> = { väntar: ["m-gra", "Väntar"], bygger: ["m-bla", "Pågår"], klar: ["m-gron", "Klar"], fel: ["m-rod", "Stannade"], avbruten: ["m-gra", "Avbruten"] };

/** Exporterna i bolaget. Listan läses om medan någon pågår. */
export function Exporter({ start, admin, design, dagar }: { start: Export[]; admin: boolean; design?: { id: string; namn: string }; dagar: number }) {
  const [lista, setLista] = useState(start);
  const [vantar, setVantar] = useState(false);
  const [fel, setFel] = useState<string | null>(null);
  const pagar = lista.some((e) => e.status === "väntar" || e.status === "bygger");
  const las = useCallback(async () => {
    const r = await fetch(VAG, { cache: "no-store" }).catch(() => null);
    if (r?.ok) setLista(((await r.json()) as { exporter: Export[] }).exporter);
  }, []);
  useEffect(() => {
    if (!pagar) return;
    const t = setInterval(() => void las(), 2500);
    return () => clearInterval(t);
  }, [pagar, las]);
  const anropa = async (vag: string, metod: string, kropp?: unknown) => {
    setVantar(true);
    setFel(null);
    try {
      const r = await fetch(`${VAG}${vag}`, { method: metod, headers: { "Content-Type": "application/json" }, body: kropp ? JSON.stringify(kropp) : undefined });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error);
      await las();
    } catch (e) {
      setFel((e instanceof Error && e.message) || "Det gick inte. Försök igen.");
    } finally {
      setVantar(false);
    }
  };
  return (
    <div className="m-sida">
      <Sidhuvud oga="Inställningar" titel="Export">
        {design ? (
          <button type="button" className="m-knapp" disabled={vantar} onClick={() => void anropa("", "POST", { designId: design.id })} data-exportera="design">
            Exportera {design.namn}
          </button>
        ) : null}
        {admin ? (
          <button type="button" className={design ? "m-knapp-tyst" : "m-knapp"} disabled={vantar} onClick={() => void anropa("", "POST", {})} data-exportera="allt">
            Exportera allt
          </button>
        ) : null}
      </Sidhuvud>
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      <Kort rubrik="Exporter" slut={<span className="m-antal">{lista.length}</span>}>
        {lista.length ? (
          <ul>
            {lista.map((e) => (
              <li key={e.id} className="grid gap-3 border-t border-[var(--m-line)] px-6 py-5" data-export={e.status}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{e.namn}</span>
                    <span className="m-dam block truncate">
                      {tid(e.createdAt)} · {e.vem}
                    </span>
                  </span>
                  <span className={`m-marke ${MARKE[e.status][0]}`}>{MARKE[e.status][1]}</span>
                  {e.fel.length ? (
                    <Ruta knapp={{ label: `${st(e.fel.length)} fel`, className: "m-marke m-rod cursor-pointer" }} titel="Filer som inte gick att göra" bred>
                      <ul className="m-kort m-lista">
                        {e.fel.map((f) => (
                          <li key={f.produkt} className="m-rad min-h-[52px] grid-cols-1 gap-y-0.5 py-3">
                            <span className="font-semibold">
                              {f.klubb} · {f.produkt}
                            </span>
                            <span className="text-[13.5px] text-[var(--m-danger)]">{f.text}</span>
                          </li>
                        ))}
                      </ul>
                    </Ruta>
                  ) : null}
                  {e.status === "fel" ? (
                    <button type="button" className="m-knapp-tyst m-liten" disabled={vantar} onClick={() => void anropa(`/${e.id}`, "POST")}>
                      Fortsätt
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="m-rund m-kryss"
                    aria-label={e.status === "klar" ? `Ta bort exporten ${e.namn}` : `Avbryt exporten ${e.namn}`}
                    disabled={vantar}
                    onClick={() => {
                      if (confirm(e.status === "klar" ? "Ta bort exporten och dess filer?" : "Avbryta exporten?")) void anropa(`/${e.id}`, "DELETE");
                    }}
                  >
                    <Kryss />
                  </button>
                </div>
                {e.status !== "klar" ? (
                  <div className="grid gap-1.5">
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--m-tint)]" role="progressbar" aria-label="Framsteg" aria-valuemin={0} aria-valuemax={e.totalt} aria-valuenow={e.klara}>
                      <div className="h-full rounded-full bg-[var(--m-accent)] transition-[width] duration-500" style={{ width: `${e.totalt ? (e.klara / e.totalt) * 100 : 0}%` }} />
                    </div>
                    <span className="m-dam text-[13px] tabular-nums">
                      {st(e.klara)} av {st(e.totalt)}
                    </span>
                  </div>
                ) : null}
                {e.delar.length ? (
                  <div className="flex flex-wrap gap-2">
                    {e.delar.map((d) => (
                      <a key={d.nr} href={`${VAG}/${e.id}/del/${d.nr}`} download className="m-knapp-tyst m-liten" title={`${st(d.filer)} filer`}>
                        Del {d.nr} · {mb(d.bytes)}
                      </a>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Inga exporter än.</p>
        )}
        {lista.length ? <p className="m-dam border-t border-[var(--m-line)] px-6 py-4 text-[13px]">Zip-filen ligger kvar i {dagar} dagar. Designerna finns kvar i Next Wave.</p> : null}
      </Kort>
    </div>
  );
}
