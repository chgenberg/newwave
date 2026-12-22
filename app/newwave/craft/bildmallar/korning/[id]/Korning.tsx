"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Punkter, Ruta } from "@/components/newwave/mall/Ruta";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import type { Korning as K, Resultat } from "@/lib/bildmallar/korning";
import { godkannBilder, type Svar, taBortKorningen } from "../../actions";

type Flik = "alla" | "klar" | "undantag" | "godkand";
const FLIK_NAMN: Record<Flik, string> = { alla: "Alla", klar: "Klara", undantag: "Undantag", godkand: "Godkända" };
const MARKE: Record<Resultat["status"], [string, string]> = { vantar: ["m-gra", "Väntar"], klar: ["m-bla", "Klar"], undantag: ["m-orange", "Undantag"], godkand: ["m-gron", "Godkänd"] };
const PER_SIDA = 60;
/** Ett skäl utan det som är olika för varje klubb, så att lika undantag räknas ihop. */
const skalet = (s: string) => (s.startsWith("Bilden gick inte att rita") ? "Gick inte att rita" : s.startsWith("Typsnittet saknar") ? "Typsnittet saknar tecken" : s.replace(/\.$/, ""));
const enkel = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export function Korning({ k, oga, design, format, kanGodkanna, utgangen, perZip }: { k: K; oga: React.ReactNode; design: string; format: { id: string; namn: string; matt: string }[]; kanGodkanna: boolean; utgangen: boolean; /** Så många klubbar ligger i varje zip. */ perZip: number }) {
  const router = useRouter();
  const [flik, setFlik] = useState<Flik>("alla");
  const [valda, setValda] = useState<Set<string>>(new Set());
  const [antal, setAntal] = useState(PER_SIDA);
  const [besked, setBesked] = useState<Svar>(null);
  const [stopp, setStopp] = useState<string | null>(null);
  const [stor, setStor] = useState<Resultat | null>(null);
  const [skal, setSkal] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [exportera, setExportera] = useState<Set<string>>(() => new Set(format.map((f) => f.id)));

  // Ritar omgång efter omgång medan sidan är öppen (en loop i taget); sidan läser om resultaten efter varje omgång.
  const borja = useRef(k.kvar > 0);
  // Mellan omläsningarna, när körningen är stor: hur många som är kvar enligt den senaste omgången.
  const [kvarNu, setKvarNu] = useState(k.kvar);
  const manga = k.resultat.length > 200;
  useEffect(() => {
    if (!borja.current || stopp) return;
    let med = true;
    let last = 0;
    (async () => {
      for (;;) {
        const r = await fetch(`/api/v1/bildmallar/korning/${k.id}/omgang`, { method: "POST" }).catch(() => null);
        const j = (await r?.json().catch(() => null)) as { kvar?: number; fel?: string } | null;
        if (!med) return;
        if (!r?.ok || typeof j?.kvar !== "number") return setStopp(j?.fel ?? "Körningen stannade.");
        setKvarNu(j.kvar);
        // Hela listan läses om efter varje omgång, men för tusentals klubbar bara var femtonde sekund.
        if (!manga || !j.kvar || Date.now() - last > 15_000) {
          last = Date.now();
          router.refresh();
        }
        if (!j.kvar) return;
      }
    })();
    return () => {
      med = false;
    };
  }, [k.id, stopp, router, manga]);

  const per = useMemo(() => {
    const n: Record<Flik, number> = { alla: k.resultat.length, klar: 0, undantag: 0, godkand: 0 };
    for (const r of k.resultat) if (r.status !== "vantar") n[r.status]++;
    return n;
  }, [k.resultat]);
  // Undantagen räknade per skäl, de vanligaste först.
  const skalen = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of k.resultat) if (r.status === "undantag") for (const s of new Set(r.skal.map(skalet))) n.set(s, (n.get(s) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [k.resultat]);
  const sok = enkel(q.trim());
  const lista = k.resultat.filter((r) => (flik === "alla" || r.status === flik) && (flik !== "undantag" || !skal || r.skal.some((s) => skalet(s) === skal)) && (!sok || enkel(r.clubName).includes(sok)));
  const valbara = kanGodkanna ? lista.filter((r) => r.harBild && r.status !== "godkand") : [];
  const allaValda = valbara.length > 0 && valbara.every((r) => valda.has(r.clubId));
  const kvar = Math.min(k.kvar, kvarNu);
  const ritade = k.resultat.length - kvar;
  const zipar = Math.ceil(per.godkand / perZip);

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
          kvar ? (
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
        <Ruta knapp={{ label: <Punkter />, className: "m-rund", aria: "Körningen" }} titel="Körningen">
          <form action={taBortKorningen.bind(null, k.id)} onSubmit={(e) => !confirm(per.godkand ? `Ta bort körningen och ${per.godkand === 1 ? "den godkända bilden" : `${per.godkand} godkända bilder`}? Det går inte att ångra.` : "Ta bort körningen och bilderna? Det går inte att ångra.") && e.preventDefault()}>
            <button type="submit" className="m-knapp-tyst m-fara m-bred" data-ta-bort-korning>
              Ta bort körningen
            </button>
          </form>
        </Ruta>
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
            {zipar > 1 ? (
              <div className="m-falt">
                <span className="m-falt-namn">Ladda ner klubbarna</span>
                <div className={`m-val ${exportera.size ? "" : "pointer-events-none opacity-45"}`} data-zipar>
                  {Array.from({ length: zipar }, (_, i) => (
                    <a key={i} href={`${zip}&del=${i + 1}`} download aria-disabled={!exportera.size}>
                      {(i * perZip + 1).toLocaleString("sv-SE")}–{Math.min(per.godkand, (i + 1) * perZip).toLocaleString("sv-SE")}
                    </a>
                  ))}
                </div>
              </div>
            ) : (
              <a href={zip} download className={`m-knapp m-bred ${exportera.size ? "" : "pointer-events-none opacity-45"}`} aria-disabled={!exportera.size} data-zip>
                Ladda ner för {per.godkand.toLocaleString("sv-SE")} {per.godkand === 1 ? "klubb" : "klubbar"}
              </a>
            )}
          </div>
        </Ruta>
      </Sidhuvud>

      {kvar ? (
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

      <div className="m-verktyg">
      <nav className="m-filter" aria-label="Läge">
        {(Object.keys(FLIK_NAMN) as Flik[]).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={flik === f}
            onClick={() => {
              setFlik(f);
              setSkal(null);
              setAntal(PER_SIDA);
            }}
          >
            {FLIK_NAMN[f]} <small>{per[f].toLocaleString("sv-SE")}</small>
          </button>
        ))}
      </nav>
      {k.resultat.length > 24 ? (
        <label className="m-sok">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sök klubb" aria-label="Sök klubb" />
        </label>
      ) : null}
      {flik !== "godkand" && valbara.length > 1 ? (
        <button type="button" className="m-knapp-tyst m-liten" onClick={() => setValda((s) => (allaValda ? new Set([...s].filter((id) => !valbara.some((r) => r.clubId === id))) : new Set([...s, ...valbara.map((r) => r.clubId)])))} data-valj-alla>
          {allaValda ? "Välj inga" : "Välj alla"} <small>{valbara.length.toLocaleString("sv-SE")}</small>
        </button>
      ) : null}
      </div>
      {flik === "undantag" && skalen.length > 1 ? (
        <div className="m-val" role="group" aria-label="Skäl" data-skal>
          {skalen.map(([s, n]) => (
            <button
              key={s}
              type="button"
              aria-pressed={skal === s}
              onClick={() => {
                setSkal(skal === s ? null : s);
                setAntal(PER_SIDA);
              }}
            >
              {s} <small className="ml-1.5 opacity-60">{n.toLocaleString("sv-SE")}</small>
            </button>
          ))}
        </div>
      ) : null}

      {lista.length ? (
        <ul className="grid grid-cols-2 gap-[14px] sm:grid-cols-3 lg:grid-cols-4">
          {lista.slice(0, antal).map((r) => {
            const [farg, lage] = MARKE[r.status];
            const kanValjas = kanGodkanna && r.harBild && r.status !== "godkand";
            return (
              <li key={r.clubId} className="m-kort grid grid-cols-[minmax(0,1fr)] content-start gap-3 p-3" data-klubb={r.clubId}>
                <button type="button" className="m-bild aspect-[4/5] cursor-zoom-in border-0 p-0" disabled={!r.harBild} onClick={() => setStor(r)} aria-label={`Visa ${r.clubName} större`}>
                  {r.harBild ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={bild(r.clubId, `?w=480&s=${r.status}`)} alt="" loading="lazy" />
                  ) : (
                    <span className="m-dam text-[13px]">{r.status === "vantar" ? "Väntar" : "Ingen bild"}</span>
                  )}
                </button>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 px-1 pb-1">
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
