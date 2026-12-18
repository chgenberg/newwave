"use client";

import { useActionState } from "react";
import { knapp } from "@/components/konto/KontoKort";
import { begarLank, type LankSvar } from "../actions";

/** E-postadressen och knappen. Efter utskicket står bara beskedet kvar. */
export function LankForm({ till }: { till: string }) {
  const [state, action, pending] = useActionState<LankSvar, FormData>(begarLank, null);
  if (state && "skickad" in state)
    return (
      <div role="status" className="m-upp mt-1.5 grid gap-1 rounded-[var(--m-r-sm)] bg-[var(--m-hov)] px-4 py-3.5">
        <p className="m-0 text-[15px] font-bold">Kolla din e-post</p>
        <p className="m-dam m-0">Länken gäller i 20 minuter.</p>
        {state.utveckling ? (
          <p className="m-dam m-0 mt-1.5 break-all">
            Utvecklingsläge:{" "}
            <a href={state.utveckling} className="m-lank underline">
              öppna länken
            </a>
          </p>
        ) : null}
      </div>
    );
  const fel = state && "fel" in state ? state.fel : null;
  return (
    <form action={action} className="mt-1.5 grid gap-3.5">
      <input type="hidden" name="till" value={till} />
      <div className="m-falt">
        <label htmlFor="konto-epost">E-post</label>
        <input
          id="konto-epost"
          name="epost"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          aria-invalid={Boolean(fel)}
          aria-describedby={fel ? "konto-epost-fel" : undefined}
          className={fel ? "shadow-[inset_0_0_0_2px_var(--m-danger)]!" : undefined}
        />
      </div>
      {fel ? (
        <p id="konto-epost-fel" role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={knapp}>
        {pending ? "Skickar…" : "Skicka inloggningslänk"}
      </button>
    </form>
  );
}
