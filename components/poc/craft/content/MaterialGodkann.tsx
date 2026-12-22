"use client";

/* eslint-disable @next/next/no-img-element -- bildformaten ritas per klubb av sajten själv */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AiMarke } from "@/components/newwave/AiMarke";
import { useFar } from "@/components/newwave/Behorighet";
import { AI_ETIKETT, AI_ETIKETT_KOMPOSIT, AI_ETIKETT_TEXT } from "@/lib/ai/etikett";
import type { Markning } from "@/lib/ai/lage";
import type { MaterialRuta } from "@/lib/poc/materialVy";

/** AI-märkningen i ord, för den som får bilden uppläst. */
export const aiOrd = (r: Pick<MaterialRuta, "ai" | "bild" | "aiText">) => (r.aiText ? r.aiText : r.ai === "ai" ? AI_ETIKETT : r.ai ? (r.bild ? AI_ETIKETT_KOMPOSIT : AI_ETIKETT_TEXT) : null);

/** En ruta med materialet: bilden, produkternas bilder eller formatets namn. Märkningen står alltid under, eftersom den i bilden är för liten att läsa här. */
export function MaterialBild({ r, klubb, markning }: { r: MaterialRuta; klubb: string; markning: Markning }) {
  const ai = aiOrd(r);
  return (
    <>
      <a href={r.url} target={r.url.startsWith("#") ? undefined : "_blank"} rel="noreferrer" className={`m-bild ${r.kvot} bg-[var(--m-tint)] shadow-[inset_0_0_0_1px_var(--m-line)] ${!r.bilder || r.bilder.length < 2 ? "" : r.bilder.length > 9 ? "grid-cols-4" : r.bilder.length > 4 ? "grid-cols-3" : "grid-cols-2"}`}>
        {r.bilder ? r.bilder.map((b) => <img key={b} src={b} alt={r.namn} loading="lazy" />) : r.bild ? <img src={r.bild} alt={[r.namn, r.matt, klubb, ai].filter(Boolean).join(". ")} loading="lazy" className="absolute inset-0" /> : <span className="m-oga-utan">{r.namn}</span>}
      </a>
      {r.ai ? <AiMarke m={markning} plats="under" text={r.ai === "ai" ? undefined : (ai ?? undefined)} alltid /> : null}
    </>
  );
}

/**
 * Klubbens material, format för format (krav 8.4): förhandsbilden, brytaren som godkänner det och hela klubbens
 * material på en gång. AI-bilderna godkänns av en person innan mejlet kan skickas. Dela ger en länk som gäller i 30
 * dagar och bara visar det godkända. Har något ändrats efter godkännandet står det "Ändrat".
 */
export function MaterialGodkann({ id, designId, klubb, rutor, godkanda, andrat, markning }: { id: string; designId: string; klubb: string; rutor: MaterialRuta[]; godkanda: string[]; andrat: string[]; markning: Markning }) {
  const router = useRouter();
  const far = useFar();
  const [fel, setFel] = useState<string | null>(null);
  const [lank, setLank] = useState<string | null>(null);
  const [kopierad, setKopierad] = useState(false);
  const [vantar, startar] = useTransition();
  const inne = new Set(godkanda);
  const kvar = rutor.filter((r) => !inne.has(r.format));

  const skicka = (url: string, kropp: unknown) =>
    startar(async () => {
      setFel(null);
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(kropp) });
      const svar = (await res.json().catch(() => null)) as { hoppade?: number; error?: string } | null;
      if (!res.ok) setFel(svar?.error ?? "Det gick inte att spara.");
      else if (svar?.hoppade) setFel("Något har ändrats sedan sidan öppnades. Titta igen.");
      setLank(null);
      router.refresh();
    });
  const vaxla = (r: MaterialRuta) => skicka(`/api/v1/craft/innehall/${id}/godkann`, { format: r.format, godkand: !inne.has(r.format), sett: r.stampel });
  const allt = () => skicka("/api/v1/craft/innehall/godkann", { designId, val: kvar.map((r) => ({ id, format: r.format, sett: r.stampel })) });

  const dela = () =>
    startar(async () => {
      setFel(null);
      const res = await fetch(`/api/v1/craft/innehall/${id}/dela`, { method: "POST" });
      const svar = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !svar?.url) return setFel(svar?.error ?? "Det gick inte att skapa länken.");
      setLank(svar.url);
    });

  return (
    <div id="material" className="grid scroll-mt-6 grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-oga-utan">
          Material · {rutor.length - kvar.length} av {rutor.length} godkända
        </h3>
        <div className="flex flex-wrap gap-2">
          {far.godkanna && kvar.length ? (
            <button type="button" className="m-knapp-tyst m-liten" disabled={vantar} onClick={allt}>
              {vantar ? "Sparar…" : "Godkänn alla"}
            </button>
          ) : null}
          {far.publicera ? (
            <button type="button" className="m-knapp m-liten" disabled={vantar || !inne.size} onClick={dela}>
              Dela med klubben
            </button>
          ) : null}
        </div>
      </div>
      {lank ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] px-4 py-3">
          <span className="min-w-0 flex-1 truncate text-[13.5px]">{lank}</span>
          <button type="button" className="m-knapp-tyst m-liten" onClick={() => void navigator.clipboard.writeText(lank).then(() => setKopierad(true))}>
            {kopierad ? "Kopierad" : "Kopiera"}
          </button>
          <a href={lank} target="_blank" rel="noopener" className="m-knapp-tyst m-liten">
            Öppna
          </a>
        </div>
      ) : null}
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {rutor.map((r) => {
          const pa = inne.has(r.format);
          return (
            <li key={r.format} className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2">
              <MaterialBild r={r} klubb={klubb} markning={markning} />
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-semibold">{r.namn}</span>
                  {r.matt ? <span className="m-dam block truncate text-[12px]">{r.matt}</span> : null}
                  {andrat.includes(r.format) ? <span className="m-marke m-orange mt-1">Ändrat</span> : null}
                </span>
                {far.godkanna ? <button type="button" role="switch" aria-checked={pa} aria-label={`Godkänn ${r.namn}${r.matt && r.ai === "ai" ? `, ${r.matt}` : ""}`} className="m-brytare" disabled={vantar} onClick={() => vaxla(r)} /> : pa ? <span className="m-marke m-gron">Godkänt</span> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
