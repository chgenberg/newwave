"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Material som blivit gammalt (lib/poc/gammalt.ts): varför, och knappen som gör om det. Är texterna ändrade för hand
 * eller med AI väljer man om de ska stå kvar. `ids` tomt = alla gamla i designen.
 */
export function Gammalt({ designId, ids, skal, antal, texter, aiBilder }: { designId: string; ids?: string[]; skal?: string[]; antal?: number; texter: boolean; aiBilder: number }) {
  const router = useRouter();
  const [gor, setGor] = useState(false);
  const [svar, setSvar] = useState<{ text: string; fel?: boolean } | null>(null);
  const kor = async (nyaTexter: boolean) => {
    if (aiBilder && !confirm(`${aiBilder} ${aiBilder === 1 ? "AI-bild visar" : "AI-bilder visar"} den gamla produkten och tas bort. Gör om?`)) return;
    setGor(true);
    setSvar(null);
    try {
      const res = await fetch("/api/v1/craft/innehall/gor-om", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId, ...(ids ? { ids } : {}), nyaTexter }) });
      const j = (await res.json().catch(() => ({}))) as { gjorda?: number; error?: string };
      if (!res.ok) throw new Error(j.error ?? "Materialet gick inte att göra om.");
      setSvar({ text: `${j.gjorda ?? 0} ${j.gjorda === 1 ? "klubbs" : "klubbars"} material är omgjort.` });
      router.refresh();
    } catch (e) {
      setSvar({ text: e instanceof Error ? e.message : "Materialet gick inte att göra om.", fel: true });
    } finally {
      setGor(false);
    }
  };
  return (
    <div className={antal ? "m-kort grid gap-3 px-6 py-5" : "grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]"} data-gammalt>
      <p className="flex flex-wrap items-center gap-2 text-[14px]">
        <span className="m-marke m-orange">{antal ? `${antal} gamla` : "Gammalt"}</span>
        {skal?.join(" · ")}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="m-knapp m-liten" disabled={gor} onClick={() => kor(false)}>
          {gor ? "Gör om…" : texter ? "Gör om, behåll texterna" : antal ? "Gör om alla" : "Gör om"}
        </button>
        {texter ? (
          <button type="button" className="m-knapp-tyst m-liten" disabled={gor} onClick={() => kor(true)}>
            Gör om med nya texter
          </button>
        ) : null}
      </div>
      {svar ? (
        <p role="status" className={svar.fel ? "m-fel" : "m-dam"}>
          {svar.text}
        </p>
      ) : null}
    </div>
  );
}
