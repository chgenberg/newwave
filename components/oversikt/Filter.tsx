"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { KALLA_NAMN, KALLOR, type Kalla } from "@/lib/forsaljning/rader";
import { adress, type Filter, filterFraga, FORVAL } from "@/lib/oversikt/filter";
import type { Traff } from "@/lib/oversikt/sok";
import { sokFilter } from "./sokning";

export type Falt = "datum" | "klubb" | "artikel" | "kalla" | "bolag";
type Props = {
  sida: string;
  filter: Filter;
  /** Det som går att välja på sidan. */
  falt: Falt[];
  /** Namnen på det som redan är valt. */
  valdaKlubbar: Traff[];
  valdArtikel?: Traff;
  bolagen: { id: string; namn: string }[];
  bolag: string;
  /** Sidans egna val i adressen (sortering, sökning), som ska stå kvar. */
  andra?: Record<string, string | undefined>;
  maxKlubbar?: number;
  knapp?: string;
  titel?: string;
};

/** Översiktens filter i en ruta: egna datum, klubbar, artikel, källa och bolag. Valet hamnar i adressen. */
export function FilterRuta({ knapp = "Filter", titel = "Filter", ...p }: Props) {
  const [oppen, setOppen] = useState(false);
  return (
    <>
      <button type="button" className="m-knapp-tyst" aria-haspopup="dialog" aria-expanded={oppen} onClick={() => setOppen(true)}>
        {knapp}
      </button>
      <Ruta titel={titel} oppen={oppen} onStang={() => setOppen(false)}>
        <Formular {...p} klar={() => setOppen(false)} />
      </Ruta>
    </>
  );
}

function Formular({ sida, filter, falt, valdaKlubbar, valdArtikel, bolagen, bolag, andra = {}, maxKlubbar = 50, klar }: Omit<Props, "knapp" | "titel"> & { klar: () => void }) {
  const router = useRouter();
  const [klubbar, setKlubbar] = useState(valdaKlubbar);
  const [artikel, setArtikel] = useState<Traff[]>(valdArtikel ? [valdArtikel] : []);
  const [kalla, setKalla] = useState<Kalla | undefined>(filter.kalla);
  const [i, setI] = useState(bolag);
  const visa = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const [fran, till] = [String(f.get("fran") ?? ""), String(f.get("till") ?? "")];
    const egna = falt.includes("datum") && fran && till;
    // Ett annat bolag har andra klubbar och artiklar: de valda följer inte med.
    const sammaBolag = i === bolag;
    const u = filterFraga(
      { ...filter, ...(egna ? { period: "egen" as const, fran, till } : filter.period === "egen" && falt.includes("datum") ? { period: FORVAL, fran: undefined, till: undefined } : {}) },
      { klubb: (sammaBolag && klubbar.map((k) => k.id).join(",")) || undefined, artikel: sammaBolag ? artikel[0]?.id : undefined, kalla, bolag: i === bolagen[0]?.id ? undefined : i },
    );
    for (const [k, v] of Object.entries(andra)) if (v) u.set(k, v);
    klar();
    router.push(adress(sida, u), { scroll: false });
  };
  return (
    <form onSubmit={visa} className="grid gap-6">
      {falt.includes("bolag") && bolagen.length > 1 ? (
        <Val namn="Bolag" val={bolagen.map((b) => [b.id, b.namn])} valt={i} satt={(v) => setI(v ?? bolagen[0].id)} />
      ) : null}
      {falt.includes("datum") ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="m-falt min-w-0">
            <label htmlFor="filter-fran">Från</label>
            <input id="filter-fran" name="fran" type="date" min="2000-01-01" defaultValue={filter.fran} />
          </div>
          <div className="m-falt min-w-0">
            <label htmlFor="filter-till">Till</label>
            <input id="filter-till" name="till" type="date" min="2000-01-01" defaultValue={filter.till} />
          </div>
        </div>
      ) : null}
      {falt.includes("kalla") ? <Val namn="Källa" val={[[undefined, "Alla"], ...KALLOR.map((k): [Kalla, string] => [k, KALLA_NAMN[k]])]} valt={kalla} satt={(v) => setKalla(v as Kalla | undefined)} /> : null}
      {falt.includes("klubb") && i === bolag ? <Valjare namn="Klubbar" vad="klubb" bolag={bolag} valda={klubbar} satt={setKlubbar} max={maxKlubbar} /> : null}
      {falt.includes("artikel") && i === bolag ? <Valjare namn="Artikel" vad="artikel" bolag={bolag} valda={artikel} satt={setArtikel} max={1} /> : null}
      <button type="submit" className="m-knapp m-bred">
        Visa
      </button>
    </form>
  );
}

function Val({ namn, val, valt, satt }: { namn: string; val: [string | undefined, string][]; valt: string | undefined; satt: (v: string | undefined) => void }) {
  return (
    <div className="m-falt" role="group" aria-label={namn}>
      <span className="m-falt-namn">{namn}</span>
      <div className="m-val">
        {val.map(([id, text]) => (
          <button key={id ?? "alla"} type="button" aria-pressed={valt === id} onClick={() => satt(id)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Sök och kryssa i. De valda står överst; listan visar det som finns i bolagets siffror. */
function Valjare({ namn, vad, bolag, valda, satt, max }: { namn: string; vad: "klubb" | "artikel"; bolag: string; valda: Traff[]; satt: (v: Traff[]) => void; max: number }) {
  const [q, setQ] = useState("");
  const [traffar, setTraffar] = useState<{ q: string; lista: Traff[] } | null>(null);
  const t = q.trim();
  useEffect(() => {
    let galler = true;
    const id = setTimeout(async () => {
      const lista = await sokFilter(vad, t, bolag).catch(() => []);
      if (galler) setTraffar({ q: t, lista });
    }, t ? 200 : 0);
    return () => {
      galler = false;
      clearTimeout(id);
    };
  }, [t, vad, bolag]);
  const ids = new Set(valda.map((k) => k.id));
  const fullt = max > 1 && valda.length >= max;
  const rad = (k: Traff, vald: boolean) => (
    <li key={k.id}>
      <label className="m-rad m-rad-klick min-h-[48px] grid-cols-[20px_minmax(0,1fr)_auto]">
        <input
          type="checkbox"
          className="h-4 w-4 shrink-0 accent-[var(--m-ink)]"
          checked={vald}
          disabled={!vald && fullt}
          onChange={(e) => satt(e.target.checked ? (max === 1 ? [k] : [...valda, k]) : valda.filter((x) => x.id !== k.id))}
        />
        <span className="truncate">{k.namn}</span>
        <span className="m-dam truncate">{vad === "artikel" ? k.id : ""}</span>
      </label>
    </li>
  );
  const under = (traffar?.lista ?? []).filter((k) => !ids.has(k.id));
  return (
    <div className="grid gap-2">
      <span className="m-oga-utan">
        {namn}
        {max > 1 && max < 50 ? ` (högst ${max})` : ""}
      </span>
      <SearchBox mall value={q} onChange={setQ} placeholder={vad === "klubb" ? "Sök klubb" : "Sök namn eller artikelnummer"} />
      <ul className="m-kort m-lista max-h-[34vh] overflow-y-auto">
        {valda.map((k) => rad(k, true))}
        {under.map((k) => rad(k, false))}
        {!valda.length && !under.length ? <li className="m-tomt">{traffar?.q === t ? "Inget hittades." : "Söker…"}</li> : null}
      </ul>
    </div>
  );
}
