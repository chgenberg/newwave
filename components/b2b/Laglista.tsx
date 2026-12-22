"use client";

import { useRef, useState, useTransition } from "react";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { LISTFIL_FOR_STOR, LISTFIL_MAX } from "@/lib/b2b/listgrans";
import type { SortimentRad } from "@/lib/b2b/order";
import { TEXT_TAK } from "@/lib/halsduk/text";
import { lasLista, lasTexter, NAMN_MAX_TECKEN, personligText } from "@/lib/namn/regler";
import { lasLagfil, provaLaget } from "./actions";

/** En person i laget: storleken, namnet och numret. `text`: den egna texten på halsduken i stället, en eller två rader. */
export type Lagrad = { size: string; namn: string; nummer: string; qty: number; text?: string };
type Rad = Lagrad & { id: number; fel?: string };

let nasta = 1;
/** Den senaste förhandsbilden som begärdes: ett äldre svar som kommer sent visas inte. */
let visad = 0;
const tom = (p: SortimentRad, text = false): Rad => ({ id: nasta++, size: p.storlekar.length === 1 ? p.storlekar[0].size : "", namn: "", nummer: "", qty: 1, ...(text ? { text: "" } : {}) });
const ifylld = (r: Lagrad) => Boolean(r.namn.trim() || r.nummer.trim() || r.text?.trim());
/** Så många rader prövas per anrop: en halsduk stickas för varje rad, och då syns hur långt det kommit. */
const DEL = 10;

/**
 * Lagets namn och nummer på ett plagg: rad för rad, inklistrat från ett kalkylark eller ur en fil. Servern prövar varje
 * namn innan listan sparas i beställningen, och bilden visar plagget för den rad man står på. På klubbens halsduk går
 * det också att skriva egna texter, en halsduk per rad.
 */
export function Laglista({ clubId, sida, p, rader, onSpara }: { clubId: string; sida: string; p: SortimentRad; rader: Lagrad[]; onSpara: (r: Lagrad[]) => void }) {
  const [oppen, setOppen] = useState(false);
  const antal = rader.reduce((s, r) => s + r.qty, 0);
  return (
    <>
      <button type="button" className="m-knapp-tyst m-liten" data-lag={p.clubProductId} onClick={() => setOppen(true)}>
        {rubrik(p)} {antal ? <span className="m-antal">{antal}</span> : null}
      </button>
      {oppen ? <Listan clubId={clubId} sida={sida} p={p} rader={rader} onSpara={onSpara} onStang={() => setOppen(false)} /> : null}
    </>
  );
}

const rubrik = (p: SortimentRad) => (p.personlig?.stickas ? "Namn och text" : p.personlig?.namn ? (p.personlig.nummer ? "Namn och nummer" : "Namn") : "Nummer");

function Listan({ clubId, sida, p, rader: fran, onSpara, onStang }: { clubId: string; sida: string; p: SortimentRad; rader: Lagrad[]; onSpara: (r: Lagrad[]) => void; onStang: () => void }) {
  const { namn: medNamn = false, nummer: medNummer = false, somSkrivet = false, stickas = false } = p.personlig ?? {};
  const [rader, setRader] = useState<Rad[]>(() => (fran.length ? fran.map((r) => ({ ...r, id: nasta++ })) : [tom(p)]));
  /** Halsdukens två sätt: namn och nummer, eller egna texter. Raderna av båda sorterna följer med i ordern. */
  const [text, setText] = useState(() => fran.length > 0 && fran.every((r) => r.text));
  const synliga = rader.filter((r) => (r.text !== undefined) === text);
  const visaSatt = (t: boolean) => {
    setText(t);
    setKlistra(null);
    setRader((l) => (l.some((r) => (r.text !== undefined) === t) ? l : [...l, tom(p, t)]));
  };
  const [provade, setProvade] = useState<[number, number] | null>(null);
  const [klistra, setKlistra] = useState<string | null>(null);
  const [fel, setFel] = useState("");
  const [bild, setBild] = useState<{ url: string; vem: string } | null>(null);
  const [bildFel, setBildFel] = useState(false);
  const [vantar, start] = useTransition();
  const fil = useRef<HTMLInputElement>(null);
  const storlekar = p.storlekar.map((s) => s.size);
  const andra = (id: number, v: Partial<Lagrad>) => setRader((l) => l.map((r) => (r.id === id ? { ...r, ...v, fel: undefined } : r)));

  const visa = async (r: Lagrad & { id?: number }) => {
    if (!ifylld(r)) return;
    const vem = personligText({ namn: r.namn.trim(), nummer: r.nummer.trim(), text: r.text?.trim() });
    setBildFel(false);
    if (!stickas) return setBild({ url: `/api/v1/namn/bild?${new URLSearchParams({ cp: p.clubProductId, namn: r.namn, nummer: r.nummer })}`, vem });
    // Halsduken stickas av servern: går den inte att sticka står skälet på raden.
    const nr = ++visad;
    const res = await fetch(`/api/v1/halsduk/personlig?${new URLSearchParams({ cp: p.clubProductId, ...(r.text?.trim() ? { text: r.text } : { namn: r.namn, nummer: r.nummer }) })}`).catch(() => null);
    const svar = res?.ok ? null : ((await res?.json().catch(() => null)) as { error?: string } | null);
    if (res?.status === 400 && svar?.error) setRader((l) => l.map((x) => (x.id === r.id && x.namn === r.namn && x.nummer === r.nummer && x.text === r.text ? { ...x, fel: svar.error } : x)));
    if (nr !== visad) return;
    setBild(res?.ok ? { url: URL.createObjectURL(await res.blob()), vem } : { url: "", vem });
    if (!res?.ok) setBildFel(true);
  };

  /** Raderna ur listan läggs efter dem som redan är ifyllda. */
  const lagg = (lista: string) => {
    if (text) {
      const lasta = lasTexter(lista);
      if (!lasta.length) return setFel("Listan är tom.");
      setFel("");
      const nya = lasta.map((r) => ({ ...tom(p, true), text: r.text, qty: r.qty }));
      setRader((l) => [...l.filter((r) => r.text === undefined || ifylld(r)), ...nya]);
      setKlistra(null);
      return visa(nya[0]);
    }
    const lasta = lasLista(lista, storlekar);
    if (!lasta.length) return setFel("Listan är tom.");
    setFel("");
    setRader((l) => [...l.filter((r) => r.text !== undefined || ifylld(r)), ...lasta.map((r) => ({ id: nasta++, size: storlekar.includes(r.size) ? r.size : "", namn: r.namn, nummer: r.nummer, qty: r.qty, ...(r.fel ? { fel: r.fel } : {}) }))]);
    setKlistra(null);
    const forsta = lasta.find((r) => !r.fel);
    if (forsta) visa(forsta);
  };

  const lasFil = (f: File | undefined) => {
    if (!f) return;
    if (f.size > LISTFIL_MAX) {
      if (fil.current) fil.current.value = "";
      return setFel(LISTFIL_FOR_STOR);
    }
    start(async () => {
      const form = new FormData();
      form.set("fil", f);
      const r = await lasLagfil(form, sida);
      if (fil.current) fil.current.value = "";
      if ("fel" in r) return setFel(r.fel);
      lagg(r.text);
    });
  };

  const klar = () => {
    const ifyllda = rader.filter(ifylld);
    // En rad med storlek men utan namn får inte falla bort tyst: då saknas en tröja i ordern.
    const halva = storlekar.length > 1 ? rader.filter((r) => r.size && !ifyllda.includes(r)) : [];
    if (halva.length) return setRader(rader.map((r) => (halva.includes(r) ? { ...r, fel: `${medNamn ? (medNummer ? "Skriv ett namn eller ett nummer" : "Skriv ett namn") : "Skriv ett nummer"}, eller ta bort raden` } : r)));
    if (!ifyllda.length) {
      onSpara([]);
      return onStang();
    }
    const utan = ifyllda.filter((r) => !storlekar.includes(r.size));
    if (utan.length) return setRader(rader.map((r) => (utan.includes(r) ? { ...r, fel: r.fel ?? "Välj en storlek" } : r)));
    start(async () => {
      const svar: (string | null)[] = [];
      const del = stickas ? DEL : ifyllda.length;
      for (let i = 0; i < ifyllda.length; i += del) {
        if (stickas && ifyllda.length > del) setProvade([i, ifyllda.length]);
        const r = await provaLaget({ clubId, clubProductId: p.clubProductId, rader: ifyllda.slice(i, i + del).map(({ namn, nummer, text }) => ({ namn, nummer, ...(text ? { text } : {}) })), sida });
        if ("fel" in r) return void (setProvade(null), setFel(r.fel));
        svar.push(...r.rader);
      }
      setProvade(null);
      if (svar.some(Boolean)) {
        // Raderna av det andra sättet syns inte: är felen bara där visas det sättet.
        const synsFel = ifyllda.some((x, i) => svar[i] && (x.text !== undefined) === text);
        setRader(ifyllda.map((x, i) => ({ ...x, fel: svar[i] ?? undefined })));
        if (!synsFel) setText(!text);
        return;
      }
      onSpara(ifyllda.map(({ size, namn, nummer, qty, text }) => ({ size, namn: namn.trim(), nummer: nummer.trim(), qty, ...(text?.trim() ? { text: text.trim() } : {}) })));
      onStang();
    });
  };

  return (
    <Ruta oppen onStang={onStang} titel={rubrik(p)} bred extra="md:w-[min(880px,calc(100vw-24px))]" last={vantar}>
      <div className="grid gap-5" data-laglista>
        <p className="m-dam">{p.title}</p>
        {stickas ? (
          <div className="m-filter justify-self-start" role="group" aria-label="Det som stickas">
            {[false, true].map((t) => (
              <button key={String(t)} type="button" aria-pressed={text === t} onClick={() => visaSatt(t)}>
                {t ? "Egen text" : "Namn och nummer"}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="m-knapp-tyst m-liten" aria-expanded={klistra !== null} onClick={() => setKlistra((k) => (k === null ? "" : null))}>
            Klistra in lista
          </button>
          <button type="button" className="m-knapp-tyst m-liten" disabled={vantar} onClick={() => fil.current?.click()}>
            Ladda upp Excel eller CSV
          </button>
          <input ref={fil} type="file" hidden accept=".csv,.txt,.xlsx" aria-label="Lagets lista" onChange={(e) => lasFil(e.target.files?.[0])} />
        </div>
        {klistra !== null ? (
          <div className="grid gap-2">
            <textarea className="m-in" rows={5} value={klistra} autoFocus aria-label="Lagets lista" placeholder={text ? "Grattis\tFarmor" : [medNamn ? "Andersson" : "", medNummer ? "10" : "", storlekar[Math.min(2, storlekar.length - 1)]].filter(Boolean).join("\t")} onChange={(e) => setKlistra(e.target.value)} />
            <button type="button" className="m-knapp m-liten justify-self-start" disabled={!klistra.trim()} onClick={() => lagg(klistra)}>
              Läs listan
            </button>
          </div>
        ) : null}
        <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_240px]">
          <ul className="grid gap-2">
            {synliga.map((r, i) => (
              <li key={r.id} className="grid gap-1 max-sm:border-b max-sm:border-[var(--m-line)] max-sm:pb-3">
                <div className={`grid gap-2 ${text ? "grid-cols-[minmax(0,1fr)_60px_32px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_60px_32px]" : stickas ? "grid-cols-[minmax(0,1fr)_56px_52px_32px]" : !medNamn ? "grid-cols-[minmax(0,1fr)_96px_52px_32px]" : medNummer ? "grid-cols-[56px_minmax(0,1fr)_52px_32px] sm:grid-cols-[minmax(0,1fr)_56px_96px_60px_32px]" : "grid-cols-[minmax(0,1fr)_52px_32px] sm:grid-cols-[minmax(0,1fr)_96px_60px_32px]"}`}>
                  {text ? [0, 1].map((j) => (
                    <input key={j} className="m-in !px-3 uppercase placeholder:normal-case max-sm:col-span-full" value={(r.text ?? "").split("\n")[j] ?? ""} maxLength={TEXT_TAK} placeholder={`Rad ${j + 1}`} aria-label={`Rad ${j + 1}, halsduk ${i + 1}`} aria-invalid={r.fel ? true : undefined} autoComplete="off" onChange={(e) => andra(r.id, { text: [0, 1].map((k) => (k === j ? e.target.value : ((r.text ?? "").split("\n")[k] ?? ""))).join("\n") })} onBlur={() => visa(r)} />
                  )) : null}
                  {medNamn && !text ? <input className={`m-in !px-3 ${stickas ? "" : "max-sm:col-span-full"} ${somSkrivet ? "" : "uppercase"}`} value={r.namn} maxLength={NAMN_MAX_TECKEN * 2} placeholder="Namn" aria-label={`Namn, rad ${i + 1}`} aria-invalid={r.fel ? true : undefined} autoComplete="off" onChange={(e) => andra(r.id, { namn: e.target.value })} onBlur={() => visa(r)} /> : null}
                  {medNummer && !text ? <input className="m-in !px-2 text-center" value={r.nummer} inputMode="numeric" maxLength={3} placeholder="Nr" aria-label={`Nummer, rad ${i + 1}`} autoComplete="off" onChange={(e) => andra(r.id, { nummer: e.target.value.replace(/\D/g, "").slice(0, 2) })} onBlur={() => visa(r)} /> : null}
                  {stickas && storlekar.length === 1 ? null : <select className="m-in m-pil !pl-2" value={r.size} aria-label={`Storlek, rad ${i + 1}`} onChange={(e) => andra(r.id, { size: e.target.value })}>
                    <option value="">Storlek</option>
                    {storlekar.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>}
                  <input className="m-in !px-2 text-center" type="number" min={1} max={100} value={r.qty} aria-label={`Antal, rad ${i + 1}`} onChange={(e) => andra(r.id, { qty: Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1))) })} />
                  <button type="button" className="m-lank text-center text-[18px]" aria-label={`Ta bort rad ${i + 1}`} onClick={() => setRader((l) => (synliga.length > 1 ? l.filter((x) => x.id !== r.id) : l.map((x) => (x.id === r.id ? tom(p, text) : x))))}>
                    ×
                  </button>
                </div>
                {r.fel ? <span className="m-fel text-[12.5px]">{r.fel}</span> : null}
              </li>
            ))}
            <li>
              <button type="button" className="m-knapp-tyst m-liten" onClick={() => setRader((l) => [...l, tom(p, text)])}>
                Lägg till rad
              </button>
            </li>
          </ul>
          {bild ? (
            <figure className="grid gap-2">
              <span className="m-bild aspect-square w-full">
                {bildFel ? <span className="m-dam p-4 text-center">Ingen bild</span> : (
                  // eslint-disable-next-line @next/next/no-img-element -- plagget med namnet ritas av servern
                  <img key={bild.url} src={bild.url} alt={`${p.title} med ${bild.vem}`} onError={() => setBildFel(true)} />
                )}
              </span>
              <figcaption className="m-dam text-center">{bild.vem}</figcaption>
            </figure>
          ) : null}
        </div>
        {fel ? (
          <p role="alert" className="m-fel">
            {fel}
          </p>
        ) : null}
        <button type="button" className="m-knapp m-bred" data-lag-klar disabled={vantar} onClick={klar}>
          {provade ? `Kontrollerar ${provade[0]} av ${provade[1]}…` : vantar ? "Kontrollerar…" : "Klar"}
        </button>
      </div>
    </Ruta>
  );
}
