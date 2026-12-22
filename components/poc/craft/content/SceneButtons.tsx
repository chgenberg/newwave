"use client";

/* eslint-disable @next/next/no-img-element -- miljöbilderna är sparade filer */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AiMarke } from "@/components/newwave/AiMarke";
import { AI_ETIKETT } from "@/lib/ai/etikett";
import type { Markning } from "@/lib/ai/lage";
import { Beskar } from "./Beskar";

/**
 * AI-bilden i miljö – en person i klubbens miljö bär plagget – görs bara när Craft ber om den: per produkt, eller för
 * alla produkter som saknar en, efter en bekräftelse. Inga priser visas: modellanropen ingår i det fasta priset. Med AI
 * avstängt (`ai`) finns inga knappar som gör bilder; de som redan finns går att ta bort.
 */

type SceneResponse = { url?: string; cached?: boolean; left?: number; error?: string };

async function makeScene(clubProductId: string): Promise<{ ok: boolean; status: number } & SceneResponse> {
  const res = await fetch("/api/v1/craft/innehall/miljobild", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clubProductId }) });
  const json = (await res.json().catch(() => ({}))) as SceneResponse;
  return { ok: res.ok && !!json.url, status: res.status, ...json };
}

/**
 * Produkten med sin mockup, och AI-bilden i miljö när den finns – annars knappen som skapar den. `garment`: AI-bilden av
 * plagget för sig, när den är gjord. `beskurna`: bilderna som går att få tillbaka hela. `filer`: adressen till utkastets märkta filer, som bilderna öppnas från.
 */
export function SceneCard({ product, scene, garment, beskurna = [], markning, ai, filer }: { product: { id: string; title: string; mockupUrl: string }; scene?: string; garment?: string; beskurna?: ("miljo" | "plagg")[]; markning: Markning; ai: boolean; filer: string }) {
  const router = useRouter();
  const [url, setUrl] = useState(scene);
  const [plagg, setPlagg] = useState(garment);
  // AI-bilden kan göras om eller tas bort före utskicket (leverantörssvaret 5.5.1, 5.5.5).
  const andra = async (slag: "miljo" | "plagg", vad: "nytt" | "bort") => {
    if (vad === "bort" && !confirm(`Ta bort AI-bilden ${slag === "miljo" ? "i miljö" : "av plagget"} för ${product.title}?`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/v1/craft/innehall/miljobild", { method: vad === "bort" ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clubProductId: product.id, slag, ...(vad === "nytt" ? { nytt: true } : {}) }) });
      const json = (await res.json().catch(() => ({}))) as SceneResponse & { ok?: boolean };
      if (!res.ok) throw new Error(json.error ?? "Det gick inte.");
      const ny = vad === "bort" ? undefined : json.url;
      if (slag === "miljo") setUrl(ny);
      else setPlagg(ny);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Det gick inte.");
    } finally {
      setBusy(false);
    }
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const make = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await makeScene(product.id);
      if (!r.ok) throw new Error(r.error ?? "AI-bilden gick inte att göra.");
      setUrl(r.url);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI-bilden gick inte att göra.");
    } finally {
      setBusy(false);
    }
  };
  // Produktbilden hel på vit botten (mallen); AI-bilderna fyller sin ruta.
  return (
    <li className="min-w-0">
      <div className={`grid gap-1.5 ${plagg && (url || ai) ? "grid-cols-3" : "grid-cols-2"}`}>
        <a href={product.mockupUrl} target="_blank" rel="noreferrer" className="m-bild block aspect-[4/5] p-2 shadow-[inset_0_0_0_1px_var(--m-line)]">
          <img src={product.mockupUrl.replace("&s=800", "&s=480")} alt={product.title} loading="lazy" />
        </a>
        {plagg ? (
          <a href={`${filer}/aibild-plagg-${product.id}.jpg`} target="_blank" rel="noreferrer" className="relative block aspect-[4/5] overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-tint)]" title={AI_ETIKETT}>
            <img src={plagg} alt={`${product.title}. Plagget för sig. ${AI_ETIKETT}`} loading="lazy" className="h-full w-full object-cover" />
          </a>
        ) : null}
        {url ? (
          <a href={`${filer}/aibild-miljo-${product.id}.jpg`} target="_blank" rel="noreferrer" className="relative block aspect-[4/5] overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-tint)]" title={AI_ETIKETT}>
            <img src={url} alt={`${product.title} på en person. ${AI_ETIKETT}`} loading="lazy" className="h-full w-full object-cover" />
          </a>
        ) : ai ? (
          <button
            type="button"
            disabled={busy}
            onClick={make}
            className={`flex aspect-[4/5] flex-col items-center justify-center gap-1 rounded-[var(--m-r-sm)] px-2 text-center text-[12.5px] text-[var(--m-muted)] shadow-[inset_0_0_0_1px_var(--m-line-2)] transition-colors hover:bg-[var(--m-hov)] hover:text-[var(--m-ink)] disabled:cursor-wait ${busy ? "m-vanta" : ""}`}
          >
            <span className="font-semibold text-[var(--m-ink)]">{busy ? "Skapar…" : "Skapa AI-bild"}</span>
            {plagg ? null : <span>cirka en minut</span>}
          </button>
        ) : null}
      </div>
      {url || plagg ? <AiMarke m={markning} plats="under" alltid /> : null}
      <div className="mt-1.5 truncate text-[13px] font-semibold">{product.title}</div>
      {url || plagg ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
          {([["miljo", url, "I miljö"], ["plagg", plagg, "Av plagget"]] as const)
            .filter(([, finns]) => finns)
            .map(([slag, bild, namn]) => (
              <span key={slag} className="m-dam">
                {namn}:{" "}
                {ai ? (
                  <>
                    <button type="button" disabled={busy} className="m-lank underline underline-offset-4" onClick={() => andra(slag, "nytt")} data-gor-om={slag}>
                      Gör om
                    </button>{" "}
                    ·{" "}
                  </>
                ) : null}
                <Beskar bild={{ clubProductId: product.id, slag, url: bild!, alt: `${product.title}. ${AI_ETIKETT}`, beskuren: beskurna.includes(slag) }} disabled={busy} /> ·{" "}
                <button type="button" disabled={busy} className="m-lank underline underline-offset-4" onClick={() => andra(slag, "bort")} data-ta-bort={slag}>
                  Ta bort
                </button>
              </span>
            ))}
        </div>
      ) : null}
      {error ? <p className="m-fel text-[12.5px]">{error}</p> : null}
    </li>
  );
}

/**
 * "Skapa för alla N": en bekräftelse, sedan två bilder åt gången. Stannar när timmens gräns är
 * nådd och säger hur många som blev klara.
 */
export function SceneBulk({ ids, left, label }: { ids: string[]; left: number; label: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  if (!ids.length && !message) return null;
  const n = ids.length;

  const run = async () => {
    setAsking(false);
    setMessage(null);
    const queue = ids.slice(0, Math.max(0, Math.min(n, left)));
    const total = queue.length;
    let done = 0;
    let stop = "";
    setProgress({ done, total });
    const worker = async () => {
      while (queue.length && !stop) {
        const id = queue.shift()!;
        const r = await makeScene(id).catch((): { ok: boolean; status: number; error?: string } => ({ ok: false, status: 0, error: "Nätverksfel." }));
        if (r.ok) done++;
        else if (r.status === 429 || r.status === 503) stop = r.error ?? "Gränsen är nådd.";
        setProgress({ done, total });
      }
    };
    await Promise.all([worker(), worker()]);
    setProgress(null);
    setMessage(stop ? { text: `${done} av ${total} klara. ${stop}`, error: true } : { text: `${done} av ${total} AI-bilder klara${done < total ? " – några gick inte att göra, försök igen" : ""}.`, error: done < total });
    router.refresh();
  };

  return (
    <div className="grid gap-2">
      {progress ? (
        <p role="status" className="m-dam m-vanta w-fit pb-2">
          Skapar AI-bilder… {progress.done} av {progress.total} klara
        </p>
      ) : asking ? (
        <div className="grid max-w-[560px] gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-surface)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
          <p className="text-[14.5px] font-semibold">
            Skapa {n} {n === 1 ? "AI-bild" : "AI-bilder"} för {label}?
          </p>
          <p className="m-dam">
            Varje bild tar ungefär en minut.
            {left < n ? ` Högst ${left} kan göras den här timmen – resten när du trycker igen senare.` : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={run} disabled={left <= 0} className="m-knapp m-liten">
              Skapa {Math.min(n, left)} {Math.min(n, left) === 1 ? "AI-bild" : "AI-bilder"}
            </button>
            <button type="button" onClick={() => setAsking(false)} className="m-knapp-tyst m-liten">
              Avbryt
            </button>
          </div>
        </div>
      ) : n ? (
        <button type="button" onClick={() => setAsking(true)} className="m-knapp-tyst m-liten justify-self-start">
          Skapa AI-bild för alla {n}
        </button>
      ) : null}
      {message ? (
        <p role="status" className={message.error ? "m-fel" : "text-[13.5px] font-semibold text-[var(--m-gron)]"}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
