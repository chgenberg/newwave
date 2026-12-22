"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Kryss, Ruta } from "@/components/newwave/mall/Ruta";
import { ROLL_NAMN, ROLLER, type Roll } from "@/lib/konto/roller";
import { andraRoll, bjudIn, sattAi, sattAiFunk, sattAnmalanKlar, sattKlubbar, sparaEntra, sparaMarkning, type Svar, taBort, taBortEntra } from "./actions";
import { AiMarke } from "@/components/newwave/AiMarke";
import { AI_ETIKETT } from "@/lib/ai/etikett";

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

function RollSelect({ name = "roll", defaultValue, onChange, liten }: { name?: string; defaultValue?: Roll; onChange?: () => void; liten?: boolean }) {
  return (
    <select name={name} defaultValue={defaultValue ?? ""} required onChange={onChange} aria-label="Roll" className={`m-in ${liten ? "min-h-9 px-3 text-[13.5px]" : ""}`}>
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

/** Bjud in: en ruta från höger med e-post, namn och roll. */
export function Inbjudan() {
  const [s, action, pending] = useActionState<Svar, FormData>(bjudIn, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (s && "ok" in s) form.current?.reset();
  }, [s]);
  return (
    <Ruta knapp={{ label: "Bjud in" }} titel="Bjud in">
      <form ref={form} action={action} className="grid gap-5">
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
          <RollSelect />
        </div>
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

/** Klubbarna en användare med klubbspärr når: en ruta med bolagets klubbar att kryssa i, och en sökning. */
export function KlubbVal({ anvandare, namn, valda, klubbar }: { anvandare: string; namn: string; valda: string[]; klubbar: { id: string; namn: string }[] }) {
  const [s, action, pending] = useActionState<Svar, FormData>(sattKlubbar, null);
  const [q, setQ] = useState("");
  const [val, setVal] = useState(() => new Set(valda));
  const t = q.trim().toLowerCase();
  const visade = klubbar.filter((k) => !t || k.namn.toLowerCase().includes(t) || val.has(k.id));
  return (
    <Ruta knapp={{ label: valda.length ? `${valda.length} ${valda.length === 1 ? "klubb" : "klubbar"}` : "Välj klubbar", className: "m-knapp-tyst m-liten" }} titel={namn} bred>
      <form action={action} className="grid gap-4">
        <input type="hidden" name="anvandare" value={anvandare} />
        {[...val].map((id) => (
          <input key={id} type="hidden" name="klubb" value={id} />
        ))}
        <div className="m-sok w-full max-w-none">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sök klubb" aria-label="Sök klubb" />
        </div>
        <ul className="m-kort m-lista max-h-[50vh] overflow-y-auto">
          {visade.map((k) => (
            <li key={k.id}>
              <label className="m-rad m-rad-klick min-h-[48px] grid-cols-[20px_minmax(0,1fr)]">
                <input type="checkbox" checked={val.has(k.id)} onChange={(e) => setVal((v) => (e.target.checked ? new Set([...v, k.id]) : new Set([...v].filter((x) => x !== k.id))))} />
                <span className="truncate">{k.namn}</span>
              </label>
            </li>
          ))}
          {!visade.length ? <li className="m-tomt">Ingen klubb hittades.</li> : null}
        </ul>
        <button type="submit" disabled={pending} className="m-knapp m-bred">
          {pending ? "Sparar…" : `Spara ${val.size} ${val.size === 1 ? "klubb" : "klubbar"}`}
        </button>
        <Besked s={s} />
      </form>
    </Ruta>
  );
}

/** AI-omkopplaren: av stänger alla anrop till AI-modellerna på plattformen. */
export function AiBrytare({ pa, last, funktion, etikett = "AI" }: { pa: boolean; last: boolean; funktion?: string; etikett?: string }) {
  const [vantar, starta] = useTransition();
  const [lage, setLage] = useState(pa);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={lage}
      aria-label={etikett}
      className="m-brytare"
      disabled={last || vantar}
      onClick={() =>
        starta(async () => {
          const r = funktion ? await sattAiFunk(funktion, !lage) : await sattAi(!lage);
          if (r && "ok" in r) setLage(!lage);
        })
      }
      data-ai={funktion ?? ""}
    />
  );
}

/** Bolagets märkning av AI-bilder: texten, ikonen och om den står i bilden eller under den, och adressen för frågor om AI. */
export function Markning({ text, ikon, placering, kontakt, standard }: { text: string; ikon: boolean; placering: "i" | "under"; kontakt: string; /** Serverns adress, som gäller när bolaget inte har en egen. */ standard: string }) {
  const [s, action, pending] = useActionState<Svar, FormData>(sparaMarkning, null);
  const [t, setT] = useState(text);
  const [i, setI] = useState(ikon);
  const [p, setP] = useState(placering);
  return (
    <form action={action} className="grid gap-4 border-t border-[var(--m-line)] px-6 py-5">
      <div className="flex flex-wrap items-end gap-4">
        <div className="m-falt min-w-[220px] flex-1">
          <label htmlFor="ai-text">Märkningens text</label>
          <input id="ai-text" name="text" value={t} maxLength={40} onChange={(e) => setT(e.target.value)} />
        </div>
        <div className="m-falt">
          <span className="m-falt-namn">Placering</span>
          <div className="m-filter" role="group" aria-label="Placering">
            <button type="button" aria-pressed={p === "i"} onClick={() => setP("i")}>
              I bilden
            </button>
            <button type="button" aria-pressed={p === "under"} onClick={() => setP("under")}>
              Under bilden
            </button>
          </div>
          <input type="hidden" name="placering" value={p} />
        </div>
        <label className="flex items-center gap-3 pb-2 text-[14px]">
          <button type="button" role="switch" aria-checked={i} aria-label="Ikon" className="m-brytare" onClick={() => setI(!i)} />
          Ikon
          <input type="hidden" name="ikon" value={i ? "1" : "0"} />
        </label>
        <div className="m-falt min-w-[220px] flex-1">
          <label htmlFor="ai-kontakt">E-post för frågor om AI</label>
          <input id="ai-kontakt" name="kontakt" type="email" defaultValue={kontakt} placeholder={standard} maxLength={200} autoComplete="off" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid gap-1.5" aria-hidden>
          <span className="relative block h-[72px] w-[220px] rounded-[var(--m-r-sm)] bg-[var(--m-tint)]">
            <AiMarke m={{ text: t || AI_ETIKETT, ikon: i, placering: p }} />
          </span>
          <AiMarke m={{ text: t || AI_ETIKETT, ikon: i, placering: p }} plats="under" />
        </span>
        <button type="submit" className="m-knapp-tyst m-liten" disabled={pending}>
          {pending ? "Sparar…" : "Spara"}
        </button>
        <Besked s={s} />
      </div>
    </form>
  );
}

/** Knappen på en anmälan om AI: klar, eller öppna igen. */
export function AnmalanKlar({ id, klar }: { id: string; klar: boolean }) {
  const [vantar, starta] = useTransition();
  return (
    <button type="button" className="m-knapp-tyst m-liten" disabled={vantar} onClick={() => starta(async () => void (await sattAnmalanKlar(id, !klar)))}>
      {klar ? "Öppna igen" : "Klar"}
    </button>
  );
}
