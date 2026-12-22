"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Kryss, Ruta } from "@/components/newwave/mall/Ruta";
import { KlubbValjare } from "@/components/konto/KlubbValjare";
import type { KlubbTraff } from "@/lib/konto/klubbsok";
import type { KundTyp } from "@/lib/konto/kund";
import { arKlubbsparr, justerbara, RATT_NAMN, type Ratt, ROLL_NAMN, ROLLER, type Roll } from "@/lib/konto/roller";
import { andraRoll, bjudIn, kopplaKund, raderaKund, sattAvstangd, sattKlubbar, sattRattighet, sparaEntra, sparaKunden, type Svar, taBort, taBortEntra } from "./actions";

function Besked({ s }: { s: Svar }) {
  if (!s) return null;
  if ("fel" in s)
    return (
      <p role="alert" className="m-fel">
        {s.fel}
      </p>
    );
  return (
    <p role="status" className="m-dam">
      {s.ok}
      {s.utveckling ? (
        <>
          {" "}
          Utvecklingsläge:{" "}
          <a href={s.utveckling} className="m-lank underline">
            inbjudningslänken
          </a>
        </>
      ) : null}
    </p>
  );
}

function RollSelect({ name = "roll", defaultValue, onChange, liten }: { name?: string; defaultValue?: Roll; onChange?: (roll: Roll) => void; liten?: boolean }) {
  return (
    <select name={name} defaultValue={defaultValue ?? ""} required onChange={(e) => onChange?.(e.target.value as Roll)} aria-label="Roll" className={`m-in ${liten ? "min-h-9 pl-3 pr-9 text-[13.5px]" : ""}`}>
      {defaultValue ? null : (
        <option value="" disabled>
          Välj roll
        </option>
      )}
      {ROLLER.map((r) => (
        <option key={r} value={r}>
          {ROLL_NAMN[r]}
        </option>
      ))}
    </select>
  );
}

export type KundVal = { id: string; namn: string; typ: KundTyp };

/** Företaget användaren hör till: bara kunder av samma slag som rollen. */
function KundSelect({ kunder, roll, defaultValue = "" }: { kunder: KundVal[]; roll: Roll | ""; defaultValue?: string }) {
  const passar = kunder.filter((k) => k.typ === roll);
  if (!passar.length) return null;
  return (
    <div className="m-falt">
      <span className="m-falt-namn">{roll === "klubb" ? "Klubb" : "Företag"}</span>
      <select name="kund" defaultValue={defaultValue} aria-label="Kund" className="m-in">
        <option value="">Inget</option>
        {passar.map((k) => (
          <option key={k.id} value={k.id}>
            {k.namn}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Bjud in: en ruta från höger med e-post, namn, roll och (för partner och klubb) företaget. */
export function Inbjudan({ kunder }: { kunder: KundVal[] }) {
  const [s, action, pending] = useActionState<Svar, FormData>(bjudIn, null);
  const [roll, setRoll] = useState<Roll | "">("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (s && "ok" in s) form.current?.reset();
  }, [s]);
  return (
    <Ruta knapp={{ label: "Bjud in" }} titel="Bjud in">
      <form ref={form} action={action} onReset={() => setRoll("")} className="grid gap-5">
        <div className="m-falt">
          <label htmlFor="inbjudan-epost">E-post</label>
          <input id="inbjudan-epost" name="epost" type="email" required autoComplete="off" />
        </div>
        <div className="m-falt">
          <label htmlFor="inbjudan-namn">Namn</label>
          <input id="inbjudan-namn" name="namn" autoComplete="off" />
        </div>
        <div className="m-falt">
          <span className="m-falt-namn">Roll</span>
          <RollSelect onChange={setRoll} />
        </div>
        <KundSelect key={roll} kunder={kunder} roll={roll} />
        <button type="submit" disabled={pending} className="m-knapp m-bred">
          {pending ? "Bjuder in…" : "Skicka inbjudan"}
        </button>
        <Besked s={s} />
      </form>
    </Ruta>
  );
}

/** Rollen ändras direkt när den väljs. */
export function RollVal({ anvandare, roll, lasning }: { anvandare: string; roll: Roll; lasning: boolean }) {
  const [s, action, pending] = useActionState<Svar, FormData>(andraRoll, null);
  const form = useRef<HTMLFormElement>(null);
  if (lasning) return <span className="text-[14px]">{ROLL_NAMN[roll]}</span>;
  return (
    <form ref={form} action={action} className="w-full">
      <input type="hidden" name="anvandare" value={anvandare} />
      <fieldset disabled={pending}>
        <RollSelect liten defaultValue={roll} onChange={() => form.current?.requestSubmit()} />
      </fieldset>
      {s && "fel" in s ? <Besked s={s} /> : null}
    </form>
  );
}

/** Krysset på raden; frågan före, eftersom det inte går att ångra. */
export function TaBort({ anvandare, epost }: { anvandare: string; epost: string }) {
  const [s, action, pending] = useActionState<Svar, FormData>(taBort, null);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(`Ta bort ${epost} ur bolaget?`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="anvandare" value={anvandare} />
      <button type="submit" disabled={pending} className="m-rund m-kryss" aria-label={`Ta bort ${epost}`}>
        <Kryss />
      </button>
      {s && "fel" in s ? <Besked s={s} /> : null}
    </form>
  );
}

export function EntraNy() {
  const [s, action, pending] = useActionState<Svar, FormData>(sparaEntra, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (s && "ok" in s) form.current?.reset();
  }, [s]);
  return (
    <form ref={form} action={action} className="grid gap-2">
      <div className="grid gap-2.5 sm:grid-cols-[1.6fr_0.9fr_auto]">
        <input name="varde" required placeholder="Gruppens id eller approllens värde" aria-label="Gruppens id eller approllens värde" autoComplete="off" spellCheck={false} className="m-in font-mono text-[13.5px]" />
        <RollSelect />
        <button type="submit" disabled={pending} className="m-knapp-tyst">
          Koppla
        </button>
      </div>
      <Besked s={s} />
    </form>
  );
}

export function EntraTaBort({ varde }: { varde: string }) {
  const [, action, pending] = useActionState<Svar, FormData>(taBortEntra, null);
  return (
    <form action={action}>
      <input type="hidden" name="varde" value={varde} />
      <button type="submit" disabled={pending} className="m-rund m-kryss" aria-label={`Ta bort kopplingen ${varde}`}>
        <Kryss />
      </button>
    </form>
  );
}

/** Klubbarna en användare med klubbspärr når, valda ur hela klubbregistret. */
export function KlubbVal({ anvandare, namn, valda, forslag }: { anvandare: string; namn: string; valda: KlubbTraff[]; forslag: KlubbTraff[] }) {
  const [s, action, pending] = useActionState<Svar, FormData>(sattKlubbar, null);
  return (
    <Ruta knapp={{ label: valda.length ? `${valda.length} ${valda.length === 1 ? "klubb" : "klubbar"}` : "Välj klubbar", className: "m-knapp-tyst m-liten" }} titel={namn} bred>
      <form action={action} className="grid gap-4">
        <input type="hidden" name="anvandare" value={anvandare} />
        <KlubbValjare valda={valda} forslag={forslag} />
        <button type="submit" disabled={pending} className="m-knapp m-bred">
          {pending ? "Sparar…" : "Spara"}
        </button>
        <Besked s={s} />
      </form>
    </Ruta>
  );
}

/** Det administratören slår av och på för en person (rollen är standard), och företaget för partner och klubb. */
export function Rattigheter({ anvandare, namn, roll, pa, andrade, kunder, kund, avstangd }: { anvandare: string; namn: string; roll: Roll; pa: Ratt[]; andrade: number; kunder: KundVal[]; kund?: string; /** Är kontot avstängt i bolaget? Saknas för den egna raden. */ avstangd?: boolean }) {
  const [s, action, pending] = useActionState<Svar, FormData>(kopplaKund, null);
  const ratter = justerbara(roll);
  if (!ratter.length && avstangd === undefined) return null;
  const harKunder = arKlubbsparr(roll) && kunder.some((k) => k.typ === roll);
  return (
    <Ruta knapp={{ label: !ratter.length ? "Konto" : andrade ? `Rättigheter · ${andrade} ${andrade === 1 ? "ändrad" : "ändrade"}` : "Rättigheter", className: "m-knapp-tyst m-liten", aria: `${ratter.length ? "Rättigheter" : "Konto"} för ${namn}` }} titel={namn}>
      <div className="grid gap-5">
        {ratter.length ? (
          <ul className="m-kort m-lista">
            {ratter.map((r) => (
              <li key={r} className="m-rad min-h-[52px] grid-cols-[minmax(0,1fr)_auto]">
                <span>{RATT_NAMN[r]}</span>
                <RattBrytare anvandare={anvandare} ratt={r} pa={pa.includes(r)} />
              </li>
            ))}
          </ul>
        ) : null}
        {harKunder ? (
          <form action={action} className="grid gap-4">
            <input type="hidden" name="anvandare" value={anvandare} />
            <KundSelect kunder={kunder} roll={roll} defaultValue={kund} />
            <button type="submit" disabled={pending} className="m-knapp m-bred">
              {pending ? "Sparar…" : "Spara"}
            </button>
            <Besked s={s} />
          </form>
        ) : null}
        {avstangd === undefined ? null : <Avstangning anvandare={anvandare} namn={namn} avstangd={avstangd} />}
      </div>
    </Ruta>
  );
}

/** Stänger av kontot i bolaget tillfälligt, eller slår på det igen. Rollen och rättigheterna finns kvar. */
function Avstangning({ anvandare, namn, avstangd }: { anvandare: string; namn: string; avstangd: boolean }) {
  const [vantar, starta] = useTransition();
  const [svar, setSvar] = useState<Svar>(null);
  return (
    <div className="grid gap-3">
      <button
        type="button"
        className={`m-knapp-tyst m-bred ${avstangd ? "" : "m-fara"}`}
        disabled={vantar}
        onClick={() => {
          if (!avstangd && !confirm(`Stänga av ${namn}? Personen loggas ut direkt.`)) return;
          starta(async () => setSvar(await sattAvstangd(anvandare, !avstangd)));
        }}
      >
        {avstangd ? "Slå på kontot" : "Stäng av kontot"}
      </button>
      <Besked s={svar} />
    </div>
  );
}

function RattBrytare({ anvandare, ratt, pa }: { anvandare: string; ratt: Ratt; pa: boolean }) {
  const [vantar, starta] = useTransition();
  const [lage, setLage] = useState(pa);
  const [fel, setFel] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-3">
      {fel ? (
        <span role="alert" className="m-fel">
          {fel}
        </span>
      ) : null}
      <button
        type="button"
        role="switch"
        aria-checked={lage}
        aria-label={RATT_NAMN[ratt]}
        className="m-brytare"
        disabled={vantar}
        onClick={() =>
          starta(async () => {
            const r = await sattRattighet(anvandare, ratt, !lage);
            if (r && "fel" in r) return setFel(r.fel);
            setFel(null);
            setLage(!lage);
          })
        }
      />
    </span>
  );
}

export type KundRad = { id: string; typ: KundTyp; namn: string; klubbar: KlubbTraff[]; anvandare: string[] };

/** En kund (partner eller klubb som företag): namnet, slaget, klubbarna och användarna. Utan `kund` skapas en ny. */
export function KundRuta({ kund, personer }: { kund?: KundRad; personer: { id: string; namn: string; roll: Roll }[] }) {
  const [s, action, pending] = useActionState<Svar, FormData>(sparaKunden, null);
  const [bort, taBortKunden, tarBort] = useActionState<Svar, FormData>(raderaKund, null);
  const [typ, setTyp] = useState<KundTyp>(kund?.typ ?? "partner");
  const passar = personer.filter((p) => p.roll === typ);
  return (
    <Ruta knapp={kund ? { label: "Ändra", className: "m-knapp-tyst m-liten", aria: `Ändra ${kund.namn}` } : { label: "Ny kund", className: "m-knapp-tyst m-liten" }} titel={kund?.namn ?? "Ny kund"} bred>
      <form action={action} className="grid gap-5">
        {kund ? <input type="hidden" name="id" value={kund.id} /> : null}
        <input type="hidden" name="typ" value={typ} />
        <div className="m-filter" role="group" aria-label="Slag">
          {(["partner", "klubb"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={typ === t} onClick={() => setTyp(t)}>
              {t === "partner" ? "Partner" : "Klubb"}
            </button>
          ))}
        </div>
        <div className="m-falt">
          <label htmlFor="kund-namn">Namn</label>
          <input id="kund-namn" name="namn" required maxLength={120} defaultValue={kund?.namn} autoComplete="off" />
        </div>
        <div className="m-falt">
          <span className="m-falt-namn">Klubbar</span>
          <KlubbValjare valda={kund?.klubbar ?? []} />
        </div>
        {passar.length ? (
          <fieldset className="m-falt">
            <legend className="m-falt-namn mb-2">Användare</legend>
            <ul className="m-kort m-lista max-h-[30vh] overflow-y-auto">
              {passar.map((p) => (
                <li key={p.id}>
                  <label className="m-rad m-rad-klick min-h-[48px] grid-cols-[20px_minmax(0,1fr)]">
                    <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--m-ink)]" name="person" value={p.id} defaultChecked={kund?.anvandare.includes(p.id)} />
                    <span className="truncate">{p.namn}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        ) : null}
        <button type="submit" disabled={pending} className="m-knapp m-bred">
          {pending ? "Sparar…" : "Spara"}
        </button>
        <Besked s={s} />
      </form>
      {kund ? (
        <form
          action={taBortKunden}
          className="mt-3 grid gap-3"
          onSubmit={(e) => {
            if (!confirm(`Ta bort ${kund.namn}? Användarna och ordrarna finns kvar.`)) e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={kund.id} />
          <button type="submit" disabled={tarBort} className="m-knapp-tyst m-fara m-bred">
            Ta bort kunden
          </button>
          <Besked s={bort} />
        </form>
      ) : null}
    </Ruta>
  );
}
