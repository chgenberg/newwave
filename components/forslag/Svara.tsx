"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { delatTexter } from "@/lib/delat/texter";
import type { Svar } from "@/lib/forslag/typer";
import type { Sprak } from "@/lib/sprak";

type Vara = { svar?: Svar; kommentar: string };
type Lage = { varor: Record<string, Vara>; satt: (id: string, v: Partial<Vara>) => void; sprak: Sprak; klart: boolean };
const Kundens = createContext<Lage | null>(null);

/** Kundens svar på förslaget: gillar eller vill ändra, per produkt och för hela förslaget. Ingen inloggning. */
export function Svarsram({ sprak, token, children }: { sprak: Sprak; token: string; children: React.ReactNode }) {
  const t = delatTexter(sprak).svar;
  const [varor, setVaror] = useState<Record<string, Vara>>({});
  const [kommentar, setKommentar] = useState("");
  const [klart, setKlart] = useState<Svar | null>(null);
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  const satt = (id: string, v: Partial<Vara>) => setVaror((l) => ({ ...l, [id]: { ...(l[id] ?? { kommentar: "" }), ...v } }));
  const skicka = (svar: Svar) =>
    start(async () => {
      setFel("");
      const r = await fetch(`/api/v1/forslag/${token}/svar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ svar, kommentar, varor: Object.entries(varor).map(([id, v]) => ({ id, ...v })) }),
      }).catch(() => null);
      if (r?.ok) return setKlart(svar);
      const j = (await r?.json().catch(() => null)) as { error?: string } | null;
      setFel(j?.error === "fler" ? t.fler : j?.error === "stund" ? t.stund : j?.error === "slut" ? delatTexter(sprak).lankSlut : t.fel);
    });
  // Den som vill ändra något på en produkt vill ändra förslaget.
  const andra = Object.values(varor).some((v) => v.svar === "andra");
  return (
    <Kundens.Provider value={{ varor, satt, sprak, klart: Boolean(klart) }}>
      {children}
      <section className="m-kort grid gap-4 p-6" aria-live="polite">
        {klart ? (
          <div className="flex flex-wrap items-center gap-4">
            <p className="mr-auto text-[17px] font-semibold">{klart === "gillar" ? t.tack : t.tackAndra}</p>
            <button
              type="button"
              className="m-knapp-tyst m-liten"
              onClick={() => {
                setKlart(null);
                setKommentar("");
                setVaror({});
              }}
            >
              {t.igen}
            </button>
          </div>
        ) : (
          <>
            <h2 className="m-rubrik2 text-[20px]">{t.rubrik}</h2>
            <div className="m-falt">
              <label htmlFor="ks-kommentar">{t.kommentar}</label>
              <textarea id="ks-kommentar" rows={4} maxLength={1500} value={kommentar} onChange={(e) => setKommentar(e.target.value)} />
            </div>
            {fel ? (
              <p role="alert" className="m-fel">
                {fel}
              </p>
            ) : null}
            <div className="grid gap-2 sm:flex">
              <button type="button" className={andra ? "m-knapp-tyst" : "m-knapp"} disabled={vantar} onClick={() => skicka("gillar")}>
                {t.gillar}
              </button>
              <button type="button" className={andra ? "m-knapp" : "m-knapp-tyst"} disabled={vantar} onClick={() => skicka("andra")}>
                {t.andra}
              </button>
            </div>
          </>
        )}
      </section>
    </Kundens.Provider>
  );
}

/** Valet på en produkt. Kommentaren visas när kunden vill ändra något. */
export function Varusvar({ id, titel }: { id: string; titel: string }) {
  const l = useContext(Kundens);
  if (!l) return null;
  const t = delatTexter(l.sprak).svar;
  const v = l.varor[id];
  return (
    <div className="grid gap-2">
      <div className="m-val" role="group" aria-label={titel}>
        {(["gillar", "andra"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={v?.svar === s} disabled={l.klart} onClick={() => l.satt(id, { svar: v?.svar === s ? undefined : s })}>
            {s === "gillar" ? t.gillar : t.andra}
          </button>
        ))}
      </div>
      {v?.svar === "andra" ? <textarea className="m-in" rows={2} maxLength={600} aria-label={t.perProdukt} placeholder={t.kommentar} value={v.kommentar} disabled={l.klart} onChange={(e) => l.satt(id, { kommentar: e.target.value })} /> : null}
    </div>
  );
}
