"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { Tre } from "@/lib/nwg/tre";

// 3D-vyn laddas först när någon ber om den: modellen och three.js är tunga.
const Plagg3D = dynamic(() => import("./Plagg3D").then((m) => m.Plagg3D), { ssr: false, loading: () => <div className="absolute inset-0 animate-pulse rounded-[24px] bg-[#ECEAE5]" /> });

/**
 * Produktbilden med en knapp som byter till 3D: plagget i klubbens färg med trycket på plats, att vrida på.
 * Bilden är New Waves foto med trycket; 3D-vyn visar samma tryck i samma yta.
 */
export function Produkt3D({ tre, bild, alt, className = "" }: { tre: Tre; bild: string; alt: string; className?: string }) {
  const [visa, setVisa] = useState(false);
  return (
    <div className={`relative aspect-square w-full overflow-hidden rounded-[24px] bg-[#F3F2EF] ${className}`}>
      {visa ? (
        <Plagg3D modell={tre.modell} farg={tre.farg} tryck={tre.tryck} vy={tre.vy} className="absolute inset-0" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- mockupen ritas per klubb
        <img src={bild} alt={alt} className="absolute inset-0 h-full w-full object-contain p-4" />
      )}
      <button
        type="button"
        onClick={() => setVisa((v) => !v)}
        aria-pressed={visa}
        className="absolute bottom-3 right-3 inline-flex h-10 items-center gap-2 rounded-full bg-white/95 px-4 text-[13.5px] font-semibold text-[#111] shadow-[0_1px_2px_rgba(17,17,17,0.12),0_8px_24px_-12px_rgba(17,17,17,0.35)] transition hover:bg-white"
      >
        <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 fill-none stroke-current" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {visa ? <path d="M4 5h16v14H4zM4 15l4.5-4.5 3.5 3.5 3-3 5 5" /> : <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9" />}
        </svg>
        {visa ? "Foto" : "Vrid i 3D"}
      </button>
    </div>
  );
}
