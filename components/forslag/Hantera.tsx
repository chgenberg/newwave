"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Punkter, Ruta } from "@/components/newwave/mall/Ruta";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { skapaUrForslag } from "@/components/salj/actions";
import { type Kundsvar, SVAR_NAMN } from "@/lib/forslag/typer";
import { last, sparaForslag, stangAv, taBort, tillKollektion } from "./actions";

type F = { id: string; rubrik: string; meddelande: string; visaPriser: boolean; lage: "utkast" | "skickat"; aterkallad: boolean; klubb: string; visningar: number; /** Förslaget är öppnat i klubbflödet, eller klubben har fått sina produkter. */ kollektion: "" | "borjad" | "klar"; /** Kunden väntar på granskning i klubbregistret. */ vantar: boolean; /** Mockuper till någon utan produkter, inte klubbens publicerade produkter. */ mockuper: boolean; url: string };
type V = { id: string; titel: string; rad: string; pris: string | null; bild: string };
const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

/** Förslaget: ett utkast rättas och skickas, ett skickat har sin länk och kundens svar. */
export function Hantera({ bas, oga, f, varor, svar, priser, kollektion, saljmaterial }: { bas: string; oga: React.ReactNode; f: F; varor: V[]; svar: Kundsvar[]; priser: boolean; kollektion: boolean; saljmaterial: string }) {
  const router = useRouter();
  const utkast = f.lage === "utkast";
  const [rubrik, setRubrik] = useState(f.rubrik);
  const [meddelande, setMeddelande] = useState(f.meddelande);
  const [visaPriser, setVisaPriser] = useState(f.visaPriser);
  const [bort, setBort] = useState<Set<string>>(() => new Set());
  const [kopierad, setKopierad] = useState(false);
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  const andrat = rubrik !== f.rubrik || meddelande !== f.meddelande || visaPriser !== f.visaPriser || bort.size > 0;
  const nya = svar.some((s) => !s.sedd);
  useEffect(() => {
    // Den som har svaren framför sig har läst dem.
    if (nya) void last(f.id).catch(() => undefined);
  }, [nya, f.id]);
  const kor = <T extends object>(gor: () => Promise<({ ok: true } & T) | { fel: string }>, sedan?: (r: { ok: true } & T) => void) =>
    start(async () => {
      setFel("");
      const r = await gor().catch(() => ({ fel: "Det gick inte just nu. Försök igen." }));
      if ("fel" in r) setFel(r.fel);
      else if (sedan) sedan(r);
      else router.refresh();
    });
  const spara = (skicka: boolean) => kor(() => sparaForslag(f.id, { rubrik, meddelande, visaPriser, ...(utkast && bort.size ? { varor: varor.filter((v) => !bort.has(v.id)).map((v) => v.id) } : {}), skicka }));
  const material = (slag: "presentation" | "blad") => kor(() => skapaUrForslag(f.id, slag), (r) => router.push(`${saljmaterial}/${r.id}`));
  return (
    <div className="m-sida">
      <Sidhuvud oga={oga} titel={f.klubb}>
        <Ruta knapp={{ label: "Säljmaterial", className: "m-knapp-tyst" }} titel="Säljmaterial">
          <div className="grid gap-2">
            <button type="button" className="m-knapp-tyst m-bred" disabled={vantar} onClick={() => material("presentation")}>
              Presentation
            </button>
            <button type="button" className="m-knapp-tyst m-bred" disabled={vantar} onClick={() => material("blad")}>
              Säljblad
            </button>
            {fel ? <p className="m-fel">{fel}</p> : null}
          </div>
        </Ruta>
        {kollektion && !utkast ? (
          <button type="button" className={svar[0]?.svar === "gillar" ? "m-knapp" : "m-knapp-tyst"} disabled={vantar} onClick={() => kor(() => tillKollektion(f.id), (r) => router.push(r.url))}>
            {f.vantar ? "Granska kunden" : f.kollektion === "klar" ? "Öppna klubbkollektionen" : f.kollektion ? "Fortsätt med klubbkollektionen" : "Gör till klubbkollektion"}
          </button>
        ) : null}
        <Mer aterkallad={f.aterkallad} utkast={utkast} vantar={vantar} stang={() => kor(() => stangAv(f.id, !f.aterkallad))} bort={() => kor(() => taBort(f.id), () => router.push(bas))} />
      </Sidhuvud>
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      {svar.length ? <Svaren svar={svar} /> : null}
      <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid grid-cols-2 gap-[14px] xl:grid-cols-3">
          {varor.map((v) => {
            const av = bort.has(v.id);
            return (
              <figure key={v.id} className={`m-kort grid content-start gap-3 p-3 ${av ? "opacity-40" : ""}`}>
                <span className="m-bild aspect-square [&>img]:absolute [&>img]:inset-0">
                  {/* eslint-disable-next-line @next/next/no-img-element -- bilderna ritas av sajten själv */}
                  {v.bild ? <img src={v.bild} alt={v.titel} loading="lazy" /> : null}
                </span>
                <figcaption className="grid gap-1 px-1">
                  <span className="text-[14px] font-semibold leading-[1.3]">{v.titel}</span>
                  <span className="m-dam">{v.rad}</span>
                  {visaPriser && v.pris ? <span className="text-[14px] font-semibold">{v.pris}</span> : null}
                </figcaption>
                {utkast && varor.length > 1 ? (
                  <button type="button" className="m-knapp-tyst m-liten justify-self-start" disabled={!av && varor.length - bort.size <= 1} onClick={() => setBort((s) => (av ? new Set([...s].filter((x) => x !== v.id)) : new Set([...s, v.id])))}>
                    {av ? "Ta med" : "Ta bort"}
                  </button>
                ) : null}
              </figure>
            );
          })}
          {!varor.length ? <p className="m-kort m-tomt col-span-full border-t-0">Produkterna är inte längre publicerade.</p> : null}
        </div>
        <aside className="grid gap-[14px] lg:sticky lg:top-6">
          {!utkast ? (
            <section className="m-kort grid gap-3 p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="m-rubrik2">Länk</h2>
                <span className={`m-marke ${f.aterkallad ? "m-gra" : f.visningar ? "m-gron" : "m-gra"}`}>{f.aterkallad ? "Avstängd" : f.visningar ? `Öppnad ${f.visningar} ggr` : "Inte öppnad"}</span>
              </div>
              {f.aterkallad || !f.url ? null : (
                <>
                  <input readOnly value={f.url} aria-label="Länken" className="m-in text-[12.5px]" onFocus={(e) => e.target.select()} />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className="m-knapp m-liten"
                      onClick={() =>
                        void navigator.clipboard.writeText(f.url).then(
                          () => setKopierad(true),
                          () => setFel("Det gick inte att kopiera. Markera länken i stället."),
                        )
                      }
                    >
                      {kopierad ? "Kopierad" : "Kopiera"}
                    </button>
                    <a href={f.url} target="_blank" rel="noopener" className="m-knapp-tyst m-liten">
                      Öppna
                    </a>
                  </div>
                  <p className="m-dam">Gäller i 30 dagar.</p>
                </>
              )}
            </section>
          ) : null}
          <section className="m-kort grid gap-4 p-5">
            <div className="m-falt">
              <label htmlFor="fo-rubrik">Rubrik</label>
              <input id="fo-rubrik" value={rubrik} maxLength={120} onChange={(e) => setRubrik(e.target.value)} />
            </div>
            <div className="m-falt">
              <label htmlFor="fo-medd">Meddelande</label>
              <textarea id="fo-medd" rows={6} value={meddelande} maxLength={4000} onChange={(e) => setMeddelande(e.target.value)} />
            </div>
            {priser ? (
              <label className="flex items-center gap-2 text-[14px]">
                <input type="checkbox" checked={visaPriser} onChange={(e) => setVisaPriser(e.target.checked)} />
                Visa priser
              </label>
            ) : null}
            {utkast ? (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="m-knapp-tyst" disabled={vantar || !andrat} onClick={() => spara(false)}>
                  Spara
                </button>
                <button type="button" className="m-knapp" disabled={vantar || !rubrik.trim()} onClick={() => spara(true)}>
                  {vantar ? "Vänta…" : "Klart att skicka"}
                </button>
              </div>
            ) : (
              <button type="button" className="m-knapp-tyst" disabled={vantar || !andrat || !rubrik.trim()} onClick={() => spara(false)}>
                {vantar ? "Sparar…" : "Spara"}
              </button>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Svaren({ svar }: { svar: Kundsvar[] }) {
  return (
    <section className="m-kort m-lista">
      <div className="m-list-huvud">
        <h2 className="m-rubrik2">Kundens svar</h2>
      </div>
      <ul>
        {svar.map((s) => (
          <li key={s.id} className="grid gap-3 border-t border-[var(--m-line)] px-6 py-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`m-marke ${s.svar === "gillar" ? "m-gron" : "m-gul"}`}>{SVAR_NAMN[s.svar]}</span>
              <span className="m-dam">{tid(s.at)}</span>
            </div>
            {s.kommentar ? <p className="whitespace-pre-line text-[15px] leading-[1.5] [overflow-wrap:anywhere]">{s.kommentar}</p> : null}
            {s.varor.length ? (
              <ul className="grid gap-2">
                {s.varor.map((v) => (
                  <li key={v.id} className="grid gap-1 text-[14px] sm:grid-cols-[minmax(0,220px)_110px_minmax(0,1fr)] sm:gap-3">
                    <span className="font-semibold">{v.titel}</span>
                    <span className="text-[var(--m-muted)]">{v.svar ? SVAR_NAMN[v.svar] : ""}</span>
                    <span className="[overflow-wrap:anywhere]">{v.kommentar}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Mer({ aterkallad, utkast, vantar, stang, bort }: { aterkallad: boolean; utkast: boolean; vantar: boolean; stang: () => void; bort: () => void }) {
  const [oppen, setOppen] = useState(false);
  const [fraga, setFraga] = useState(false);
  return (
    <>
      <button type="button" className="m-rund" aria-label="Fler val" aria-haspopup="dialog" onClick={() => setOppen(true)}>
        <Punkter />
      </button>
      <Ruta titel="Fler val" oppen={oppen} onStang={() => setOppen(false)} last={vantar}>
        <div className="grid gap-2">
          {!utkast ? (
            <button type="button" className="m-knapp-tyst m-bred" disabled={vantar} onClick={stang}>
              {aterkallad ? "Öppna länken igen" : "Stäng av länken"}
            </button>
          ) : null}
          {fraga ? (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="m-knapp-tyst" onClick={() => setFraga(false)}>
                Behåll
              </button>
              <button type="button" className="m-knapp-tyst m-fara" disabled={vantar} onClick={bort}>
                Ta bort
              </button>
            </div>
          ) : (
            <button type="button" className="m-knapp-tyst m-bred m-fara" onClick={() => setFraga(true)}>
              Ta bort förslaget
            </button>
          )}
        </div>
      </Ruta>
    </>
  );
}
