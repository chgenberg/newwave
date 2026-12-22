"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { importera, type Svar } from "./actions";

const MAX = 9_500_000;

export function Besked({ s }: { s: Svar }) {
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

/** En ny mall ur ett foto: verktyget öppnas med en yta mitt på. */
export function NyMall({ typer }: { typer: { id: string; namn: string }[] }) {
  const router = useRouter();
  const [s, setS] = useState<Svar>(null);
  const [pending, setPending] = useState(false);
  async function skicka(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const foto = form.get("foto");
    if (foto instanceof File && foto.size > MAX) return setS({ fel: "Fotot är för stort (högst 9 MB)." });
    setPending(true);
    setS(null);
    const r = await fetch("/api/v1/bildmallar", { method: "POST", body: form }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { id?: string; fel?: string } | null;
    if (j?.id) return router.push(`/newwave/craft/bildmallar/${j.id}`);
    setPending(false);
    setS({ fel: j?.fel ?? "Mallen gick inte att spara." });
  }
  return (
    <Ruta knapp={{ label: "Ny mall" }} titel="Ny mall" last={pending}>
      <form onSubmit={skicka} className="grid gap-4">
        <div className="m-falt">
          <label htmlFor="nm-foto">Foto</label>
          <input id="nm-foto" name="foto" type="file" accept="image/jpeg,image/png,image/webp" required className="text-[13.5px]" />
        </div>
        <div className="m-falt">
          <label htmlFor="nm-namn">Namn</label>
          <input id="nm-namn" name="namn" required maxLength={80} placeholder="Hoodie fram, svart" />
        </div>
        <div className="m-falt">
          <label htmlFor="nm-typ">Typ</label>
          <select id="nm-typ" name="typ" defaultValue="studio">
            {typer.map((t) => (
              <option key={t.id} value={t.id}>
                {t.namn}
              </option>
            ))}
          </select>
        </div>
        <label className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-snug">
          <input type="checkbox" name="ratt" value="1" required className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" />
          <span>Vi har rätt att använda fotot.</span>
        </label>
        <button type="submit" disabled={pending} className="m-knapp m-bred">
          {pending ? "Sparar…" : "Skapa"}
        </button>
        <Besked s={s} />
      </form>
    </Ruta>
  );
}

/** Mallar ur New Waves egna produktfoton, med deras inritade ytor. `egna`: bolaget har egna produkter, vars foton också blir mallar. */
export function ImporteraNwg({ egna = false }: { egna?: boolean }) {
  const [s, action, pending] = useActionState<Svar>(importera, null);
  const [stangd, setStangd] = useState<Svar>(null);
  return (
    <form action={action} className="contents">
      <button type="submit" disabled={pending} className="m-knapp-tyst">
        {pending ? "Importerar…" : egna ? "Importera produktfoton" : "Importera New Waves foton"}
      </button>
      {s && s !== stangd && !pending ? (
        <div role={"fel" in s ? "alert" : "status"} className="m-besked">
          {"fel" in s ? s.fel : s.ok}
          <button type="button" onClick={() => setStangd(s)}>
            OK
          </button>
        </div>
      ) : null}
    </form>
  );
}
