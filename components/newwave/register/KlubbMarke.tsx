"use client";

import { useEffect, useState } from "react";
import type { Granskning } from "@/lib/register/typer";
import { Lage } from "./Uppgifter";

/**
 * Klubbens märke och granskningen, samma i klubbregistret och direkt i klubbflödet: ladda upp filen med bekräftad rätt,
 * jämför den med vektorn som trycks, och godkänn. Den som bara får föreslå (Designern) laddar upp, och granskaren
 * godkänner. Allt kontrolleras på servern (app/api/v1/register/[id]).
 */

const market = (id: string, hash: string, original = false) => `/api/v1/register/${id}/logga?v=${hash}${original ? "&o=1" : ""}`;

async function hamta(id: string): Promise<Granskning> {
  const res = await fetch(`/api/v1/register/${id}`);
  const json = (await res.json().catch(() => ({}))) as Granskning & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Klubben gick inte att läsa.");
  return json;
}

export async function skicka(url: string, body: FormData | Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch(url, { method: "POST", ...(body instanceof FormData ? { body } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Något gick fel. Försök igen.");
  return json as Record<string, unknown>;
}

export function Ratt({ ja, onJa, children }: { ja: boolean; onJa: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-snug">
      <input type="checkbox" checked={ja} onChange={(e) => onJa(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--m-ink)]" data-ratt />
      <span>{children}</span>
    </label>
  );
}

function Bild({ src, text, mork }: { src: string; text: string; mork?: boolean }) {
  return (
    <figure className="min-w-0">
      <div className={`m-bild aspect-square shadow-[inset_0_0_0_1px_var(--m-line)] ${mork ? "!bg-[var(--m-ink)]" : ""}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- klubbregistrets egen route */}
        <img src={src} alt="" className="absolute inset-0 p-[10%]" />
      </div>
      <figcaption className="m-dam mt-1.5 truncate text-[12.5px]">{text}</figcaption>
    </figure>
  );
}

const TYPER = ".svg,image/svg+xml,.pdf,application/pdf,.ai,.eps,application/postscript,.png,image/png,.jpg,.jpeg,image/jpeg,.webp,image/webp";

/** `formular` när uppgifterna redan står i ett formulär bredvid. `version` läser om klubben när den ändras (t.ex. när uppgifterna sparats bredvid). `onAndrad` efter varje sparad ändring; `onGodkand` när klubben godkänts, med om den går att välja i flödet. */
export function KlubbMarke({ id, version, formular, onAndrad, onGodkand }: { id: string; version?: string; formular?: boolean; onAndrad?: () => void; onGodkand?: (valbar: boolean) => void }) {
  const [g, setG] = useState<Granskning | null>(null);
  const [fel, setFel] = useState("");
  const [busy, setBusy] = useState("");
  const [fil, setFil] = useState<File | null>(null);
  const [ratt, setRatt] = useState(false);
  const [byt, setByt] = useState(false);
  const [avvisa, setAvvisa] = useState(false);
  const [skal, setSkal] = useState("");

  const las = async () => setG(await hamta(id));
  useEffect(() => {
    let live = true;
    hamta(id)
      .then((ny) => live && setG(ny))
      .catch((e: Error) => live && setFel(e.message));
    return () => {
      live = false;
    };
  }, [id, version]);

  const gor = async (vad: string, fn: () => Promise<unknown>) => {
    setBusy(vad);
    setFel("");
    try {
      await fn();
      return true;
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Något gick fel.");
      return false;
    } finally {
      setBusy("");
    }
  };
  const laddaUpp = (kalla: "fil" | "registret" | "adress") =>
    gor(kalla, async () => {
      let body: FormData | Record<string, unknown> = { kalla, ratt };
      if (kalla === "fil") {
        if (!fil) return;
        body = new FormData();
        (body as FormData).set("fil", fil);
        (body as FormData).set("ratt", ratt ? "1" : "");
      }
      await skicka(`/api/v1/register/${id}/marke`, body);
      setFil(null);
      setByt(false);
      setRatt(false);
      await las();
      onAndrad?.();
    });
  const granska = (val: "godkann" | "avvisa" | "angra") =>
    gor(val, async () => {
      try {
        await skicka(`/api/v1/register/${id}/granska`, { val, ...(val === "godkann" && g ? { sedd: g.klubb.uppdateradAt } : {}), ...(val === "avvisa" ? { skal } : {}) });
      } finally {
        await las();
      }
      setAvvisa(false);
      onAndrad?.();
      if (val === "godkann") onGodkand?.(Boolean(g?.marke?.vektor || g?.vektor));
    });

  if (!g) return fel ? <p className="m-fel" role="alert">{fel}</p> : <div className="m-vanta h-24 rounded-[var(--m-r-sm)] bg-[var(--m-falt)]" aria-label="Läser klubben" />;
  const { klubb, marke, registrets, vektor, far } = g;
  const andringar = g.forsta && formular ? [] : g.andringar;
  // Ett märke som går att trycka: det uppladdade eller registrets godkända.
  const klart = Boolean(marke?.vektor || vektor);
  const laddar = far.andra && (byt || !klart);
  const granskas = klubb.status !== "godkand";
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3">
        {/* Den som inte får godkänna ser att klubben väntar på någon annan – och på märket, när det fattas. */}
        {granskas && klubb.status !== "avvisad" && !far.godkanna ? <span className="m-marke m-gul">{klart ? "Väntar på granskning" : "Saknar märke"}</span> : <Lage status={klubb.status} />}
        {marke?.vektor && marke.metod === "omritad" && marke.avvikelse !== null ? (
          <span className={`m-marke ${marke.avvikelse > 0.06 ? "m-orange" : "m-gra"}`} data-avvikelse={marke.avvikelse}>
            Omritad · {Math.round(marke.avvikelse * 100)} % skiljer
          </span>
        ) : null}
        <span className="flex gap-1" aria-label={`Färger: ${klubb.farger.join(", ") || "saknas"}`}>
          {klubb.farger.slice(0, 4).map((f) => (
            <span key={f} className="h-4 w-4 rounded-full shadow-[inset_0_0_0_1px_var(--m-line-2)]" style={{ background: f }} />
          ))}
        </span>
      </div>

      {marke ? (
        <div className="grid grid-cols-3 gap-3">
          <Bild src={market(id, marke.hash, true)} text="Filen" />
          {marke.vektor ? (
            <>
              <Bild src={market(id, marke.hash)} text="I tryck" />
              <Bild src={market(id, marke.hash)} text="På mörkt" mork />
            </>
          ) : null}
        </div>
      ) : vektor ? (
        <div className="grid grid-cols-3 gap-3">
          <Bild src={vektor} text="I tryck" />
          <Bild src={vektor} text="På mörkt" mork />
        </div>
      ) : null}
      {marke?.problem ? <p className="m-fel">{marke.problem}</p> : null}
      {klubb.status === "avvisad" && klubb.anteckning ? <p className="m-dam">{klubb.anteckning}</p> : null}

      {andringar.length ? (
        <dl className="m-uppgifter">
          {andringar.map((a) => (
            <div key={a.falt}>
              <dt>{a.falt}</dt>
              <dd>
                {a.falt === "Märke" ? (
                  a.fore ? "Nytt märke" : "Eget märke"
                ) : (
                  <>
                    {a.fore ? <s className="mr-1.5 text-[var(--m-muted)]">{a.fore}</s> : null}
                    {a.efter || "–"}
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {laddar ? (
        <div className="grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
          <div className="flex flex-wrap items-center gap-2">
            <label className="m-knapp-tyst cursor-pointer">
              {fil ? "Annan fil" : "Välj märke"}
              <input type="file" accept={TYPER} className="sr-only" onChange={(e) => (setFil(e.target.files?.[0] ?? null), setFel(""))} data-marke-fil />
            </label>
            <span className="m-dam min-w-0 flex-1 truncate">{fil ? fil.name : "SVG, PDF, PNG eller JPG"}</span>
          </div>
          <Ratt ja={ratt} onJa={setRatt}>
            Klubben har gett oss rätt att använda märket.
          </Ratt>
          <div className="flex flex-wrap gap-2">
            {fil ? (
              <button type="button" disabled={!ratt || Boolean(busy)} onClick={() => laddaUpp("fil")} className="m-knapp">
                {busy === "fil" ? "Gör vektor…" : "Ladda upp"}
              </button>
            ) : null}
            {!fil && klubb.markesAdress ? (
              <button type="button" disabled={!ratt || Boolean(busy)} onClick={() => laddaUpp("adress")} className="m-knapp">
                {busy === "adress" ? "Hämtar…" : `Hämta från ${new URL(klubb.markesAdress).hostname}`}
              </button>
            ) : null}
            {!fil && registrets && !marke ? (
              <button type="button" disabled={!ratt || Boolean(busy)} onClick={() => laddaUpp("registret")} className="m-knapp-tyst" title={registrets.skal}>
                {busy === "registret" ? "Ritar om…" : "Rita om registrets märke"}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {!far.andra && !marke && !vektor ? <p className="m-dam">En designer eller administratör laddar upp märket.</p> : null}

      {fel ? (
        <p className="m-fel" role="alert">
          {fel}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {granskas && far.godkanna ? (
          <button type="button" disabled={Boolean(busy)} onClick={() => granska("godkann")} className={klart ? "m-knapp" : "m-knapp-tyst"} data-godkann>
            {busy === "godkann" ? "Godkänner…" : klart ? "Godkänn" : "Godkänn uppgifterna"}
          </button>
        ) : null}
        {klubb.status === "andrad" && far.godkanna ? (
          <button type="button" disabled={Boolean(busy)} onClick={() => granska("angra")} className="m-knapp-tyst">
            Ångra ändringen
          </button>
        ) : null}
        {klart && far.andra && !byt ? (
          <button type="button" onClick={() => setByt(true)} className="m-knapp-tyst">
            Byt märke
          </button>
        ) : null}
        {far.godkanna && klubb.status !== "avvisad" && !avvisa ? (
          <button type="button" onClick={() => setAvvisa(true)} className="m-lank m-dam px-2">
            Avvisa klubben
          </button>
        ) : null}
      </div>
      {avvisa ? (
        <div className="flex flex-wrap gap-2">
          <input value={skal} onChange={(e) => setSkal(e.target.value)} maxLength={200} placeholder="Varför?" aria-label="Varför avvisas klubben?" className="m-in min-w-0 flex-1" />
          <button type="button" disabled={Boolean(busy)} onClick={() => granska("avvisa")} className="m-knapp-tyst">
            {busy === "avvisa" ? "Avvisar…" : "Avvisa"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
