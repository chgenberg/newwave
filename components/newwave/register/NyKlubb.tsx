"use client";

import { useActionState, useState } from "react";
import { laggTill, type Svar } from "@/app/newwave/craft/register/actions";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { KlubbMarke } from "./KlubbMarke";
import { Besked, Uppgifter } from "./Uppgifter";

/** Lägg till en klubb, ett lag, ett förbund eller ett event: uppgifterna först, sedan märket och granskningen i samma ruta. */
export function NyKlubb({ knapp = "m-knapp", etikett = "Lägg till", onAndrad, onGodkand }: { knapp?: string; etikett?: string; onAndrad?: () => void; onGodkand?: (id: string, valbar: boolean) => void }) {
  const [omgang, setOmgang] = useState(0);
  const [oppen, setOppen] = useState(false);
  return (
    <>
      <button type="button" className={knapp} aria-haspopup="dialog" onClick={() => (setOmgang((n) => n + 1), setOppen(true))}>
        {etikett}
      </button>
      <Ruta titel="Lägg till" bred oppen={oppen} onStang={() => setOppen(false)}>
        <Formular key={omgang} onAndrad={onAndrad} onGodkand={(id, valbar) => (setOppen(false), onGodkand?.(id, valbar))} />
      </Ruta>
    </>
  );
}

function Formular({ onAndrad, onGodkand }: { onAndrad?: () => void; onGodkand?: (id: string, valbar: boolean) => void }) {
  const [s, action, pending] = useActionState<Svar, FormData>(async (forra, form) => {
    const svar = await laggTill(forra, form);
    if (svar && "ok" in svar) onAndrad?.();
    return svar;
  }, null);
  const id = s && "ok" in s ? s.id : undefined;
  if (id)
    return (
      <div className="grid gap-5">
        <Besked s={s} />
        <KlubbMarke id={id} onAndrad={onAndrad} onGodkand={(valbar) => onGodkand?.(id, valbar)} />
      </div>
    );
  return (
    <form action={action} className="grid gap-4">
      <Uppgifter />
      <button type="submit" disabled={pending} className="m-knapp m-bred">
        {pending ? "Lägger till…" : "Lägg till"}
      </button>
      <Besked s={s} />
    </form>
  );
}
