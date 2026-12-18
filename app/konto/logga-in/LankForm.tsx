"use client";

import { useActionState } from "react";
import { etikett, falt, knapp } from "@/components/konto/KontoKort";
import { begarLank, type LankSvar } from "../actions";

/** E-postadressen och knappen. Efter utskicket står bara beskedet kvar. */
export function LankForm({ till }: { till: string }) {
  const [state, action, pending] = useActionState<LankSvar, FormData>(begarLank, null);
  if (state && "skickad" in state)
    return (
      <div role="status" className="rounded-2xl bg-[#F4F4F2] px-5 py-4">
        <p className="text-[15px] font-semibold">Kolla din e-post</p>
        <p className="mt-1 text-[14px] leading-[1.5] text-[#6F6B63]">Har adressen ett konto får du en länk inom en minut. Den gäller i 20 minuter.</p>
        {state.utveckling ? (
          <p className="mt-3 break-all text-[12.5px] text-[#6F6B63]">
            Utvecklingsläge, inget mejl skickas:{" "}
            <a href={state.utveckling} className="font-medium text-[#111] underline">
              öppna länken
            </a>
          </p>
        ) : null}
      </div>
    );
  const fel = state && "fel" in state ? state.fel : null;
  return (
    <form action={action}>
      <input type="hidden" name="till" value={till} />
      <label htmlFor="konto-epost" className={etikett}>
        E-post
      </label>
      <input
        id="konto-epost"
        name="epost"
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        aria-invalid={Boolean(fel)}
        aria-describedby={fel ? "konto-epost-fel" : undefined}
        className={`${falt} ${fel ? "shadow-[inset_0_0_0_2px_#B42318]" : ""}`}
      />
      {fel ? (
        <p id="konto-epost-fel" role="alert" className="mt-2 text-[13.5px] text-[#B42318]">
          {fel}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={`mt-5 ${knapp}`}>
        {pending ? "Skickar…" : "Skicka inloggningslänk"}
      </button>
    </form>
  );
}
