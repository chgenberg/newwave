"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import { Kryss, Punkter, Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import type { Resultat } from "@/lib/forsaljning/inlasning";
import type { Kalla } from "@/lib/forsaljning/kallor";
import type { Inlasning, Ohopparat, Rattat } from "@/lib/forsaljning/lista";
import type { Forslag } from "@/lib/forsaljning/para";
import { type Beloppsval, type Falt, FALT, FALT_NAMN, type Kolumner, KRAVS, type Radfel } from "@/lib/forsaljning/tolka";
import { kr, Pil, tal } from "./delar";

/** Knapparna och rutorna på sidan Inläst data (krav U2 13.3, 13.6). Bara administratören ser sidan. */

const VAG = "/api/v1/craft/oversikt/inlasning";
const felText = (e: unknown) => (e instanceof Error ? e.message : "Det gick inte. Försök igen.");

async function anrop<T>(vag: string, metod: string, kropp?: unknown): Promise<T> {
  const form = kropp instanceof FormData;
  const r = await fetch(`${VAG}${vag}`, { method: metod, ...(kropp === undefined ? {} : form ? { body: kropp } : { body: JSON.stringify(kropp), headers: { "Content-Type": "application/json" } }) });
  const j = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !j) throw new Error(j?.error ?? "Det gick inte. Försök igen.");
  return j;
}

/** Kör något som ändrar, visar felet och läser om sidan. */
function useGor() {
  const router = useRouter();
  const [vantar, setVantar] = useState(false);
  const [fel, setFel] = useState<string | null>(null);
  const gor = async (arbete: () => Promise<unknown>): Promise<boolean> => {
    setVantar(true);
    setFel(null);
    try {
      await arbete();
      router.refresh();
      return true;
    } catch (e) {
      setFel(felText(e));
      return false;
    } finally {
      setVantar(false);
    }
  };
  return { vantar, fel, gor };
}

const Fel = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="m-fel">
      {text}
    </p>
  ) : null;

// ── Filen ───────────────────────────────────────────────────────────────────

type Provsvar = { rubriker: string[]; exempel: string[]; koppling: { kolumner: Kolumner; belopp: Beloppsval }; saknas: Falt[]; resultat: Resultat | null; fel: Radfel[] };

export function LasInFil() {
  const [oppen, setOppen] = useState(false);
  const [last, setLast] = useState(false);
  return (
    <>
      <button type="button" className="m-knapp" onClick={() => setOppen(true)}>
        Läs in fil
      </button>
      <Ruta titel="Läs in försäljning" bred oppen={oppen} onStang={() => setOppen(false)} last={last}>
        <Filen lasa={setLast} klar={() => setOppen(false)} />
      </Ruta>
    </>
  );
}

function Filen({ lasa, klar }: { lasa: (v: boolean) => void; klar: () => void }) {
  const router = useRouter();
  const [fil, setFil] = useState<File | null>(null);
  const [prov, setProv] = useState<Provsvar | null>(null);
  const [vantar, setVantar] = useState(false);
  const [fel, setFel] = useState<string | null>(null);
  const senaste = useRef(0);
  const skicka = async (f: File, koppling: Provsvar["koppling"] | null, spara = false) => {
    const nr = ++senaste.current;
    const form = new FormData();
    form.set("tabell", f);
    if (!spara) form.set("prov", "1");
    if (koppling) form.set("koppling", JSON.stringify(koppling));
    setVantar(true);
    setFel(null);
    if (spara) lasa(true);
    try {
      const svar = await anrop<Provsvar>("", "POST", form);
      if (nr !== senaste.current) return;
      if (spara) {
        lasa(false);
        klar();
        router.refresh();
      } else setProv(svar);
    } catch (e) {
      if (nr === senaste.current) setFel(felText(e));
      lasa(false);
    } finally {
      if (nr === senaste.current) setVantar(false);
    }
  };
  const andra = (koppling: Provsvar["koppling"]) => {
    if (!prov || !fil) return;
    setProv({ ...prov, koppling, saknas: KRAVS.filter((f) => koppling.kolumner[f] === undefined) });
    void skicka(fil, koppling);
  };
  const k = prov?.koppling;
  const r = prov?.resultat;
  const nytt = r ? r.nya + r.uppdaterade : 0;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <label className={`m-knapp-tyst cursor-pointer ${vantar ? "m-vanta" : ""}`}>
          {fil ? "Byt fil" : "Välj fil"}
          <input
            type="file"
            accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setFil(f);
              setProv(null);
              void skicka(f, null);
            }}
            data-inlasning-fil
          />
        </label>
        <span className="m-dam min-w-0 flex-1 truncate">{fil?.name ?? "Excel eller CSV"}</span>
      </div>
      <Fel text={fel} />
      {prov && k ? (
        <>
          <div className="m-kort m-lista">
            {FALT.map((f) => (
              <label key={f} className="m-rad min-h-[56px] grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
                <span className={KRAVS.includes(f) ? "font-semibold" : ""}>{FALT_NAMN[f]}</span>
                <select
                  className={`m-in min-h-[40px] ${prov.saknas.includes(f) ? "!shadow-[inset_0_0_0_2px_var(--m-danger)]" : ""}`}
                  value={k.kolumner[f] ?? ""}
                  disabled={vantar && !prov}
                  onChange={(e) => {
                    const kolumner = { ...k.kolumner };
                    if (e.target.value === "") delete kolumner[f];
                    else kolumner[f] = Number(e.target.value);
                    andra({ ...k, kolumner });
                  }}
                >
                  <option value="">{KRAVS.includes(f) ? "Välj kolumn" : "–"}</option>
                  {prov.rubriker.map((h, i) =>
                    h || prov.exempel[i] ? (
                      <option key={i} value={i}>
                        {h || `Kolumn ${i + 1}`}
                        {prov.exempel[i] ? ` (${prov.exempel[i]})` : ""}
                      </option>
                    ) : null,
                  )}
                </select>
              </label>
            ))}
          </div>
          {k.kolumner.belopp !== undefined ? (
            <div className="flex flex-wrap gap-3">
              <Tva val={[["rad", "Per rad"], ["styck", "Per styck"]]} valt={k.belopp.per} satt={(v) => andra({ ...k, belopp: { ...k.belopp, per: v as Beloppsval["per"] } })} namn="Beloppet gäller" />
              <Tva val={[["utan", "Exkl. moms"], ["med", "Inkl. moms"]]} valt={k.belopp.moms ? "med" : "utan"} satt={(v) => andra({ ...k, belopp: { ...k.belopp, moms: v === "med" } })} namn="Moms" />
            </div>
          ) : null}
          {r && !prov.saknas.length ? (
            <div className={`m-kort px-5 py-1 ${vantar ? "m-vanta" : ""}`} role="status">
              <dl className="m-uppgifter [&>div:first-child]:border-t-0">
                <Uppgift namn="Rader" varde={`${tal(r.rader)}${r.fran ? `, ${r.fran} – ${r.till}` : ""}`} />
                {k.kolumner.belopp !== undefined ? <Uppgift namn="Belopp exkl. moms" varde={kr(r.belopp)} /> : null}
                <Uppgift namn="Nya" varde={tal(r.nya)} />
                {r.uppdaterade ? <Uppgift namn="Ersätter äldre" varde={tal(r.uppdaterade)} /> : null}
                {r.oforandrade ? <Uppgift namn="Redan inlästa" varde={tal(r.oforandrade)} /> : null}
                {r.redan ? <Uppgift namn="Ordern finns i Next Wave" varde={`${tal(r.redan)}, räknas inte igen`} /> : null}
                {r.utanKlubb ? <Uppgift namn="Utan klubb" varde={`${tal(r.utanKlubb)}, paras ihop efteråt`} /> : null}
                {r.utanArtikel ? <Uppgift namn="Okänd artikel" varde={`${tal(r.utanArtikel)}, paras ihop efteråt`} /> : null}
                {r.avvisade ? <Uppgift namn="Går inte att läsa" varde={tal(r.avvisade)} fel /> : null}
              </dl>
              {prov.fel.length ? <Felen fel={prov.fel} antal={r.avvisade} /> : null}
            </div>
          ) : null}
          <button type="button" className="m-knapp m-bred" disabled={vantar || !nytt || Boolean(prov.saknas.length)} onClick={() => fil && void skicka(fil, k, true)}>
            {vantar ? "Läser…" : nytt ? `Läs in ${tal(nytt)} ${nytt === 1 ? "rad" : "rader"}` : r?.oforandrade ? "Allt är redan inläst" : "Läs in"}
          </button>
        </>
      ) : null}
    </div>
  );
}

const Uppgift = ({ namn, varde, fel }: { namn: string; varde: string; fel?: boolean }) => (
  <div>
    <dt>{namn}</dt>
    <dd className={fel ? "font-semibold text-[var(--m-danger)]" : ""}>{varde}</dd>
  </div>
);

function Felen({ fel, antal }: { fel: Radfel[]; antal: number }) {
  return (
    <details className="border-t border-[var(--m-line)] py-3 text-[14px]">
      <summary className="m-lank cursor-pointer">Visa raderna</summary>
      <ul className="mt-3 grid max-h-[30vh] gap-1.5 overflow-y-auto">
        {fel.map((f, i) => (
          <li key={i} className="[overflow-wrap:anywhere]">
            <span className="m-dam tabular-nums">Rad {tal(f.rad)}:</span> {f.text}
          </li>
        ))}
        {antal > fel.length ? <li className="m-dam">Och {tal(antal - fel.length)} till.</li> : null}
      </ul>
    </details>
  );
}

function Tva({ namn, val, valt, satt }: { namn: string; val: [string, string][]; valt: string; satt: (v: string) => void }) {
  return (
    <div className="m-filter" role="group" aria-label={namn}>
      {val.map(([v, t]) => (
        <button key={v} type="button" aria-pressed={v === valt} onClick={() => satt(v)}>
          {t}
        </button>
      ))}
    </div>
  );
}

// ── Ihopparningen ───────────────────────────────────────────────────────────

/** En klubb eller artikel som inte gick att para ihop: det troligaste förslaget på ett klick, och resten i rutan. */
export function OhopparadRad({ o, belopp }: { o: Ohopparat; belopp: boolean }) {
  const { vantar, fel, gor } = useGor();
  const par = (val: "par" | "egen" | "hoppa", mal?: string) => gor(() => anrop("/par", "POST", { typ: o.typ, nyckel: o.nyckel, val, mal }));
  const f = o.forslag.find((x) => x.troligt);
  return (
    <li className={`m-rad grid-cols-[minmax(0,1fr)] gap-y-2 py-3 md:grid-cols-[minmax(0,1fr)_auto] ${vantar ? "m-vanta" : ""}`}>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{o.text}</span>
        <span className="m-dam block truncate">{[o.under, `${tal(o.rader)} ${o.rader === 1 ? "rad" : "rader"}`, belopp && o.belopp ? kr(o.belopp) : ""].filter(Boolean).join(" · ")}</span>
        <Fel text={fel} />
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        {f ? (
          <button type="button" className="m-knapp-tyst m-liten max-w-full" disabled={vantar} title={f.under} onClick={() => void par("par", f.id)}>
            <span className="truncate">Samma som {f.namn}</span>
          </button>
        ) : null}
        <Ruta titel={o.text} knapp={{ label: "Välj", className: "m-knapp-tyst m-liten", disabled: vantar }}>
          <ValjMal typ={o.typ} forslag={o.forslag} valj={par} />
        </Ruta>
      </span>
    </li>
  );
}

function ValjMal({ typ, forslag, valj }: { typ: "klubb" | "artikel"; forslag: Forslag[]; valj: (val: "par" | "egen" | "hoppa", mal?: string) => Promise<boolean> }) {
  const stang = useStangRuta();
  const [q, setQ] = useState("");
  const [traffar, setTraffar] = useState<{ q: string; lista: Forslag[] } | null>(null);
  const [vantar, setVantar] = useState(false);
  const t = q.trim();
  useEffect(() => {
    if (t.length < 2) return;
    let galler = true;
    const id = setTimeout(async () => {
      const lista = await anrop<{ traffar: Forslag[] }>(`/par?${new URLSearchParams({ typ, q: t })}`, "GET").then((r) => r.traffar, () => []);
      if (galler) setTraffar({ q: t, lista });
    }, 200);
    return () => {
      galler = false;
      clearTimeout(id);
    };
  }, [t, typ]);
  const satt = async (val: "par" | "egen" | "hoppa", mal?: string) => {
    setVantar(true);
    if (await valj(val, mal)) stang();
    else setVantar(false);
  };
  const lista = t.length >= 2 ? (traffar?.lista ?? []) : forslag;
  return (
    <div className="grid gap-4">
      <SearchBox mall value={q} onChange={setQ} placeholder={typ === "klubb" ? "Sök klubb" : "Sök namn eller artikelnummer"} />
      <ul className="m-kort m-lista max-h-[46vh] overflow-y-auto">
        {lista.map((f) => (
          <li key={f.id}>
            <button type="button" disabled={vantar} onClick={() => void satt("par", f.id)} className="m-rad m-rad-klick w-full grid-cols-[minmax(0,1fr)_36px] text-left">
              <span className="min-w-0">
                <span className="block truncate font-semibold">{f.namn}</span>
                <span className="m-dam block truncate">{f.under}</span>
              </span>
              <span className="m-rund">
                <Pil />
              </span>
            </button>
          </li>
        ))}
        {!lista.length ? <li className="m-tomt">{t.length < 2 ? "Sök fram rätt." : traffar?.q === t ? "Inget hittades." : "Söker…"}</li> : null}
      </ul>
      {typ === "artikel" ? (
        <button type="button" className="m-knapp-tyst m-bred" disabled={vantar} onClick={() => void satt("egen")}>
          Behåll namnet
        </button>
      ) : null}
      <button type="button" className="m-knapp-tyst m-bred" disabled={vantar} onClick={() => void satt("hoppa")}>
        Räkna inte raderna
      </button>
    </div>
  );
}

/** Letar på nytt efter klubbar och artiklar som lagts till sedan filen lästes in. */
export function ParaOm() {
  const { vantar, fel, gor } = useGor();
  const [svar, setSvar] = useState<number | null>(null);
  return (
    <span className="flex items-center gap-3">
      {fel ? <span className="m-fel">{fel}</span> : svar !== null ? <span className="m-dam">{svar ? `${tal(svar)} parades ihop` : "Inget nytt"}</span> : null}
      <button type="button" className="m-knapp-tyst m-liten" disabled={vantar} onClick={() => void gor(async () => setSvar((await anrop<{ rader: number }>("/par", "POST", { om: true })).rader))}>
        {vantar ? "Letar…" : "Leta igen"}
      </button>
    </span>
  );
}

const VAL: Record<Rattat["val"], string> = { par: "", egen: "Behåller namnet", hoppa: "Räknas inte" };

/** Det som rättats, och krysset som tar bort valet. */
export function Rattade({ rader }: { rader: Rattat[] }) {
  const { vantar, fel, gor } = useGor();
  return (
    <Ruta titel="Rättat" knapp={{ label: `Rättat ${tal(rader.length)}`, className: "m-knapp-tyst" }}>
      <Fel text={fel} />
      <ul className="m-kort m-lista">
        {rader.map((r) => (
          <li key={`${r.typ}|${r.nyckel}`} className="m-rad grid-cols-[minmax(0,1fr)_36px]">
            <span className="min-w-0">
              <span className="block truncate font-semibold">{r.text}</span>
              <span className="m-dam block truncate">{r.val === "par" ? r.mal : VAL[r.val]}</span>
            </span>
            <button type="button" className="m-rund m-kryss" disabled={vantar} aria-label={`Ta bort valet för ${r.text}`} onClick={() => void gor(() => anrop("/par", "POST", { typ: r.typ, nyckel: r.nyckel, val: null }))}>
              <Kryss />
            </button>
          </li>
        ))}
      </ul>
    </Ruta>
  );
}

// ── Inläsningarna och systemen ──────────────────────────────────────────────

/** En inläsning i rutan: vad den gav, felen, och ångra. */
export function InlasningRuta({ i, belopp }: { i: Inlasning; belopp: boolean }) {
  const { vantar, fel, gor } = useGor();
  const [fraga, setFraga] = useState(false);
  const r = i.resultat;
  return (
    <Ruta titel={i.namn} knapp={{ label: <Punkter />, className: "m-rund", aria: `Visa ${i.namn}` }}>
      <div className="grid gap-5">
        <dl className="m-uppgifter">
          {i.av ? <Uppgift namn="Inläst av" varde={i.av} /> : null}
          <Uppgift namn="Rader" varde={`${tal(r.rader ?? 0)}${r.fran ? `, ${r.fran} – ${r.till}` : ""}`} />
          {belopp && r.belopp ? <Uppgift namn="Belopp exkl. moms" varde={kr(r.belopp)} /> : null}
          <Uppgift namn="Nya" varde={tal(r.nya ?? 0)} />
          <Uppgift namn="Ersatte äldre" varde={tal(r.uppdaterade ?? 0)} />
          <Uppgift namn="Redan inlästa" varde={tal(r.oforandrade ?? 0)} />
          {r.borttagna ? <Uppgift namn="Borttagna ur ordern" varde={tal(r.borttagna)} /> : null}
          {r.redan ? <Uppgift namn="Ordern finns i Next Wave" varde={tal(r.redan)} /> : null}
          {r.avvisade ? <Uppgift namn="Gick inte att läsa" varde={tal(r.avvisade)} fel /> : null}
        </dl>
        {i.fel.length ? <Felen fel={i.fel} antal={r.avvisade ?? i.fel.length} /> : null}
        <Fel text={fel} />
        {i.angradAt ? null : fraga ? (
          <div className="grid gap-3">
            <p className="text-[14.5px]">Raderna tas bort ur siffrorna. Det de ersatte gäller igen.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="m-knapp-tyst m-fara" disabled={vantar} onClick={() => void gor(() => anrop(`/${i.id}`, "DELETE"))}>
                {vantar ? "Ångrar…" : "Ångra inläsningen"}
              </button>
              <button type="button" className="m-knapp-tyst" disabled={vantar} onClick={() => setFraga(false)}>
                Behåll
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="m-knapp-tyst m-fara justify-self-start" onClick={() => setFraga(true)}>
            Ångra
          </button>
        )}
      </div>
    </Ruta>
  );
}

function Nyckel({ nyckel }: { nyckel: string }) {
  const [kopierad, setKopierad] = useState(false);
  return (
    <div className="grid gap-3 rounded-[var(--m-r-sm)] bg-[var(--m-gul-bg)] px-4 py-3.5" role="status">
      <p className="text-[13.5px] font-semibold text-[var(--m-gul)]">Spara nyckeln nu. Den visas bara en gång.</p>
      <p className="font-[family-name:var(--m-mono)] text-[12.5px] [overflow-wrap:anywhere]" data-nyckel>
        {nyckel}
      </p>
      <button type="button" className="m-knapp-tyst m-liten justify-self-start" onClick={() => void navigator.clipboard.writeText(nyckel).then(() => setKopierad(true), () => {})}>
        {kopierad ? "Kopierad" : "Kopiera"}
      </button>
    </div>
  );
}

export function NyttSystem() {
  const { vantar, fel, gor } = useGor();
  const [nyckel, setNyckel] = useState<string | null>(null);
  const [oppen, setOppen] = useState(false);
  const stang = () => {
    setOppen(false);
    setNyckel(null);
  };
  return (
    <>
      <button type="button" className="m-knapp-tyst" onClick={() => setOppen(true)}>
        Anslut system
      </button>
      <Ruta titel="Anslut system" oppen={oppen} onStang={stang} last={vantar}>
        {nyckel ? (
          <div className="grid gap-5">
            <Nyckel nyckel={nyckel} />
            <p className="text-[14.5px] [overflow-wrap:anywhere]">
              Raderna skickas till <span className="font-[family-name:var(--m-mono)] text-[13px]">POST /api/v1/forsaljning</span>.{" "}
              <a href="/api/v1/forsaljning/openapi" className="m-lank" target="_blank" rel="noreferrer">
                Beskrivning
              </a>
            </p>
            <button type="button" className="m-knapp m-bred" onClick={stang}>
              Klar
            </button>
          </div>
        ) : (
          <form
            className="grid gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              const namn = String(new FormData(e.currentTarget).get("namn") ?? "");
              void gor(async () => setNyckel((await anrop<{ nyckel: string }>("/kallor", "POST", { namn })).nyckel));
            }}
          >
            <div className="m-falt">
              <label htmlFor="system-namn">Namn</label>
              <input id="system-namn" name="namn" required maxLength={80} autoComplete="off" />
            </div>
            <button type="submit" className="m-knapp m-bred" disabled={vantar}>
              {vantar ? "Sparar…" : "Skapa nyckel"}
            </button>
            <Fel text={fel} />
          </form>
        )}
      </Ruta>
    </>
  );
}

export function SystemRad({ k, senast }: { k: Kalla; senast: string }) {
  const { vantar, fel, gor } = useGor();
  const [nyckel, setNyckel] = useState<string | null>(null);
  return (
    <li className="m-rad grid-cols-[minmax(0,1fr)_auto_36px]">
      <span className="min-w-0">
        <span className="block truncate font-semibold">{k.namn}</span>
        <span className="m-dam block truncate">
          {senast} · nyckel …{k.nyckelSlut}
        </span>
      </span>
      {k.aktiv ? <span /> : <span className="m-marke m-gra">Av</span>}
      <Ruta titel={k.namn} knapp={{ label: <Punkter />, className: "m-rund", aria: `Inställningar för ${k.namn}` }}>
        <div className="grid gap-5">
          <label className="flex items-center justify-between gap-4 text-[14.5px] font-semibold">
            Påslaget
            <button type="button" role="switch" aria-checked={k.aktiv} aria-label="Påslaget" className="m-brytare" disabled={vantar} onClick={() => void gor(() => anrop(`/kallor/${k.id}`, "PATCH", { aktiv: !k.aktiv }))} />
          </label>
          {nyckel ? (
            <Nyckel nyckel={nyckel} />
          ) : (
            <button type="button" className="m-knapp-tyst justify-self-start" disabled={vantar} onClick={() => void gor(async () => setNyckel((await anrop<{ nyckel: string }>(`/kallor/${k.id}`, "PATCH", { nyNyckel: true })).nyckel))}>
              Ny nyckel
            </button>
          )}
          <a href="/api/v1/forsaljning/openapi" className="m-lank" target="_blank" rel="noreferrer">
            Beskrivning
          </a>
          <Fel text={fel} />
        </div>
      </Ruta>
    </li>
  );
}
