"use client";

import { useActionState, useEffect, useRef } from "react";
import { ROLL_NAMN, ROLLER, type Roll } from "@/lib/konto/roller";
import { andraRoll, bjudIn, sparaEntra, type Svar, taBort, taBortEntra } from "./actions";

const falt = "h-11 w-full rounded-xl bg-[#F4F4F2] px-3.5 text-[15px] outline-none transition focus:bg-white focus:shadow-[inset_0_0_0_2px_#111]";
const svart = "inline-flex h-11 items-center justify-center rounded-full bg-[var(--club)] px-5 text-[14px] font-semibold text-white transition hover:opacity-90 disabled:opacity-60";
const ljus = "inline-flex h-9 items-center justify-center rounded-full px-3.5 text-[13px] font-semibold shadow-[inset_0_0_0_1px_rgba(17,17,17,0.14)] transition hover:shadow-[inset_0_0_0_1px_rgba(17,17,17,0.4)] disabled:opacity-60";

function Besked({ s }: { s: Svar }) {
  if (!s) return null;
  if ("fel" in s)
    return (
      <p role="alert" className="mt-2 text-[13.5px] text-[#B42318]">
        {s.fel}
      </p>
    );
  return (
    <p role="status" className="mt-2 text-[13.5px] text-[#1F6B3A]">
      {s.ok}
      {s.utveckling ? (
        <>
          {" "}
          Utvecklingsläge, inget mejl skickas:{" "}
          <a href={s.utveckling} className="font-medium text-[#111] underline">
            inbjudningslänken
          </a>
        </>
      ) : null}
    </p>
  );
}

function RollSelect({ name = "roll", defaultValue, onChange }: { name?: string; defaultValue?: Roll; onChange?: () => void }) {
  return (
    <select name={name} defaultValue={defaultValue ?? ""} required onChange={onChange} className={`${falt} appearance-none pr-8`}>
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

export function Inbjudan() {
  const [s, action, pending] = useActionState<Svar, FormData>(bjudIn, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (s && "ok" in s) form.current?.reset();
  }, [s]);
  return (
    <form ref={form} action={action}>
      <div className="grid gap-2.5 sm:grid-cols-[1.3fr_1fr_0.9fr_auto]">
        <input name="epost" type="email" required placeholder="E-post" aria-label="E-post" autoComplete="off" className={falt} />
        <input name="namn" placeholder="Namn" aria-label="Namn" autoComplete="off" className={falt} />
        <RollSelect />
        <button type="submit" disabled={pending} className={svart}>
          {pending ? "Bjuder in…" : "Bjud in"}
        </button>
      </div>
      <Besked s={s} />
    </form>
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
        <RollSelect defaultValue={roll} onChange={() => form.current?.requestSubmit()} />
      </fieldset>
      {s && "fel" in s ? <Besked s={s} /> : null}
    </form>
  );
}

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
      <button type="submit" disabled={pending} className={ljus}>
        Ta bort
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
    <form ref={form} action={action}>
      <div className="grid gap-2.5 sm:grid-cols-[1.6fr_0.9fr_auto]">
        <input name="varde" required placeholder="Gruppens id eller approllens värde" aria-label="Gruppens id eller approllens värde" autoComplete="off" spellCheck={false} className={`${falt} font-mono text-[13.5px]`} />
        <RollSelect />
        <button type="submit" disabled={pending} className={svart}>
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
      <button type="submit" disabled={pending} className={ljus}>
        Ta bort
      </button>
    </form>
  );
}
