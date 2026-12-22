"use client";

import { useActionState, useState, useTransition } from "react";
import { AiMarke } from "@/components/newwave/AiMarke";
import { Punkter, Ruta } from "@/components/newwave/mall/Ruta";
import { AI_ETIKETT } from "@/lib/ai/etikett";
import { AI_RISK } from "@/lib/ai/funktioner";
import { type AiSvar, sattAi, sattAiFunk, sattAnmalanKlar, sparaGodkand, sparaMarkning } from "./actions";

function Besked({ s }: { s: AiSvar }) {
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

/** Funktionens uppgifter i registret (AI-riktlinjerna §3, §7 och §12): vad den gör, vad modellen får, och vem hos New Wave som godkänt den. */
export function AiUppgifter({ funktion, namn, rader, godkand, andra }: { funktion: string; namn: string; rader: { namn: string; varde: string }[]; godkand: { av: string; risk?: string; villkor?: string } | null; /** Får skriva in godkännandet. */ andra: boolean }) {
  const [s, action, pending] = useActionState<AiSvar, FormData>(sparaGodkand.bind(null, funktion), null);
  return (
    <Ruta knapp={{ label: <Punkter />, className: "m-rund", aria: `Om ${namn}` }} titel={namn}>
      <div className="grid gap-6">
        <dl className="m-uppgifter">
          {rader.map((r) => (
            <div key={r.namn}>
              <dt>{r.namn}</dt>
              <dd>{r.varde}</dd>
            </div>
          ))}
        </dl>
        {andra ? (
          <form action={action} className="grid gap-4">
            <div className="m-falt">
              <label htmlFor={`godkand-${funktion}`}>Godkänd av</label>
              <input id={`godkand-${funktion}`} name="av" defaultValue={godkand?.av ?? ""} maxLength={120} autoComplete="off" />
            </div>
            <div className="m-falt">
              <label htmlFor={`risk-${funktion}`}>Riskklass</label>
              <select key={godkand?.risk ?? ""} id={`risk-${funktion}`} name="risk" defaultValue={godkand?.risk ?? ""}>
                <option value="">Inte satt</option>
                {Object.entries(AI_RISK).map(([id, n]) => (
                  <option key={id} value={id}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="m-falt">
              <label htmlFor={`villkor-${funktion}`}>Villkor</label>
              <textarea id={`villkor-${funktion}`} name="villkor" defaultValue={godkand?.villkor ?? ""} maxLength={500} rows={3} />
            </div>
            <button type="submit" className="m-knapp m-bred" disabled={pending}>
              {pending ? "Sparar…" : "Spara"}
            </button>
            <Besked s={s} />
          </form>
        ) : null}
      </div>
    </Ruta>
  );
}

/** Funktionerna som sällan behövs (demon och koncepten), bakom ett klick. */
export function FlerFunktioner({ antal, children }: { antal: number; children: React.ReactNode }) {
  const [oppen, setOppen] = useState(false);
  return oppen ? (
    children
  ) : (
    <div className="border-t border-[var(--m-line)] px-6 py-4">
      <button type="button" className="m-knapp-tyst m-liten" onClick={() => setOppen(true)}>
        Visa {antal} till
      </button>
    </div>
  );
}

/** AI-omkopplaren: för en funktion, eller för all AI i bolaget. */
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
  const [s, action, pending] = useActionState<AiSvar, FormData>(sparaMarkning, null);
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
            <AiMarke m={{ text: t || AI_ETIKETT, ikon: i, placering: p }} ikon="genererad" />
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
