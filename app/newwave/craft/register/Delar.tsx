"use client";

import { useActionState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { LAND_NAMN, LANDER, type RegKlubb, STATUS_NAMN, TYP_NAMN, TYPER } from "@/lib/register/typer";
import { avvisa, godkann, importera, laggTill, spara, type Svar } from "./actions";

const MARKE = { ny: "m-gul", godkand: "m-gron", andrad: "m-orange", avvisad: "m-rod" } as const;

export const loggaUrl = (k: Pick<RegKlubb, "id" | "source" | "harLogga">) => (k.harLogga ? `/api/v1/register/${k.id}/logga` : k.source === "register" ? `/api/v1/newwave/registry/${k.id}/logo.png` : null);

function Besked({ s }: { s: Svar }) {
  if (!s) return null;
  return "fel" in s ? (
    <p role="alert" className="m-fel">
      {s.fel}
    </p>
  ) : (
    <p role="status" className="m-dam">
      {s.ok}
    </p>
  );
}

function Falt({ namn, etikett, varde, typ = "text", lista }: { namn: string; etikett: string; varde?: string; typ?: string; lista?: { v: string; t: string }[] }) {
  const id = `reg-${namn}`;
  return (
    <div className="m-falt">
      <label htmlFor={id}>{etikett}</label>
      {lista ? (
        <select id={id} name={namn} defaultValue={varde}>
          {lista.map((o) => (
            <option key={o.v} value={o.v}>
              {o.t}
            </option>
          ))}
        </select>
      ) : (
        <input id={id} name={namn} type={typ} defaultValue={varde} autoComplete="off" />
      )}
    </div>
  );
}

const TYPLISTA = TYPER.map((t) => ({ v: t, t: TYP_NAMN[t] }));
const LANDLISTA = LANDER.map((l) => ({ v: l, t: LAND_NAMN[l] }));

/** Klubbens uppgifter: samma fält för en ny klubb och för en som ändras. */
function Uppgifter({ k }: { k?: RegKlubb }) {
  return (
    <>
      <Falt namn="namn" etikett="Namn" varde={k?.namn} />
      <div className="grid grid-cols-2 gap-4">
        <Falt namn="smeknamn" etikett="Smeknamn" varde={k?.smeknamn} />
        <Falt namn="kortnamn" etikett="Förkortning" varde={k?.kortnamn} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Falt namn="typ" etikett="Typ" varde={k?.typ ?? "klubb"} lista={TYPLISTA} />
        <Falt namn="land" etikett="Land" varde={k?.land ?? "SE"} lista={LANDLISTA} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Falt namn="sport" etikett="Sport" varde={k?.sport} />
        <Falt namn="ort" etikett="Ort" varde={k?.ort} />
      </div>
      <Falt namn="webb" etikett="Webbplats" varde={k?.webb} typ="url" />
      <Falt namn="farger" etikett="Färger" varde={k?.farger.join(" ")} />
      <div className="grid grid-cols-2 gap-4">
        <Falt namn="typsnitt_rubrik" etikett="Typsnitt, rubriker" varde={k?.typsnitt?.heading} />
        <Falt namn="typsnitt_brod" etikett="Typsnitt, text" varde={k?.typsnitt?.body} />
      </div>
      <div className="m-falt">
        <label htmlFor="reg-logga">Märke</label>
        <input id="reg-logga" name="logga" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="text-[13.5px]" />
        <label className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-snug">
          <input type="checkbox" name="ratt" value="1" className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" />
          <span>Klubben har gett oss rätt att använda märket.</span>
        </label>
      </div>
    </>
  );
}

function Farger({ farger }: { farger: string[] }) {
  return (
    <span className="flex gap-1" aria-label={farger.join(", ")}>
      {farger.slice(0, 4).map((f) => (
        <span key={f} className="h-4 w-4 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: f }} />
      ))}
    </span>
  );
}

function Marke({ k }: { k: RegKlubb }) {
  const url = loggaUrl(k);
  return (
    <span className="m-bild h-11 w-11 shrink-0 p-1.5 shadow-[inset_0_0_0_1px_var(--m-line)]">
      {/* eslint-disable-next-line @next/next/no-img-element -- märkena kommer från registrets egen route */}
      {url ? <img src={url} alt="" loading="lazy" /> : <span className="text-[15px] font-extrabold">{k.namn.slice(0, 1)}</span>}
    </span>
  );
}

const KOLUMNER = "grid-cols-[44px_minmax(0,1fr)_36px] md:grid-cols-[44px_minmax(0,1.6fr)_90px_90px_80px_110px_36px]";

/** En rad i registret; ett klick öppnar klubben i rutan från höger, med uppgifterna, märket och granskningen. */
export function KlubbRad({ k }: { k: RegKlubb }) {
  const [s, action, pending] = useActionState<Svar, FormData>(spara, null);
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
              <span className={`m-marke ${MARKE[k.status]}`}>{STATUS_NAMN[k.status]}</span>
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
      <div className="grid gap-6">
        <div className="flex items-center gap-4">
          <Marke k={k} />
          <span className={`m-marke ${MARKE[k.status]}`}>{STATUS_NAMN[k.status]}</span>
          {k.godkandAt ? <span className="m-dam">{new Date(k.godkandAt).toLocaleDateString("sv-SE")}</span> : null}
        </div>
        {k.status !== "godkand" ? (
          <div className="flex flex-wrap gap-2">
            <form action={godkann}>
              <input type="hidden" name="id" value={k.id} />
              <button type="submit" className="m-knapp">
                Godkänn
              </button>
            </form>
            {k.status !== "avvisad" ? (
              <form action={avvisa} className="flex gap-2">
                <input type="hidden" name="id" value={k.id} />
                <input name="skal" placeholder="Varför?" aria-label="Varför avvisas klubben?" className="m-in w-40" />
                <button type="submit" className="m-knapp-tyst">
                  Avvisa
                </button>
              </form>
            ) : null}
          </div>
        ) : null}
        {k.anteckning ? <p className="m-dam">{k.anteckning}</p> : null}
        <form action={action} className="grid gap-4">
          <input type="hidden" name="id" value={k.id} />
          <Uppgifter k={k} />
          <Falt namn="anteckning" etikett="Anteckning" varde={k.anteckning} />
          <button type="submit" disabled={pending} className="m-knapp-tyst m-bred">
            {pending ? "Sparar…" : "Spara"}
          </button>
          <Besked s={s} />
        </form>
      </div>
    </Ruta>
  );
}

export function NyKlubb() {
  const [s, action, pending] = useActionState<Svar, FormData>(laggTill, null);
  return (
    <Ruta knapp={{ label: "Lägg till", className: "m-knapp" }} titel="Lägg till" bred>
      <form action={action} className="grid gap-4">
        <Uppgifter />
        <button type="submit" disabled={pending} className="m-knapp m-bred">
          {pending ? "Lägger till…" : "Lägg till"}
        </button>
        <Besked s={s} />
      </form>
    </Ruta>
  );
}

export function Importera() {
  const [s, action, pending] = useActionState<Svar, FormData>(importera, null);
  return (
    <Ruta knapp={{ label: "Importera", className: "m-knapp-tyst" }} titel="Importera">
      <form action={action} className="grid gap-4">
        <div className="m-falt">
          <label htmlFor="imp-fil">CSV-fil</label>
          <input id="imp-fil" name="fil" type="file" accept=".csv,text/csv,text/plain" className="text-[13.5px]" />
        </div>
        <div className="m-falt">
          <label htmlFor="imp-text">Eller klistra in</label>
          <textarea id="imp-text" name="text" rows={6} placeholder={"namn;typ;smeknamn;land;sport;ort;färger\nFC St. Pauli;klubb;Kiezkicker;DE;Fußball;Hamburg;#5C3A21 #FFFFFF"} className="font-mono text-[12.5px]" />
        </div>
        <button type="submit" disabled={pending} className="m-knapp m-bred">
          {pending ? "Importerar…" : "Importera"}
        </button>
        <Besked s={s} />
      </form>
    </Ruta>
  );
}
