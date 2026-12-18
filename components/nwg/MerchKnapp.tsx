"use client";

import { useActionState } from "react";
import { forberedAction, type MerchState, stamAvAction, synkaAction } from "./actions";

const ACTIONS = { synka: { run: synkaAction, label: "Hämta sortimentet", busy: "Hämtar…" }, forbered: { run: forberedAction, label: "Förbered väntande", busy: "Förbereder…" }, stamAv: { run: stamAvAction, label: "Stäm av mot katalogen", busy: "Stämmer av…" } } as const;

/** En knapp i Merch API-delen: hämtar sortimentet, förbereder nästa omgång produkter eller stämmer av mot New Waves katalog, och säger hur det gick. */
export function MerchKnapp({ vad, ghost, disabled }: { vad: keyof typeof ACTIONS; ghost?: boolean; disabled?: boolean }) {
  const a = ACTIONS[vad];
  const [state, action, running] = useActionState<MerchState>(a.run, {});
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      <form action={action}>
        <button type="submit" disabled={running || disabled} className={ghost ? "m-knapp-tyst" : "m-knapp"}>
          {running ? a.busy : a.label}
        </button>
      </form>
      {state.error || state.done ? (
        <p role="status" className={`max-w-[52ch] text-[12.5px] font-semibold ${state.error ? "text-[var(--m-danger)]" : "text-[var(--m-gron)]"}`}>
          {state.error ?? state.done}
        </p>
      ) : null}
    </div>
  );
}
