"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import { Kryss, Ruta } from "@/components/newwave/mall/Ruta";
import type { Mottagare as Rad } from "@/lib/forslag/mottagare";
import { type Kundtyp, KUNDTYP_NAMN, KUNDTYPER } from "@/lib/forslag/typer";
import { LAND_NAMN, LANDER } from "@/lib/register/typer";
import { sokKlubb, taBortKunden } from "./actions";

const Pil = () => (
  <span className="m-rund" aria-hidden>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  </span>
);

/** Vem förslaget är till: en klubb ur registret, eller en kund som lagts in här. */
export function Mottagare({ bas, start, kunder, sok }: { bas: string; start: Rad[]; kunder: { id: string; namn: string; typ: Kundtyp; /** Ett förslag gäller kunden: då går den inte att ta bort här. */ forslag: boolean }[]; /** Listan är ett utdrag: sökningen går mot hela registret. */ sok: boolean }) {
  const [q, setQ] = useState("");
  const [rader, setRader] = useState(start);
  const [soker, starta] = useTransition();
  const nr = useRef(0);
  const liten = q.trim().toLocaleLowerCase("sv-SE");
  const traffade = kunder.filter((k) => !liten || k.namn.toLocaleLowerCase("sv-SE").includes(liten));
  const visas = sok ? rader : start.filter((r) => !liten || `${r.namn} ${r.ort}`.toLocaleLowerCase("sv-SE").includes(liten));
  useEffect(() => {
    if (!sok) return;
    const denna = ++nr.current;
    const t = setTimeout(
      () =>
        starta(async () => {
          const r = liten ? await sokKlubb(liten).catch(() => []) : start;
          if (denna === nr.current) setRader(r);
        }),
      liten ? 250 : 0,
    );
    return () => clearTimeout(t);
  }, [liten, sok, start]);
  return (
    <>
      <div className="m-verktyg">
        <SearchBox mall value={q} onChange={setQ} placeholder="Sök klubb eller kund" />
      </div>
      {traffade.length ? (
        <section className="m-kort m-lista">
          <div className="m-list-huvud">
            <h2 className="m-rubrik2">Nya kunder</h2>
          </div>
          <ul>
            {traffade.map((k) => (
              <li key={k.id} className="relative">
                <Link href={`${bas}/ny?kund=${k.id}`} className={`m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px] ${k.forslag ? "" : "pr-[72px]"}`}>
                  <span className="truncate font-semibold">{k.namn}</span>
                  <span className="m-dam">{KUNDTYP_NAMN[k.typ]}</span>
                  <Pil />
                </Link>
                {k.forslag ? null : <TaBort id={k.id} namn={k.namn} />}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className={`m-kort m-lista ${soker ? "opacity-60" : ""}`}>
        <div className="m-list-huvud">
          <h2 className="m-rubrik2">Klubbar</h2>
        </div>
        {visas.length ? (
          <ul>
            {visas.map((k) => (
              <li key={k.id}>
                <Link href={`${bas}/ny?klubb=${k.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{k.namn}</span>
                    {k.ort ? <span className="m-dam block truncate">{k.ort}</span> : null}
                  </span>
                  <span className="m-dam">{k.produkter ? `${k.produkter} ${k.produkter === 1 ? "produkt" : "produkter"}` : ""}</span>
                  <Pil />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Ingen klubb matchar.</p>
        )}
      </section>
    </>
  );
}

/** Tar bort en kund som inget förslag gäller, efter en fråga. */
function TaBort({ id, namn }: { id: string; namn: string }) {
  const router = useRouter();
  const [oppen, setOppen] = useState(false);
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  return (
    <>
      <button type="button" className="m-rund m-kryss absolute right-5 top-1/2 -translate-y-1/2" aria-label={`Ta bort ${namn}`} onClick={() => setOppen(true)}>
        <Kryss />
      </button>
      <Ruta titel={namn} oppen={oppen} onStang={() => setOppen(false)} last={vantar}>
        <div className="grid gap-3">
          <button
            type="button"
            className="m-knapp-tyst m-fara m-bred"
            disabled={vantar}
            onClick={() =>
              start(async () => {
                setFel("");
                const r = await taBortKunden(id).catch(() => ({ fel: "Det gick inte just nu. Försök igen." }));
                if ("fel" in r) setFel(r.fel);
                else router.refresh();
              })
            }
          >
            {vantar ? "Tar bort…" : "Ta bort kunden"}
          </button>
          {fel ? (
            <p role="alert" className="m-fel">
              {fel}
            </p>
          ) : null}
        </div>
      </Ruta>
    </>
  );
}

/** En ny kund: namnet, färgerna och märket, med bekräftad rätt att använda det. */
export function NyKund({ bas }: { bas: string }) {
  const router = useRouter();
  const [oppen, setOppen] = useState(false);
  const [farger, setFarger] = useState<string[]>([]);
  const [fil, setFil] = useState<File | null>(null);
  const [ratt, setRatt] = useState(false);
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  return (
    <>
      <button type="button" className="m-knapp" onClick={() => setOppen(true)}>
        Ny kund
      </button>
      <Ruta titel="Ny kund" oppen={oppen} onStang={() => setOppen(false)} last={vantar}>
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            data.delete("farger");
            for (const f of farger) data.append("farger", f);
            if (fil) data.set("fil", fil);
            data.set("ratt", ratt ? "1" : "");
            start(async () => {
              setFel("");
              const r = await fetch("/api/v1/b2b/forslag/kund", { method: "POST", body: data }).catch(() => null);
              const svar = (await r?.json().catch(() => null)) as { id?: string; error?: string } | null;
              if (svar?.id) router.push(`${bas}/ny?kund=${svar.id}`);
              else setFel(svar?.error ?? "Det gick inte just nu. Försök igen.");
            });
          }}
        >
          <div className="m-falt">
            <label htmlFor="nk-namn">Namn</label>
            <input id="nk-namn" name="namn" required minLength={2} maxLength={80} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="m-falt">
              <label htmlFor="nk-typ">Typ</label>
              <select id="nk-typ" name="typ" defaultValue="klubb">
                {KUNDTYPER.map((t) => (
                  <option key={t} value={t}>
                    {KUNDTYP_NAMN[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="m-falt">
              <label htmlFor="nk-land">Land</label>
              <select id="nk-land" name="land" defaultValue="SE">
                {LANDER.map((l) => (
                  <option key={l} value={l}>
                    {LAND_NAMN[l]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="m-falt" role="group" aria-label="Färger">
            <span className="m-falt-namn">Färger</span>
            <div className="flex flex-wrap items-center gap-3">
              {farger.map((f, i) => (
                <span key={i} className="relative">
                  <input type="color" value={f} aria-label={`Färg ${i + 1}`} onChange={(e) => setFarger((l) => l.map((x, n) => (n === i ? e.target.value : x)))} className="block h-11 w-11 cursor-pointer appearance-none rounded-full border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-[var(--m-line-2)]" />
                  <button type="button" aria-label={`Ta bort färg ${i + 1}`} onClick={() => setFarger((l) => l.filter((_, n) => n !== i))} className="m-rund absolute -right-2 -top-2 h-6 w-6 bg-[var(--m-surface)]">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
                      <path d="M7 7l10 10M17 7 7 17" />
                    </svg>
                  </button>
                </span>
              ))}
              {farger.length < 4 ? (
                <button type="button" className="m-knapp-tyst m-liten" onClick={() => setFarger((l) => [...l, ["#0A3D91", "#FFFFFF", "#D7263D", "#111111"][l.length]])}>
                  Lägg till
                </button>
              ) : null}
            </div>
          </div>
          <div className="m-falt">
            <label htmlFor="nk-fil">Märke</label>
            <input id="nk-fil" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp,application/pdf" onChange={(e) => setFil(e.target.files?.[0] ?? null)} className="text-[14px]" />
          </div>
          {fil ? (
            <label className="flex items-start gap-2 text-[14px] leading-[1.45]">
              <input type="checkbox" checked={ratt} onChange={(e) => setRatt(e.target.checked)} className="mt-[3px]" />
              Kunden har gett oss rätt att använda märket.
            </label>
          ) : null}
          {fel ? (
            <p role="alert" className="m-fel">
              {fel}
            </p>
          ) : null}
          <button className="m-knapp m-bred" disabled={vantar || (Boolean(fil) && !ratt)}>
            {vantar ? "Sparar…" : "Välj design och plagg"}
          </button>
        </form>
      </Ruta>
    </>
  );
}
