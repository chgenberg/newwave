"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLoader } from "@/components/IFKLoader";
import { ClubLoader } from "@/components/newwave/ClubLoader";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import type { BrandState } from "@/lib/newwave/store";

export function BrandScan({
  clubId,
  site,
  defaultTone,
  initial,
  loaderLines,
  loaderDone,
}: {
  clubId: string;
  site: string;
  defaultTone: string;
  initial: BrandState;
  loaderLines?: string[];
  loaderDone?: string;
}) {
  const router = useRouter();
  const loader = useLoader();
  const [brand, setBrand] = useState(initial);
  const [tone, setTone] = useState(initial.tone ?? defaultTone);
  const [busy, setBusy] = useState<null | "scan" | "approve">(null);
  const [error, setError] = useState<string | null>(null);

  const call = async (action: "scan" | "approve") => {
    setBusy(action);
    setError(null);
    if (action === "scan") loader.start(`Varumärkesagenten läser ${site}`, 94, 25000);
    try {
      const res = await fetch("/api/v1/newwave/brand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "scan" ? { action, clubId } : { action, clubId, tone }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Något gick fel");
      setBrand(json);
      if (json.tone) setTone(json.tone);
      router.refresh();
      if (action === "scan") loader.done();
    } catch (e) {
      loader.fail();
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Kort
      rubrik="Tonalitet"
      slut={<span className={brand.toneApproved ? "m-marke m-gron" : brand.scannedAt ? "m-marke m-gul" : "m-marke"}>{brand.toneApproved ? "Godkänd" : brand.scannedAt ? "Förslag från agenten" : "Inte godkänd än"}</span>}
    >
      <ClubLoader state={loader.state} crestUrl={`/api/v1/brand/${clubId}/skold-farg.png`} lines={loaderLines} doneLine={loaderDone} wide />
      <div className="grid gap-4 px-6 pb-6">
        {brand.scannedAt ? (
          <p className="m-dam -mt-1">
            Läst från {site} {new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium" }).format(new Date(brand.scannedAt))}
          </p>
        ) : null}

        <textarea value={tone} onChange={(e) => setTone(e.target.value)} rows={4} aria-label="Tonalitet" className="m-in min-h-[120px] resize-none text-[16px] leading-relaxed [field-sizing:content] sm:text-[14.5px]" />

        {brand.keywords?.length ? (
          <div className="flex flex-wrap gap-1.5">
            {brand.keywords.map((k) => (
              <span key={k} className="m-etikett">
                {k}
              </span>
            ))}
          </div>
        ) : null}

        {brand.rules?.length ? (
          <ul className="m-dam grid gap-2">
            {brand.rules.map((r) => (
              <li key={r} className="flex gap-2.5">
                <span aria-hidden>–</span>
                <span className="min-w-0">{r}</span>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <button type="button" className="m-knapp" disabled={busy !== null || tone.trim().length < 10} onClick={() => call("approve")}>
            {busy === "approve" ? "Sparar…" : "Godkänn tonalitet"}
          </button>
          <button type="button" className="m-knapp-tyst" disabled={busy !== null} onClick={() => call("scan")}>
            {busy === "scan" ? `Läser ${site}…` : `Låt agenten läsa av ${site}`}
          </button>
        </div>
        {error ? (
          <p role="alert" className="m-fel">
            {error}
          </p>
        ) : null}
      </div>
    </Kort>
  );
}
