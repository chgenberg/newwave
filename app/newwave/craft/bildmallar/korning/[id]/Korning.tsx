"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import type { Korning as K, Resultat } from "@/lib/bildmallar/korning";
import { godkannBilder, type Svar } from "../../actions";

type Flik = "alla" | "klar" | "undantag" | "godkand";
const FLIK_NAMN: Record<Flik, string> = { alla: "Alla", klar: "Klara", undantag: "Undantag", godkand: "Godkända" };
const MARKE: Record<Resultat["status"], [string, string]> = { vantar: ["m-gra", "Väntar"], klar: ["m-bla", "Klar"], undantag: ["m-orange", "Undantag"], godkand: ["m-gron", "Godkänd"] };
const PER_SIDA = 60;

export function Korning({ k, oga, design, format, kanGodkanna, utgangen }: { k: K; oga: React.ReactNode; design: string; format: { id: string; namn: string; matt: string }[]; kanGodkanna: boolean; utgangen: boolean }) {
  const router = useRouter();
  const [flik, setFlik] = useState<Flik>("alla");
  const [valda, setValda] = useState<Set<string>>(new Set());
  const [antal, setAntal] = useState(PER_SIDA);
  const [besked, setBesked] = useState<Svar>(null);
  const [stopp, setStopp] = useState<string | null>(null);
  const [stor, setStor] = useState<Resultat | null>(null);
  const [exportera, setExportera] = useState<Set<string>>(() => new Set(format.map((f) => f.id)));

  // Ritar omgång efter omgång medan sidan är öppen (en loop i taget); sidan läser om resultaten efter varje omgång.
  const borja = useRef(k.kvar > 0);
  useEffect(() => {
    if (!borja.current || stopp) return;
    let med = true;
    (async () => {
      for (;;) {
        const r = await fetch(`/api/v1/bildmallar/korning/${k.id}/omgang`, { method: "POST" }).catch(() => null);
        const j = (await r?.json().catch(() => null)) as { kvar?: number; fel?: string } | null;
        if (!med) return;
        if (!r?.ok || typeof j?.kvar !== "number") return setStopp(j?.fel ?? "Körningen stannade.");
        router.refresh();
        if (!j.kvar) return;
      }
    })();
    return () => {
      med = false;
    };
  }, [k.id, stopp, router]);

  const per = useMemo(() => {
    const n: Record<Flik, number> = { alla: k.resultat.length, klar: 0, undantag: 0, godkand: 0 };
    for (const r of k.resultat) if (r.status !== "vantar") n[r.status]++;
    return n;
  }, [k.resultat]);
  const lista = flik === "alla" ? k.resultat : k.resultat.filter((r) => r.status === flik);
  const ritade = k.resultat.length - k.kvar;

  async function godkann(f: { clubIds?: string[]; alla?: boolean }) {
    const r = await godkannBilder(k.id, f);
    setBesked(r);
    setValda(new Set());
    router.refresh();
  }
  const bild = (c: string, q = "") => `/api/v1/bildmallar/korning/${k.id}/bild/${c}${q}`;
  const zip = `/api/v1/bildmallar/korning/${k.id}/zip?format=${[...exportera].join(",")}`;

  return (
    <div className="m-sida">
      <Sidhuvud
        oga={oga}
        titel={
          k.kvar ? (
            <>
              Ritar {ritade.toLocaleString("sv-SE")} av <em>{k.resultat.length.toLocaleString("sv-SE")}.</em>
            </>
          ) : (
            <>
              {design} · <em>{k.resultat.length.toLocaleString("sv-SE")} {k.resultat.length === 1 ? "klubb" : "klubbar"}.</em>
            </>
          )
        }
      >
        {utgangen ? <span className="m-marke m-rod">Rätten har gått ut</span> : null}
        {kanGodkanna && valda.size ? (
          <button type="button" className="m-knapp-tyst" onClick={() => godkann({ clubIds: [...valda] })}>
            Godkänn valda <small>{valda.size}</small>
          </button>
        ) : null}
        {kanGodkanna && per.klar ? (
          <button type="button" className="m-knapp-tyst" onClick={() => godkann({ alla: true })} data-godkann-alla>
            Godkänn alla klara
          </button>
        ) : null}
        <Ruta knapp={{ label: "Exportera", disabled: !per.godkand || utgangen, title: utgangen ? "Rätten att använda fotot har gått ut" : per.godkand ? undefined : "Godkänn bilder först" }} titel="Exportera">
          <div className="grid gap-4">
            <ul className="grid gap-1">
              {format.map((f) => (
                <li key={f.id}>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--m-r-sm)] px-3 py-2.5 hover:bg-[var(--m-hov)]">
                    <span className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={exportera.has(f.id)}
                        onChange={(e) =>
                          setExportera((s) => {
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
            <a href={zip} download className={`m-knapp m-bred ${exportera.size ? "" : "pointer-events-none opacity-45"}`} aria-disabled={!exportera.size} data-zip>
              Ladda ner {per.godkand} {per.godkand === 1 ? "bild" : "bilder"}
            </a>
          </div>
        </Ruta>
      </Sidhuvud>

      {k.kvar ? (
        <div className="m-kort overflow-hidden p-0" aria-hidden>
          <div className="h-1.5 bg-[var(--m-ink)] transition-transform duration-500" style={{ transform: `scaleX(${ritade / Math.max(1, k.resultat.length)})`, transformOrigin: "left" }} />
        </div>
      ) : null}
      {stopp ? (
        <p role="alert" className="m-fel">
          {stopp}{" "}
          <button type="button" className="m-lank" onClick={() => setStopp(null)}>
            Försök igen
          </button>
        </p>
      ) : null}

      <nav className="m-filter" aria-label="Läge">
        {(Object.keys(FLIK_NAMN) as Flik[]).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={flik === f}
            onClick={() => {
              setFlik(f);
              setAntal(PER_SIDA);
            }}
          >
            {FLIK_NAMN[f]} <small>{per[f].toLocaleString("sv-SE")}</small>
          </button>
        ))}
      </nav>

      {lista.length ? (
        <ul className="grid grid-cols-2 gap-[14px] sm:grid-cols-3 lg:grid-cols-4">
          {lista.slice(0, antal).map((r) => {
            const [farg, lage] = MARKE[r.status];
            const kanValjas = kanGodkanna && r.harBild && r.status !== "godkand";
            return (
              <li key={r.clubId} className="m-kort grid content-start gap-3 p-3" data-klubb={r.clubId}>
                <button type="button" className="m-bild aspect-[4/5] cursor-zoom-in border-0 p-0" disabled={!r.harBild} onClick={() => setStor(r)} aria-label={`Visa ${r.clubName} större`}>
                  {r.harBild ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={bild(r.clubId, `?w=480&s=${r.status}`)} alt="" loading="lazy" />
                  ) : (
                    <span className="m-dam text-[13px]">{r.status === "vantar" ? "Väntar" : "Ingen bild"}</span>
                  )}
                </button>
                <div className="grid gap-1.5 px-1 pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[14px] font-semibold">{r.clubName}</span>
                    {kanValjas ? (
                      <input
                        type="checkbox"
                        aria-label={`Välj ${r.clubName}`}
                        checked={valda.has(r.clubId)}
                        onChange={(e) =>
                          setValda((s) => {
                            const n = new Set(s);
                            if (e.target.checked) n.add(r.clubId);
                            else n.delete(r.clubId);
                            return n;
                          })
                        }
                        className="h-4 w-4 shrink-0 accent-[var(--m-ink)]"
                      />
                    ) : null}
                  </div>
                  <span className={`m-marke ${farg}`}>{lage}</span>
                  {r.skal.length ? (
                    <ul className="grid gap-1">
                      {r.skal.map((s) => (
                        <li key={s} className="text-[12.5px] leading-snug text-[var(--m-orange)]">
                          {s}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="m-kort">
          <p className="m-tomt">Inga bilder här.</p>
        </div>
      )}
      {lista.length > antal ? (
        <button type="button" className="m-knapp-tyst justify-self-center" onClick={() => setAntal((a) => a + PER_SIDA)}>
          Visa fler <small>{(lista.length - antal).toLocaleString("sv-SE")}</small>
        </button>
      ) : null}

      <Ruta titel={stor?.clubName ?? ""} bred oppen={Boolean(stor)} onStang={() => setStor(null)}>
        {stor ? (
          <div className="grid gap-4">
            <div className="m-bild aspect-[4/5]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={bild(stor.clubId, `?w=1200&s=${stor.status}`)} alt={stor.clubName} />
            </div>
            {stor.skal.length ? (
              <ul className="flex flex-wrap gap-1.5">
                {stor.skal.map((s) => (
                  <li key={s} className="m-marke m-orange whitespace-normal">
                    {s}
                  </li>
                ))}
              </ul>
            ) : null}
            {kanGodkanna && stor.status !== "godkand" ? (
              <button
                type="button"
                className="m-knapp m-bred"
                onClick={async () => {
                  await godkann({ clubIds: [stor.clubId] });
                  setStor(null);
                }}
              >
                Godkänn
              </button>
            ) : null}
            <div className="m-val">
              {(utgangen ? [] : format).map((f) => (
                <a key={f.id} href={bild(stor.clubId, `?format=${f.id}&ladda`)} download>
                  {f.namn}
                </a>
              ))}
            </div>
          </div>
        ) : null}
      </Ruta>

      {besked ? (
        <div role={"fel" in besked ? "alert" : "status"} className="m-besked">
          {"fel" in besked ? besked.fel : besked.ok}
          <button type="button" onClick={() => setBesked(null)}>
            OK
          </button>
        </div>
      ) : null}
    </div>
  );
}
