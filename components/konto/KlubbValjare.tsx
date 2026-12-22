"use client";

import { useEffect, useState } from "react";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import type { KlubbTraff } from "@/lib/konto/klubbsok";
import { hittaKlubbar } from "./klubbsok";

/**
 * Klubbvalet i en ruta: de valda överst med kryss, och träffarna ur klubbregistret när man söker. Varje vald klubb blir
 * ett dolt fält `klubb` i formuläret den står i. `forslag` visas innan man har sökt.
 */
export function KlubbValjare({ valda, forslag = [], hela, onAndra }: { valda: KlubbTraff[]; forslag?: KlubbTraff[]; hela?: boolean; onAndra?: (antal: number, valda: KlubbTraff[]) => void }) {
  const [val, setVal] = useState(valda);
  const [q, setQ] = useState("");
  const [traffar, setTraffar] = useState<{ q: string; lista: KlubbTraff[] }>({ q: "", lista: [] });
  const t = q.trim();
  useEffect(() => {
    if (t.length < 2) return;
    let galler = true;
    const id = setTimeout(async () => {
      const lista = await hittaKlubbar(t, hela).catch(() => []);
      if (galler) setTraffar({ q: t, lista });
    }, 200);
    return () => {
      galler = false;
      clearTimeout(id);
    };
  }, [t, hela]);
  const satt = (k: KlubbTraff, pa: boolean) => {
    const ny = pa ? [...val, k] : val.filter((x) => x.id !== k.id);
    setVal(ny);
    onAndra?.(ny.length, ny);
  };
  const ids = new Set(val.map((k) => k.id));
  const soker = t.length >= 2;
  const under = (soker ? traffar.lista : forslag).filter((k) => !ids.has(k.id));
  const rad = (k: KlubbTraff, vald: boolean) => (
    <li key={k.id}>
      <label className="m-rad m-rad-klick min-h-[48px] grid-cols-[20px_minmax(0,1fr)_auto]">
        <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--m-ink)]" checked={vald} onChange={(e) => satt(k, e.target.checked)} />
        <span className="truncate">{k.namn}</span>
        <span className="m-dam truncate">{k.ort}</span>
      </label>
    </li>
  );
  return (
    <div className="grid gap-3">
      {val.map((k) => (
        <input key={k.id} type="hidden" name="klubb" value={k.id} />
      ))}
      <SearchBox mall value={q} onChange={setQ} placeholder="Sök klubb eller ort" />
      <ul className="m-kort m-lista max-h-[44vh] overflow-y-auto">
        {val.map((k) => rad(k, true))}
        {under.map((k) => rad(k, false))}
        {!val.length && !under.length ? <li className="m-tomt">{!soker ? "Sök fram en klubb." : traffar.q === t ? "Ingen klubb hittades." : "Söker…"}</li> : null}
      </ul>
    </div>
  );
}
