"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { AiMarke } from "@/components/newwave/AiMarke";
import { AI_ETIKETT_3D } from "@/lib/ai/etikett";
import type { Markning } from "@/lib/ai/lage";
import { aiXmp, pngMedXmp } from "@/lib/ai/xmp";
import type { Tre } from "@/lib/nwg/tre";
import { ritaMarkning } from "./aiPaDuk";

// 3D-vyn laddas först när någon ber om den: modellen och three.js är tunga.
const Plagg3D = dynamic(() => import("./Plagg3D").then((m) => m.Plagg3D), { ssr: false, loading: () => <div className="m-vanta absolute inset-0 rounded-[var(--m-r-sm)] bg-[var(--m-tint)]" /> });

/** Bakgrunden bakom plagget, i vyn och i den sparade bilden. */
const BOTTEN = "#F3F2EF";

const knapp = "m-knapp-tyst m-liten bg-[var(--m-surface)] shadow-[inset_0_0_0_1px_var(--m-line),0_8px_24px_-12px_var(--m-djup)] hover:bg-[var(--m-surface)]";

/**
 * Produktbilden med en knapp som byter till 3D: plagget i klubbens färg med trycket på plats, att vrida på.
 * Bilden är New Waves foto med trycket; 3D-vyn visar samma tryck i samma yta.
 *
 * `start3d` öppnar 3D-vyn direkt. Med `sparaSom` (ett filnamn utan ändelse) får 3D-läget knappen "Spara bilden", som
 * laddar ner vyn som den står just nu – till exempel till ett inlägg i sociala medier. Plagget är en modell gjord med
 * AI: det står i vyn och i den sparade bilden, efter bolagets inställning (`markning`).
 */
export function Produkt3D({ tre, bild, alt, className = "", start3d = false, sparaSom, markning = { text: AI_ETIKETT_3D, ikon: true, placering: "i" } }: { tre: Tre; bild: string; alt: string; className?: string; start3d?: boolean; sparaSom?: string; markning?: Markning }) {
  const [visa, setVisa] = useState(start3d);
  const ruta = useRef<HTMLDivElement>(null);

  /** Vyn som PNG på samma ljusa botten som på sidan (duken själv är genomskinlig). */
  const spara = async () => {
    const duk = ruta.current?.querySelector<HTMLCanvasElement>('[data-klar="1"] canvas');
    if (!duk?.width || !duk.height) return;
    const ut = document.createElement("canvas");
    ut.width = duk.width;
    ut.height = duk.height;
    const ctx = ut.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = BOTTEN;
    ctx.fillRect(0, 0, ut.width, ut.height);
    ctx.drawImage(duk, 0, 0);
    await ritaMarkning(ctx, { ...markning, text: AI_ETIKETT_3D });
    ut.toBlob(async (blob) => {
      if (!blob) return;
      // Uppgiften om AI följer också med i filen (lib/ai/markning.ts).
      const png = pngMedXmp(new Uint8Array(await blob.arrayBuffer()), aiXmp("komposit", `${AI_ETIKETT_3D}. Trycket är klubbens eget.`));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([png as BlobPart], { type: "image/png" }));
      a.download = `${sparaSom || "plagget-i-3d"}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    }, "image/png");
  };

  return (
    <div ref={ruta} className={`relative aspect-square w-full overflow-hidden rounded-[var(--m-r-sm)] bg-[#F3F2EF] ${className}`}>
      {visa ? (
        <Plagg3D modell={tre.modell} farg={tre.farg} tryck={tre.tryck} vy={tre.vy} className="absolute inset-0" fangbar={Boolean(sparaSom)} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- mockupen ritas per klubb
        <img src={bild} alt={alt} className="absolute inset-0 h-full w-full object-contain p-4" />
      )}
      {visa ? (
        // Uppe till vänster: knapparna står nere.
        <div className="pointer-events-none absolute inset-x-1 top-1 h-10">
          <AiMarke m={markning} text={AI_ETIKETT_3D} alltid />
        </div>
      ) : null}
      <div className="absolute bottom-3 right-3 flex flex-wrap justify-end gap-2">
        {visa && sparaSom ? (
          <button type="button" onClick={spara} className={knapp}>
            <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 fill-none stroke-current" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" />
            </svg>
            Spara bilden
          </button>
        ) : null}
        <button type="button" onClick={() => setVisa((v) => !v)} aria-pressed={visa} className={knapp}>
          <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 fill-none stroke-current" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            {visa ? <path d="M4 5h16v14H4zM4 15l4.5-4.5 3.5 3.5 3-3 5 5" /> : <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9" />}
          </svg>
          {visa ? "Bild" : "Vrid i 3D"}
        </button>
      </div>
    </div>
  );
}
