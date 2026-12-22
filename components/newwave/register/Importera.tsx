"use client";

import { useRef, useState } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { Importsvar } from "@/lib/register/importera";
import { Ratt, skicka } from "./KlubbMarke";

/**
 * Importera klubbar (Excel eller CSV) och märken (zip). Filen läses först utan att något sparas, så att det syns vad den
 * ger. Märkena laddas sedan upp ett och ett ur zip-filen i webbläsaren, med förlopp, och märken som bara står som en
 * adress i filen hämtas när man klickar på det.
 */

type Svar = Importsvar & { felAntal: number; overblivnaAntal: number };
type Zip = { namn: string[]; fil: (namn: string) => Promise<Blob> };
type Forlopp = { vad: string; klara: number; av: number; fel: { namn: string; skal: string }[] };

const n = (v: number) => v.toLocaleString("sv-SE");
const SAMTIDIGT = 2;

async function oppnaZip(f: File): Promise<Zip> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(f);
  const filer = Object.values(zip.files).filter((x) => !x.dir);
  return { namn: filer.map((x) => x.name), fil: async (namn) => new Blob([await zip.file(namn)!.async("arraybuffer")]) };
}

/** Kör en sak i taget per klubb, några samtidigt, och samlar det som inte gick. */
export async function koa<T extends { id: string; namn: string }>(lista: T[], gor: (x: T) => Promise<unknown>, visa: (f: Omit<Forlopp, "vad">) => void) {
  const fel: Forlopp["fel"] = [];
  let [klara, nasta] = [0, 0];
  visa({ klara, av: lista.length, fel });
  await Promise.all(
    Array.from({ length: Math.min(SAMTIDIGT, lista.length) }, async () => {
      while (nasta < lista.length) {
        const x = lista[nasta++];
        await gor(x).catch((e: Error) => fel.push({ namn: x.namn, skal: e.message }));
        visa({ klara: ++klara, av: lista.length, fel: [...fel] });
      }
    }),
  );
  return fel;
}

export function Importera({ onAndrad }: { onAndrad: () => void }) {
  const [last, setLast] = useState(false);
  return (
    <Ruta knapp={{ label: "Importera", className: "m-knapp-tyst" }} titel="Importera" bred last={last}>
      <Steg onLast={setLast} onAndrad={onAndrad} />
    </Ruta>
  );
}

function Steg({ onLast, onAndrad }: { onLast: (v: boolean) => void; onAndrad: () => void }) {
  const [tabell, setTabell] = useState<File | null>(null);
  const [zipnamn, setZipnamn] = useState("");
  const [text, setText] = useState("");
  const [prov, setProv] = useState<Svar | null>(null);
  const [klar, setKlar] = useState<Svar | null>(null);
  const [ratt, setRatt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fel, setFel] = useState("");
  const [forlopp, setForlopp] = useState<Forlopp | null>(null);
  const [hamtade, setHamtade] = useState(false);
  const zip = useRef<Zip | null>(null);

  const importen = async (bara: boolean, t: File | null = tabell, inklistrat = text): Promise<Svar | null> => {
    const form = new FormData();
    if (t) form.set("tabell", t);
    else if (inklistrat.trim()) form.set("text", inklistrat);
    if (zip.current) form.set("filer", JSON.stringify(zip.current.namn));
    if (bara) form.set("prov", "1");
    setBusy(true);
    setFel("");
    try {
      return (await skicka("/api/v1/register/import", form)) as unknown as Svar;
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Filen gick inte att läsa.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const valj = async (filer: FileList | null) => {
    let t = tabell;
    setProv(null);
    setFel("");
    for (const f of filer ?? []) {
      if (/\.zip$/i.test(f.name)) {
        try {
          zip.current = await oppnaZip(f);
          setZipnamn(f.name);
        } catch {
          setFel("Zip-filen går inte att öppna.");
          return;
        }
      } else setTabell((t = f));
    }
    if (t || zip.current) setProv(await importen(true, t, ""));
  };

  const kor = async () => {
    onLast(true);
    const svar = await importen(false);
    if (svar) {
      setKlar(svar);
      if (svar.marken.length && zip.current) {
        await koa(
          svar.marken,
          async (m) => {
            const form = new FormData();
            form.set("fil", await zip.current!.fil(m.fil), m.fil.split("/").at(-1));
            form.set("ratt", ratt ? "1" : "");
            await skicka(`/api/v1/register/${m.id}/marke`, form);
          },
          (f) => setForlopp({ vad: "märken", ...f }),
        );
      }
      onAndrad();
    }
    onLast(false);
  };
  const hamta = async () => {
    if (!klar) return;
    onLast(true);
    setBusy(true);
    await koa(klar.adresser, (a) => skicka(`/api/v1/register/${a.id}/marke`, { kalla: "adress", ratt }), (f) => setForlopp({ vad: "märken hämtade", ...f }));
    setBusy(false);
    setHamtade(true);
    onLast(false);
    onAndrad();
  };

  if (klar) {
    const pagar = forlopp && forlopp.klara < forlopp.av;
    return (
      <div className="grid gap-5">
        <p className="text-[15px] font-semibold" role="status">
          {[klar.nya ? `${n(klar.nya)} nya` : "", klar.andrade ? `${n(klar.andrade)} ändrade` : ""].filter(Boolean).join(" · ") || "Inget nytt"} · väntar på granskning
        </p>
        {forlopp ? (
          <div className="grid gap-2">
            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--m-tint)]" role="progressbar" aria-valuemin={0} aria-valuemax={forlopp.av} aria-valuenow={forlopp.klara} aria-label={forlopp.vad}>
              <div className="h-full origin-left bg-[var(--m-ink)] transition-transform" style={{ transform: `scaleX(${forlopp.av ? forlopp.klara / forlopp.av : 1})` }} />
            </div>
            <p className="m-dam">
              {n(forlopp.klara)} av {n(forlopp.av)} {forlopp.vad}
            </p>
            {forlopp.fel.length ? <Lista titel={`${n(forlopp.fel.length)} ${forlopp.fel.length === 1 ? "märke" : "märken"} gick inte`} rader={forlopp.fel.map((f) => [f.namn, f.skal])} /> : null}
          </div>
        ) : null}
        {klar.adresser.length && !hamtade && !pagar ? (
          <div className="grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-falt)] p-4 shadow-[inset_0_0_0_1px_var(--m-line)]">
            <Ratt ja={ratt} onJa={setRatt}>
              Klubbarna har gett oss rätt att använda märkena.
            </Ratt>
            <button type="button" disabled={!ratt || busy} onClick={hamta} className="m-knapp justify-self-start">
              Hämta {n(klar.adresser.length)} {klar.adresser.length === 1 ? "märke" : "märken"} från adresserna i filen
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  const nagot = prov && (prov.nya || prov.andrade || prov.marken.length);
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="m-knapp-tyst cursor-pointer">
          Välj filer
          <input type="file" multiple accept=".xlsx,.csv,.txt,.zip,text/csv,application/zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => valj(e.target.files)} data-import-fil />
        </label>
        <span className="m-dam min-w-0 flex-1 truncate">{[tabell?.name, zipnamn].filter(Boolean).join(" · ") || "Excel eller CSV, och märkena som zip"}</span>
        <a href={MALL} download="klubbar.csv" className="m-lank">
          Mall
        </a>
      </div>
      {!tabell && !zipnamn ? (
        <div className="m-falt">
          <label htmlFor="imp-text">Eller klistra in</label>
          <textarea id="imp-text" rows={6} value={text} onChange={(e) => (setText(e.target.value), setProv(null))} placeholder={MALLTEXT} className="font-mono text-[12.5px]" />
        </div>
      ) : null}
      {prov ? (
        <div className="grid gap-3">
          <dl className="m-uppgifter">
            {(
              [
                ["Nya", prov.nya],
                ["Ändras", prov.andrade],
                ["Oförändrade", prov.oforandrade],
                ["Märken i zip", prov.marken.length],
                ["Märken att hämta", prov.adresser.length],
              ] as const
            )
              .filter(([, v]) => v)
              .map(([t, v]) => (
                <div key={t}>
                  <dt>{t}</dt>
                  <dd className="tabular-nums">{n(v)}</dd>
                </div>
              ))}
          </dl>
          {prov.felAntal ? <Lista titel={`${n(prov.felAntal)} ${prov.felAntal === 1 ? "rad" : "rader"} följer inte med`} rader={prov.fel.map((f) => [`Rad ${f.rad}${f.namn ? ` · ${f.namn}` : ""}`, f.skal])} /> : null}
          {prov.overblivnaAntal ? <Lista titel={`${n(prov.overblivnaAntal)} ${prov.overblivnaAntal === 1 ? "fil" : "filer"} hör inte till någon klubb`} rader={prov.overblivna.map((f) => [f, ""])} /> : null}
          {prov.marken.length ? (
            <Ratt ja={ratt} onJa={setRatt}>
              Klubbarna har gett oss rätt att använda märkena.
            </Ratt>
          ) : null}
        </div>
      ) : null}
      {fel ? (
        <p className="m-fel" role="alert">
          {fel}
        </p>
      ) : null}
      {prov ? (
        <button type="button" disabled={busy || !nagot || Boolean(prov.marken.length && !ratt)} onClick={kor} className="m-knapp m-bred">
          {busy ? "Importerar…" : nagot ? "Importera" : "Inget att importera"}
        </button>
      ) : (
        <button type="button" disabled={busy || !text.trim()} onClick={async () => setProv(await importen(true))} className="m-knapp m-bred">
          {busy ? "Läser…" : "Läs"}
        </button>
      )}
    </div>
  );
}

const MALLTEXT = "namn;typ;land;smeknamn;förkortning;sport;ort;webb;färger;typsnitt;märke\nSV Beispielstadt;klubb;DE;Die Beispieler;SVB;Fußball;Beispielstadt;https://sv.exempel.de;#1B4F9C #F2C230;Oswald;beispielstadt.svg";
const MALL = `data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${MALLTEXT}\n`)}`;

function Lista({ titel, rader }: { titel: string; rader: [string, string][] }) {
  return (
    <details className="rounded-[var(--m-r-sm)] bg-[var(--m-orange-bg)] px-4 py-3 text-[13.5px]">
      <summary className="cursor-pointer font-semibold text-[var(--m-orange)]">{titel}</summary>
      <ul className="mt-2 grid max-h-56 gap-1 overflow-y-auto">
        {rader.map(([a, b], i) => (
          <li key={i} className="grid gap-x-3 sm:grid-cols-2">
            <span className="truncate font-semibold">{a}</span>
            <span>{b}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
