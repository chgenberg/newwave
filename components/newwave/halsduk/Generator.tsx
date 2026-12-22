"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ScarfStudio, type StudioSpara } from "@/components/ScarfStudio";
import type { Club } from "@/lib/types";

/** Halsduksgeneratorn i dashboarden: samma generator, för en klubb ur registret, med halsduken sparad under bolaget. */
export function Generator({ fonts, klubb, club, crestUrl, sparad }: { fonts: { block: string; tall: string; script: string }; klubb: string; club: Club; crestUrl: string; sparad?: { id: string; namn: string; version: number; start: NonNullable<StudioSpara["start"]> } }) {
  const router = useRouter();
  const [namn, setNamn] = useState(sparad?.namn ?? "");
  const spara: StudioSpara = {
    club,
    crestUrl,
    start: sparad?.start,
    knapp: "Spara halsduken",
    onSpara: async (h) => {
      const halsduk = { sort: "studio", klubb, palette: h.palette, rutor: h.cells, framsida: h.front, baksida: h.back, minTextMm: h.minTextMm, utkast: h.utkast };
      const res = await fetch(sparad ? `/api/v1/craft/halsdukar/${sparad.id}` : "/api/v1/craft/halsdukar", {
        method: sparad ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ namn: namn.trim() || club.name.slice(0, 60), halsduk, ...(sparad ? { version: sparad.version } : {}) }),
      }).catch(() => null);
      const json = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
      if (!res?.ok) throw new Error(json?.error ?? "Kunde inte spara halsduken.");
      router.push("/newwave/craft/halsdukar");
      router.refresh();
    },
  };
  return (
    <>
      <div className="m-falt max-w-[420px]">
        <label htmlFor="halsduk-namn">Namn</label>
        <input id="halsduk-namn" value={namn} maxLength={60} onChange={(e) => setNamn(e.target.value)} placeholder={club.name} />
      </div>
      <div className="[&_section]:bg-[var(--m-surface)]">
        <ScarfStudio fonts={fonts} spara={spara} />
      </div>
    </>
  );
}
