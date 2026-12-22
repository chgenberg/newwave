"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Kryss, Punkter, Ruta } from "@/components/newwave/mall/Ruta";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import type { KanalLage } from "@/lib/koppling/flode";
import type { Kanal, KanalTyp } from "@/lib/koppling/kanaler";
import { NWG_BUTIKSNAMN } from "@/lib/nwg/mappning";

type Val = { id: string; namn: string };
type Andring = Partial<Pick<Kanal, "namn" | "butikNamn" | "alla" | "aktiv" | "lank" | "designer" | "lankar">> & { butikId?: string };

const TYP: Record<KanalTyp, string> = { newwave: "Butik hos New Wave", flode: "Webbshop" };
const st = (n: number) => n.toLocaleString("sv-SE");
const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

async function anrop<T>(vag: string, metod: string, kropp?: unknown): Promise<T> {
  const r = await fetch(`/api/v1/craft/kanaler${vag}`, { method: metod, headers: { "Content-Type": "application/json" }, body: kropp === undefined ? undefined : JSON.stringify(kropp) });
  const j = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !j) throw new Error(j?.error ?? "Det gick inte. Försök igen.");
  return j;
}

const felText = (e: unknown) => (e instanceof Error ? e.message : "Det gick inte. Försök igen.");

/** Nyckeln visas en gång. Adressen står med, eftersom de alltid behövs ihop. */
export function Nyckel({ nyckel }: { nyckel: string }) {
  const [kopierad, setKopierad] = useState(false);
  return (
    <div className="grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-gul-bg)] px-4 py-3.5" role="status">
      <p className="text-[13.5px] font-semibold text-[var(--m-gul)]">Spara nyckeln nu. Den visas bara en gång.</p>
      <p className="font-[family-name:var(--m-mono)] text-[12.5px] [overflow-wrap:anywhere]" data-nyckel>
        {nyckel}
      </p>
      <button
        type="button"
        className="m-knapp-tyst m-liten justify-self-start"
        onClick={() =>
          void navigator.clipboard
            .writeText(nyckel)
            .then(() => setKopierad(true))
            .catch(() => {})
        }
      >
        {kopierad ? "Kopierad" : "Kopiera"}
      </button>
    </div>
  );
}

export function NyKanal() {
  const router = useRouter();
  const [typ, setTyp] = useState<KanalTyp>("flode");
  const [oppen, setOppen] = useState(false);
  const [vantar, setVantar] = useState(false);
  const [fel, setFel] = useState<string | null>(null);
  const [nyckel, setNyckel] = useState<string | null>(null);
  const stang = () => {
    setOppen(false);
    setNyckel(null);
    setFel(null);
  };
  const skapa = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setVantar(true);
    setFel(null);
    try {
      const r = await anrop<{ nyckel: string | null }>("", "POST", { typ, namn: String(f.get("namn") ?? ""), ...(typ === "newwave" ? { butikId: String(f.get("butik") ?? ""), butikNamn: String(f.get("butiksnamn") ?? "") } : {}), alla: f.get("alla") === "on" });
      router.refresh();
      if (r.nyckel) setNyckel(r.nyckel);
      else stang();
    } catch (x) {
      setFel(felText(x));
    } finally {
      setVantar(false);
    }
  };
  return (
    <>
      <button type="button" className="m-knapp" onClick={() => setOppen(true)}>
        Ny kanal
      </button>
      <Ruta titel="Ny kanal" oppen={oppen} onStang={stang} last={vantar}>
        {nyckel ? (
          <div className="grid gap-5">
            <Nyckel nyckel={nyckel} />
            <button type="button" className="m-knapp m-bred" onClick={stang}>
              Klar
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void skapa(e)} className="grid gap-5">
            <div className="m-filter justify-self-start" role="group" aria-label="Sort">
              {(["flode", "newwave"] as const).map((t) => (
                <button key={t} type="button" aria-pressed={typ === t} onClick={() => setTyp(t)}>
                  {TYP[t]}
                </button>
              ))}
            </div>
            <div className="m-falt">
              <label htmlFor="kanal-namn">Namn</label>
              <input id="kanal-namn" name="namn" required maxLength={80} autoComplete="off" />
            </div>
            {typ === "newwave" ? (
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="m-falt">
                  <label htmlFor="kanal-butik">Butikens id</label>
                  <input id="kanal-butik" name="butik" required maxLength={60} autoComplete="off" spellCheck={false} />
                </div>
                <div className="m-falt">
                  <label htmlFor="kanal-butiksnamn">Butikens namn</label>
                  <input id="kanal-butiksnamn" name="butiksnamn" maxLength={80} autoComplete="off" placeholder={NWG_BUTIKSNAMN} />
                </div>
              </div>
            ) : null}
            <label className="flex items-center gap-3 text-[14.5px]">
              <input type="checkbox" name="alla" defaultChecked />
              Alla kampanjer
            </label>
            <button type="submit" className="m-knapp m-bred" disabled={vantar}>
              {vantar ? "Sparar…" : "Lägg till"}
            </button>
            {fel ? (
              <p role="alert" className="m-fel">
                {fel}
              </p>
            ) : null}
          </form>
        )}
      </Ruta>
    </>
  );
}

/** En kanal i listan: sorten, publiceringen, felen och (för administratören) inställningarna. */
export function KanalKort({ namn, lage, butik, kanal, admin = false, designer = [], klubbar = [] }: { namn: string; lage: KanalLage; butik: string | null; kanal?: Kanal; admin?: boolean; designer?: Val[]; klubbar?: Val[] }) {
  const typ = kanal?.typ ?? "newwave";
  const vilka = !kanal ? "standard" : kanal.alla ? "alla kampanjer" : kanal.designer.length === 1 ? "1 kampanj" : `${kanal.designer.length} kampanjer`;
  return (
    <li className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-2 py-3.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_92px_116px]" data-kanal={kanal?.id ?? "standard"}>
      <span className="min-w-0">
        <span className="flex items-center gap-2">
          <span className="truncate font-semibold">{namn}</span>
          {kanal && !kanal.aktiv ? <span className="m-marke m-gra">Av</span> : null}
        </span>
        <span className="m-dam block truncate">{[TYP[typ], butik, vilka].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="col-start-1 min-w-0 sm:col-start-auto">
        <span className="block tabular-nums">
          {st(lage.publicerade)} av {st(lage.produkter)} publicerade
        </span>
        {typ === "flode" ? <span className="m-dam block truncate">{kanal?.hamtadAt ? `Hämtad ${tid(kanal.hamtadAt)}` : "Inte hämtad än"}</span> : null}
      </span>
      <span className="col-start-1 row-start-3 sm:col-start-auto sm:row-start-auto">
        {lage.fel ? (
          <Ruta knapp={{ label: `${st(lage.fel)} fel`, className: "m-marke m-rod cursor-pointer" }} titel={namn} bred>
            <div className="grid gap-4">
              {lage.problem.map((g) => (
                <Kort key={g.text} rubrik={<span className="text-[14.5px] text-[var(--m-danger)] [overflow-wrap:anywhere]">{g.text}</span>} slut={<span className="m-antal">{st(g.antal)}</span>}>
                  <ul>
                    {g.produkter.map((p) => (
                      <li key={p.id} className="m-rad min-h-[46px] grid-cols-1 text-[14px]">
                        {p.title.includes(p.klubb) ? p.title : `${p.title} · ${p.klubb}`}
                      </li>
                    ))}
                    {g.antal > g.produkter.length ? <li className="m-tomt">Och {st(g.antal - g.produkter.length)} till.</li> : null}
                  </ul>
                </Kort>
              ))}
            </div>
          </Ruta>
        ) : lage.vantar ? (
          <span className="m-marke m-gra">{st(lage.vantar)} väntar</span>
        ) : lage.produkter ? (
          <span className="m-marke m-gron">Klar</span>
        ) : null}
      </span>
      <span className="col-start-2 row-start-1 flex gap-2 justify-self-end sm:col-start-auto sm:row-start-auto">
        {kanal?.typ === "flode" ? (
          <a className="m-knapp-tyst m-liten" href={`/api/v1/craft/kanaler/${kanal.id}/csv`} download title="Shopifys format">
            CSV
          </a>
        ) : null}
        {kanal && admin ? (
          <Ruta knapp={{ label: <Punkter />, className: "m-rund", aria: `Inställningar för ${namn}` }} titel={namn} bred>
            <Installningar kanal={kanal} designer={designer} klubbar={klubbar} />
          </Ruta>
        ) : null}
      </span>
    </li>
  );
}

function Installningar({ kanal, designer, klubbar }: { kanal: Kanal; designer: Val[]; klubbar: Val[] }) {
  const router = useRouter();
  const [namn, setNamn] = useState(kanal.namn);
  const [butik, setButik] = useState(kanal.butikId ?? "");
  const [butiksnamn, setButiksnamn] = useState(kanal.butikNamn ?? "");
  const [aktiv, setAktiv] = useState(kanal.aktiv);
  const [alla, setAlla] = useState(kanal.alla);
  const [valda, setValda] = useState(() => new Set(kanal.designer));
  const [sok, setSok] = useState("");
  const [lank, setLank] = useState(kanal.lank ?? "");
  const [lankar, setLankar] = useState(kanal.lankar);
  const [klubb, setKlubb] = useState("");
  const [egen, setEgen] = useState("");
  const [vantar, setVantar] = useState(false);
  const [besked, setBesked] = useState<{ fel?: string; ok?: string } | null>(null);
  const [nyckel, setNyckel] = useState<string | null>(null);
  const [fraga, setFraga] = useState(false);
  const t = sok.trim().toLowerCase();
  const visade = designer.filter((d) => !t || d.namn.toLowerCase().includes(t) || valda.has(d.id));
  const namnPa = (id: string) => klubbar.find((k) => k.id === id)?.namn ?? id;
  const traff = klubbar.find((k) => k.namn.toLowerCase() === klubb.trim().toLowerCase());

  const gor = async (arbete: () => Promise<string | void>) => {
    setVantar(true);
    setBesked(null);
    try {
      const ok = await arbete();
      setBesked(ok ? { ok } : null);
      router.refresh();
    } catch (e) {
      setBesked({ fel: felText(e) });
    } finally {
      setVantar(false);
    }
  };
  const spara = () =>
    gor(async () => {
      // En adress som står kvar i fälten utan att ha lagts till följer med.
      const alla_lankar = traff && egen.trim() ? { ...lankar, [traff.id]: egen.trim() } : lankar;
      const a: Andring = { namn, aktiv, alla, lank: lank.trim() || null, designer: [...valda], lankar: alla_lankar, ...(kanal.typ === "newwave" ? { butikId: butik, butikNamn: butiksnamn } : {}) };
      const r = await anrop<{ kanal: Kanal; lankar: number }>(`/${kanal.id}`, "PATCH", a);
      setLankar(r.kanal.lankar);
      setKlubb("");
      setEgen("");
      return r.lankar ? `Sparat. ${st(r.lankar)} ${r.lankar === 1 ? "länk" : "länkar"} i materialet ändrades.` : "Sparat.";
    });

  return (
    <form
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void spara();
      }}
    >
      <label className="flex items-center justify-between gap-4 text-[14.5px] font-semibold">
        Påslagen
        <button type="button" role="switch" aria-checked={aktiv} aria-label="Påslagen" className="m-brytare" onClick={() => setAktiv(!aktiv)} />
      </label>
      <div className={`grid gap-5 ${kanal.typ === "newwave" ? "sm:grid-cols-3" : ""}`}>
        <div className="m-falt">
          <label htmlFor={`namn-${kanal.id}`}>Namn</label>
          <input id={`namn-${kanal.id}`} value={namn} maxLength={80} required onChange={(e) => setNamn(e.target.value)} />
        </div>
        {kanal.typ === "newwave" ? (
          <>
            <div className="m-falt">
              <label htmlFor={`butik-${kanal.id}`}>Butikens id</label>
              <input id={`butik-${kanal.id}`} value={butik} maxLength={60} required spellCheck={false} onChange={(e) => setButik(e.target.value)} />
            </div>
            <div className="m-falt">
              <label htmlFor={`butiksnamn-${kanal.id}`}>Butikens namn</label>
              <input id={`butiksnamn-${kanal.id}`} value={butiksnamn} maxLength={80} placeholder={NWG_BUTIKSNAMN} onChange={(e) => setButiksnamn(e.target.value)} />
            </div>
          </>
        ) : null}
      </div>

      <div className="m-falt">
        <span className="m-falt-namn">Kampanjer</span>
        <div>
          <label className="inline-flex items-center gap-3 text-[14.5px]">
            <input type="checkbox" checked={alla} onChange={(e) => setAlla(e.target.checked)} />
            Alla kampanjer
          </label>
        </div>
        {!alla ? (
          <>
            {designer.length > 8 ? (
              <input type="search" value={sok} onChange={(e) => setSok(e.target.value)} placeholder="Sök kampanj" aria-label="Sök kampanj" />
            ) : null}
            <ul className="m-kort m-lista max-h-[32vh] overflow-y-auto">
              {visade.map((d) => (
                <li key={d.id}>
                  <label className="m-rad m-rad-klick min-h-[46px] grid-cols-[20px_minmax(0,1fr)]">
                    <input type="checkbox" checked={valda.has(d.id)} onChange={(e) => setValda((v) => (e.target.checked ? new Set([...v, d.id]) : new Set([...v].filter((x) => x !== d.id))))} />
                    <span className="truncate">{d.namn}</span>
                  </label>
                </li>
              ))}
              {!visade.length ? <li className="m-tomt">Inga kampanjer.</li> : null}
            </ul>
          </>
        ) : null}
      </div>

      <div className="m-falt">
        <label htmlFor={`lank-${kanal.id}`}>Adress till klubbens shop</label>
        <input id={`lank-${kanal.id}`} value={lank} onChange={(e) => setLank(e.target.value)} placeholder="https://shop.exempel.se/{klubb}" inputMode="url" spellCheck={false} />
      </div>
      <details className="grid gap-3" open={Object.keys(kanal.lankar).length > 0}>
        <summary className="m-lank cursor-pointer text-[14px]">Egen adress för en klubb</summary>
        <div className="mt-3 grid gap-3">
          {Object.entries(lankar).map(([id, url]) => (
            <div key={id} className="flex items-center gap-3 text-[14px]">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{namnPa(id)}</span>
                <span className="m-dam block truncate">{url}</span>
              </span>
              <button type="button" className="m-rund m-kryss" aria-label={`Ta bort adressen för ${namnPa(id)}`} onClick={() => setLankar(Object.fromEntries(Object.entries(lankar).filter(([k]) => k !== id)))}>
                <Kryss />
              </button>
            </div>
          ))}
          <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
            <input className="m-in" list={`klubbar-${kanal.id}`} value={klubb} onChange={(e) => setKlubb(e.target.value)} placeholder="Klubb" aria-label="Klubb" />
            <datalist id={`klubbar-${kanal.id}`}>
              {klubbar.map((k) => (
                <option key={k.id} value={k.namn} />
              ))}
            </datalist>
            <input className="m-in" value={egen} onChange={(e) => setEgen(e.target.value)} placeholder="https://" aria-label="Klubbens adress" inputMode="url" spellCheck={false} />
            <button
              type="button"
              className="m-knapp-tyst"
              disabled={!traff || !egen.trim()}
              onClick={() => {
                setLankar({ ...lankar, [traff!.id]: egen.trim() });
                setKlubb("");
                setEgen("");
              }}
            >
              Lägg till
            </button>
          </div>
        </div>
      </details>

      <button type="submit" className="m-knapp m-bred" disabled={vantar}>
        {vantar ? "Sparar…" : "Spara"}
      </button>
      {besked?.fel ? (
        <p role="alert" className="m-fel">
          {besked.fel}
        </p>
      ) : besked?.ok ? (
        <p role="status" className="m-dam">
          {besked.ok}
        </p>
      ) : null}

      {kanal.typ === "flode" ? (
        <div className="grid gap-3">
          <dl className="m-uppgifter text-[13.5px]">
            <div>
              <dt>Produkterna</dt>
              <dd className="[overflow-wrap:anywhere]">GET /api/v1/kanal/produkter</dd>
            </div>
            <div>
              <dt>Besked tillbaka</dt>
              <dd className="[overflow-wrap:anywhere]">POST /api/v1/kanal/status</dd>
            </div>
            <div>
              <dt>Nyckel (x-api-key)</dt>
              <dd>{kanal.nyckelSlut ? `…${kanal.nyckelSlut}` : "–"}</dd>
            </div>
          </dl>
          <a className="m-lank justify-self-start text-[14px]" href="/api/v1/kanal/openapi" target="_blank" rel="noreferrer">
            API-beskrivning
          </a>
          {nyckel ? <Nyckel nyckel={nyckel} /> : null}
          <button
            type="button"
            className="m-knapp-tyst m-liten justify-self-start"
            disabled={vantar}
            onClick={() => {
              if (confirm("Den gamla nyckeln slutar gälla direkt. Fortsätta?")) void gor(async () => setNyckel((await anrop<{ nyckel: string }>(`/${kanal.id}`, "POST")).nyckel));
            }}
          >
            Ny nyckel
          </button>
        </div>
      ) : null}

      <div className="border-t border-[var(--m-line)] pt-5">
        {fraga ? (
          <div className="flex items-center gap-2">
            <button type="button" className="m-knapp m-liten bg-[var(--m-danger)]" disabled={vantar} onClick={() => void gor(async () => void (await anrop(`/${kanal.id}`, "DELETE")))}>
              Ta bort kanalen
            </button>
            <button type="button" className="m-knapp-tyst m-liten" onClick={() => setFraga(false)}>
              Avbryt
            </button>
          </div>
        ) : (
          <button type="button" className="m-knapp-tyst m-liten m-fara" onClick={() => setFraga(true)}>
            Ta bort
          </button>
        )}
      </div>
    </form>
  );
}
