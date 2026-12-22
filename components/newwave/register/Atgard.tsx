"use client";

import { useState } from "react";
import { fyllI, type Svar } from "@/app/newwave/craft/register/actions";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { MAX_TEXT } from "@/components/poc/craft/variants";
import { Ratt, skicka } from "./KlubbMarke";
import { Fargfalt } from "./Uppgifter";

/** Åtgärderna direkt på raden i listorna över undantag: smeknamnet, färgerna och typsnittsfilen. */

export function SmeknamnFalt({ id, namn, onKlar }: { id: string; namn: string; onKlar?: () => void }) {
  const [v, setV] = useState("");
  const [s, setS] = useState<Svar>(null);
  const [busy, setBusy] = useState(false);
  if (s && "ok" in s) return <span className={`m-marke ${s.ok === "Klart" ? "m-gron" : "m-gul"}`}>{s.ok}</span>;
  return (
    <form
      className="flex min-w-0 items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const svar = await fyllI(id, { smeknamn: v }).catch((): Svar => ({ fel: "Det gick inte att spara." }));
        setBusy(false);
        setS(svar);
        if (svar && "ok" in svar) onKlar?.();
      }}
    >
      <input value={v} onChange={(e) => setV(e.target.value)} maxLength={MAX_TEXT} placeholder="Smeknamn" aria-label={`Smeknamn för ${namn}`} className="m-in h-9 min-h-9 w-[150px] min-w-0 text-[13.5px]" />
      <button type="submit" disabled={busy || !v.trim()} className="m-knapp-tyst m-liten">
        {busy ? "Sparar…" : "Spara"}
      </button>
      {s && "fel" in s ? <span className="m-fel">{s.fel}</span> : null}
    </form>
  );
}

export function FargRuta({ id, namn, onKlar }: { id: string; namn: string; onKlar?: () => void }) {
  const [s, setS] = useState<Svar>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Ruta knapp={{ label: "Välj färger", className: "m-knapp-tyst m-liten" }} titel={namn}>
      <form
        className="grid gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const farger = String(new FormData(e.currentTarget).get("farger") ?? "").split(" ").filter(Boolean);
          setBusy(true);
          const svar = await fyllI(id, { farger }).catch((): Svar => ({ fel: "Det gick inte att spara." }));
          setBusy(false);
          setS(svar);
          if (svar && "ok" in svar) onKlar?.();
        }}
      >
        <Fargfalt varde={["#111111"]} />
        <button type="submit" disabled={busy} className="m-knapp m-bred">
          {busy ? "Sparar…" : "Spara"}
        </button>
        {s ? <p className={"fel" in s ? "m-fel" : "m-dam"}>{"fel" in s ? s.fel : s.ok}</p> : null}
      </form>
    </Ruta>
  );
}

export function TypsnittRuta({ typsnitt, onKlar }: { typsnitt: string; onKlar?: () => void }) {
  const [fil, setFil] = useState<File | null>(null);
  const [ratt, setRatt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fel, setFel] = useState("");
  const laddaUpp = async () => {
    if (!fil) return;
    const form = new FormData();
    form.set("namn", typsnitt);
    form.set("fil", fil);
    form.set("ratt", ratt ? "1" : "");
    setBusy(true);
    setFel("");
    try {
      await skicka("/api/v1/register/typsnitt", form);
      onKlar?.();
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Typsnittet gick inte att spara.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Ruta knapp={{ label: "Lägg till", className: "m-knapp-tyst m-liten" }} titel={typsnitt}>
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="m-knapp-tyst cursor-pointer">
            {fil ? "Annan fil" : "Välj typsnitt"}
            <input type="file" accept=".ttf,.otf,font/ttf,font/otf" className="sr-only" onChange={(e) => (setFil(e.target.files?.[0] ?? null), setFel(""))} data-typsnitt-fil />
          </label>
          <span className="m-dam min-w-0 flex-1 truncate">{fil ? fil.name : "TTF eller OTF"}</span>
        </div>
        <Ratt ja={ratt} onJa={setRatt}>
          Licensen låter oss använda typsnittet för klubbens tryck.
        </Ratt>
        {fel ? (
          <p className="m-fel" role="alert">
            {fel}
          </p>
        ) : null}
        <button type="button" disabled={!fil || !ratt || busy} onClick={laddaUpp} className="m-knapp m-bred">
          {busy ? "Laddar upp…" : "Ladda upp"}
        </button>
      </div>
    </Ruta>
  );
}
