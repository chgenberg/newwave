"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { useFar } from "@/components/newwave/Behorighet";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Importera } from "@/components/newwave/register/Importera";
import { KlubbMarke, skicka } from "@/components/newwave/register/KlubbMarke";
import { NyKlubb } from "@/components/newwave/register/NyKlubb";
import { Besked, Falt, Lage, Uppgifter } from "@/components/newwave/register/Uppgifter";
import { LAND_NAMN, type RegKlubb, TYP_NAMN } from "@/lib/register/typer";
import { spara, type Svar } from "./actions";

/** Märkets adress: det uppladdade (som vektor när den finns), annars registrets. */
export const loggaUrl = (k: Pick<RegKlubb, "id" | "source" | "harLogga" | "marke">) =>
  k.marke ? `/api/v1/register/${k.id}/logga?v=${k.marke}` : k.harLogga ? `/api/v1/register/${k.id}/logga` : k.source === "register" ? `/api/v1/newwave/registry/${k.id}/logo.png` : null;

function Farger({ farger }: { farger: string[] }) {
  return (
    <span className="flex gap-1" aria-label={farger.join(", ")}>
      {farger.slice(0, 4).map((f) => (
        <span key={f} className="h-4 w-4 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: f }} />
      ))}
    </span>
  );
}

export function Marke({ k }: { k: Pick<RegKlubb, "id" | "source" | "harLogga" | "marke" | "namn"> }) {
  const url = loggaUrl(k);
  return (
    <span className="m-bild grid-rows-1 h-11 w-11 shrink-0 p-1.5 shadow-[inset_0_0_0_1px_var(--m-line)]">
      {/* eslint-disable-next-line @next/next/no-img-element -- märkena kommer från registrets egen route */}
      {url ? <img src={url} alt="" loading="lazy" /> : <span className="text-[15px] font-extrabold">{k.namn.slice(0, 1)}</span>}
    </span>
  );
}

const KOLUMNER = "grid-cols-[44px_minmax(0,1fr)_36px] md:grid-cols-[44px_minmax(0,1.6fr)_90px_90px_80px_110px_36px]";

/** En rad i registret; ett klick öppnar klubben i rutan från höger, med märket, granskningen och uppgifterna. */
export function KlubbRad({ k }: { k: RegKlubb }) {
  const router = useRouter();
  const far = useFar();
  return (
    <Ruta
      titel={k.namn}
      bred
      knapp={{
        className: `m-rad m-rad-klick ${KOLUMNER}`,
        label: (
          <>
            <Marke k={k} />
            <span className="min-w-0">
              <span className="block truncate font-semibold">{k.namn}</span>
              <span className="m-dam block truncate">{[k.smeknamn, k.ort].filter(Boolean).join(" · ") || "–"}</span>
            </span>
            <span className="m-dam hidden md:block">{TYP_NAMN[k.typ]}</span>
            <span className="m-dam hidden md:block">{LAND_NAMN[k.land]}</span>
            <span className="hidden md:block">
              <Farger farger={k.farger} />
            </span>
            <span className="hidden md:block">
              <Lage status={k.status} />
            </span>
            <span className="m-rund justify-self-end" aria-hidden>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </span>
          </>
        ),
      }}
    >
      <div className="grid gap-7">
        <KlubbMarke id={k.id} version={k.uppdateradAt} formular={far.register} onAndrad={() => router.refresh()} />
        {far.register ? <Andra k={k} /> : null}
      </div>
    </Ruta>
  );
}

function Andra({ k }: { k: RegKlubb }) {
  const [s, action, pending] = useActionState<Svar, FormData>(spara, null);
  return (
    <form action={action} className="grid gap-4 border-t border-[var(--m-line)] pt-6">
      <input type="hidden" name="id" value={k.id} />
      {/* Fälten visar alltid det sparade, också sedan ändringen ångrats. */}
      <div key={k.uppdateradAt} className="grid gap-4">
        <Uppgifter k={k} />
        <Falt namn="anteckning" etikett="Anteckning" varde={k.anteckning} />
      </div>
      <button type="submit" disabled={pending} className="m-knapp-tyst m-bred">
        {pending ? "Sparar…" : "Spara"}
      </button>
      <Besked s={s} />
    </form>
  );
}

/** Sidans knappar: importera och lägg till, för den som får ändra registret. */
export function Knappar() {
  const router = useRouter();
  const far = useFar();
  if (!far.register) return null;
  return (
    <>
      <Importera onAndrad={() => router.refresh()} />
      <NyKlubb onAndrad={() => router.refresh()} />
    </>
  );
}

/** Godkänner klubbarna som visas, en och en, precis som de stod när sidan öppnades. */
export function GodkannVisade({ klubbar }: { klubbar: { id: string; sedd: string }[] }) {
  const router = useRouter();
  const far = useFar();
  const [klara, setKlara] = useState<number | null>(null);
  const [missade, setMissade] = useState(0);
  if (!far.godkanna || !klubbar.length) return null;
  const kor = async () => {
    if (!window.confirm(`Godkänn de ${klubbar.length} klubbarna som visas?`)) return;
    let fel = 0;
    setMissade(0);
    for (const [i, k] of klubbar.entries()) {
      setKlara(i);
      await skicka(`/api/v1/register/${k.id}/granska`, { val: "godkann", sedd: k.sedd }).catch(() => fel++);
    }
    setKlara(null);
    setMissade(fel);
    router.refresh();
  };
  return (
    <span className="flex items-center gap-3">
      {missade ? <span className="m-dam">{missade} hade ändrats</span> : null}
      <button type="button" disabled={klara !== null} onClick={kor} className="m-knapp-tyst m-liten">
        {klara !== null ? `Godkänner ${klara + 1} av ${klubbar.length}…` : `Godkänn de ${klubbar.length} som visas`}
      </button>
    </span>
  );
}
