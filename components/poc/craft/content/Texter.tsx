"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import type { ContentTexts } from "@/lib/poc/content";

type Falt = { id: string; namn: string; varde: string; rader: number; max: number };

/** Ändrar texterna eller mejlet för hand (lib/poc/texter.ts), och tar tillbaka plattformens egna. */
function Formular({ id, vad, falt, andrat, ai }: { id: string; vad: "texter" | "mejl"; falt: Falt[]; andrat: boolean; ai: boolean }) {
  const router = useRouter();
  const stang = useStangRuta();
  const [v, setV] = useState(() => Object.fromEntries(falt.map((f) => [f.id, f.varde])));
  const [vantar, setVantar] = useState(false);
  const [fel, setFel] = useState("");
  const skicka = async (kropp: unknown) => {
    setVantar(true);
    setFel("");
    try {
      const res = await fetch(`/api/v1/craft/innehall/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(kropp) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Det gick inte att spara.");
      router.refresh();
      stang();
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Det gick inte att spara.");
      setVantar(false);
    }
  };
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void skicka(vad === "mejl" ? { mail: { subject: v.amne, body: v.mejl } } : { texts: { instagram: v.instagram, facebook: v.facebook, newsletter: { subject: v.brevamne, body: v.brev } } satisfies ContentTexts });
      }}
    >
      {falt.map((f) => (
        <div key={f.id} className="m-falt">
          <label htmlFor={`text-${f.id}`}>{f.namn}</label>
          {f.rader === 1 ? (
            <input id={`text-${f.id}`} value={v[f.id]} required maxLength={f.max} onChange={(e) => setV({ ...v, [f.id]: e.target.value })} />
          ) : (
            <textarea id={`text-${f.id}`} value={v[f.id]} required rows={f.rader} maxLength={f.max} onChange={(e) => setV({ ...v, [f.id]: e.target.value })} />
          )}
        </div>
      ))}
      <button type="submit" disabled={vantar} className="m-knapp m-bred">
        {vantar ? "Sparar…" : "Spara"}
      </button>
      {andrat || ai ? (
        <button
          type="button"
          disabled={vantar}
          className="m-knapp-tyst m-bred"
          onClick={() => {
            if (confirm("Ta tillbaka de första texterna? Det som är skrivet försvinner.")) void skicka({ aterstall: vad });
          }}
        >
          Ta tillbaka de första
        </button>
      ) : null}
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
    </form>
  );
}

export function AndraTexter({ id, texts, andrat, ai }: { id: string; texts: ContentTexts; andrat: boolean; ai: boolean }) {
  return (
    <Ruta knapp={{ label: "Ändra", className: "m-knapp-tyst m-liten", aria: "Ändra texterna" }} titel="Texterna" bred>
      <Formular
        id={id}
        vad="texter"
        andrat={andrat}
        ai={ai}
        falt={[
          { id: "instagram", namn: "Instagram", varde: texts.instagram, rader: 7, max: 2200 },
          { id: "facebook", namn: "Facebook", varde: texts.facebook, rader: 6, max: 5000 },
          { id: "brevamne", namn: "Nyhetsbrevets ämne", varde: texts.newsletter.subject, rader: 1, max: 200 },
          { id: "brev", namn: "Nyhetsbrevet", varde: texts.newsletter.body, rader: 9, max: 10000 },
        ]}
      />
    </Ruta>
  );
}

export function AndraMejl({ id, amne, text, andrat }: { id: string; amne: string; text: string; andrat: boolean }) {
  return (
    <Ruta knapp={{ label: "Ändra", className: "m-knapp-tyst m-liten", aria: "Ändra mejlet" }} titel="Mejlet" bred>
      <Formular
        id={id}
        vad="mejl"
        andrat={andrat}
        ai={false}
        falt={[
          { id: "amne", namn: "Ämne", varde: amne, rader: 1, max: 200 },
          { id: "mejl", namn: "Text", varde: text, rader: 14, max: 10000 },
        ]}
      />
    </Ruta>
  );
}
