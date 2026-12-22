"use client";

import { useActionState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { AnmalanSvar } from "@/lib/ai/anmalan";
import type { AnmalanSida } from "@/lib/ai/bolag";
import { delatTexter, pa } from "@/lib/delat/texter";
import type { Sprak } from "@/lib/sprak";
import { anmal } from "./anmal";

function Formular({ sida, nyckel, epost, sprak = "sv" }: { sida: AnmalanSida; nyckel?: string; epost?: string; sprak?: Sprak }) {
  const t = delatTexter(sprak);
  const [s, action, pending] = useActionState<AnmalanSvar | null, FormData>(anmal, null);
  if (s && "ok" in s)
    return (
      <p role="status" className="font-semibold">
        {pa(t, s.ok)}
      </p>
    );
  return (
    <form action={action} className="grid gap-5">
      <input type="hidden" name="sida" value={sida} />
      <input type="hidden" name="nyckel" value={nyckel ?? ""} />
      <div className="m-falt">
        <label htmlFor="anmalan-text">{t.anmalVad}</label>
        <textarea id="anmalan-text" name="meddelande" required minLength={3} maxLength={2000} rows={5} />
      </div>
      <div className="m-falt">
        <label htmlFor="anmalan-epost">{t.anmalEpost}</label>
        <input id="anmalan-epost" name="epost" type="email" defaultValue={epost} maxLength={200} autoComplete="email" />
      </div>
      <input name="webbplats" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      <button type="submit" disabled={pending} className="m-knapp m-bred">
        {pending ? t.skickar : t.skicka}
      </button>
      {s ? (
        <p role="alert" className="m-fel">
          {pa(t, s.fel)}
        </p>
      ) : null}
    </form>
  );
}

/** Anmäl ett fel eller en saknad AI-märkning: en ruta från höger. */
export function Anmalan(p: { sida: AnmalanSida; nyckel?: string; epost?: string; sprak?: Sprak }) {
  const t = delatTexter(p.sprak);
  return (
    <Ruta knapp={{ label: t.anmalKnapp, className: "m-lank underline" }} titel={t.anmalKnapp} stang={t.stang}>
      <Formular {...p} />
    </Ruta>
  );
}
