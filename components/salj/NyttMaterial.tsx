"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { Butik, ValbarKlubb } from "@/lib/salj/dokument";
import { skapa } from "./actions";

type Slag = "blad" | "katalog" | "presentation";
const SLAG: [Slag, string][] = [
  ["blad", "Säljblad"],
  ["katalog", "Katalog"],
  ["presentation", "Presentation"],
];
/** Så många klubbar visas innan man söker, och så många ryms i ett material. */
const VISAS = 40;
const MAX = 60;

/** Nytt säljmaterial: vad det ska bli, klubbarna, kollektionerna och priserna. Resten ändras på materialets egen sida. */
export function NyttMaterial({ klubbar, butiker, priser, bas, forval }: { klubbar: ValbarKlubb[]; butiker: Butik[]; priser: boolean; bas: string; forval?: string }) {
  const router = useRouter();
  const [oppen, setOppen] = useState(Boolean(forval));
  const [valda, setValda] = useState<string[]>(() => (forval && klubbar.some((k) => k.id === forval) ? [forval] : klubbar.length === 1 ? [klubbar[0].id] : []));
  const [slaget, setSlag] = useState<Slag>("blad");
  const [koll, setKoll] = useState<string[]>([]);
  const [pris, setPris] = useState("butik");
  const [q, setQ] = useState("");
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  // Ett säljblad gäller en klubb: med flera blir det en katalog.
  const slag: Slag = valda.length > 1 && slaget === "blad" ? "katalog" : slaget;
  const kollektioner = [...new Map(klubbar.filter((k) => valda.includes(k.id)).flatMap((k) => k.kollektioner.map((c) => [c.id, c.namn] as const)))];
  const med = koll.filter((id) => kollektioner.some(([k]) => k === id));
  /** Butiken vars alla klubbar är valda, och inga andra. */
  const butik = butiker.find((b) => b.klubbar.length === valda.length && b.klubbar.every((k) => valda.includes(k)));
  const traffar = klubbar.filter((k) => k.namn.toLocaleLowerCase("sv-SE").includes(q.trim().toLocaleLowerCase("sv-SE")));
  const syns = [...traffar.filter((k) => valda.includes(k.id)), ...traffar.filter((k) => !valda.includes(k.id))].slice(0, VISAS);
  return (
    <>
      <button type="button" className="m-knapp" disabled={!klubbar.length} onClick={() => setOppen(true)}>
        Nytt säljmaterial
      </button>
      <Ruta titel="Nytt säljmaterial" oppen={oppen} onStang={() => setOppen(false)} last={vantar}>
        <div className="grid gap-6">
          <div className="m-filter justify-self-start" role="group" aria-label="Typ">
            {SLAG.map(([id, namn]) => (
              <button key={id} type="button" aria-pressed={slag === id} disabled={id === "blad" && valda.length > 1} className="disabled:opacity-40" onClick={() => setSlag(id)}>
                {namn}
              </button>
            ))}
          </div>
          <div className="m-falt min-w-0" role="group" aria-label="Klubbar">
            <span className="m-falt-namn">Klubbar{valda.length > 1 ? ` (${valda.length})` : ""}</span>
            {butiker.length ? (
              <select aria-label="Butik" value={butik?.id ?? ""} onChange={(e) => setValda(butiker.find((b) => b.id === e.target.value)?.klubbar ?? [])}>
                <option value="">Välj butik</option>
                {butiker.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.namn} ({b.klubbar.length})
                  </option>
                ))}
              </select>
            ) : null}
            {klubbar.length > 8 ? <SearchBox mall value={q} onChange={setQ} placeholder={`Sök bland ${klubbar.length} klubbar`} /> : null}
            <ul className="m-kort max-h-[300px] overflow-y-auto">
              {syns.map((k) => (
                <li key={k.id}>
                  <label className="m-rad m-rad-klick min-h-[48px] grid-cols-[20px_minmax(0,1fr)]">
                    <input type="checkbox" checked={valda.includes(k.id)} onChange={(e) => setValda((v) => (e.target.checked ? [...v, k.id] : v.filter((x) => x !== k.id)))} />
                    <span className="truncate font-semibold">{k.namn}</span>
                  </label>
                </li>
              ))}
              {!syns.length ? <li className="m-tomt border-t-0">Ingen klubb matchar.</li> : null}
            </ul>
            {klubbar.length > 1 && klubbar.length <= MAX ? (
              <button type="button" className="m-knapp-tyst m-liten justify-self-start" onClick={() => setValda((v) => (v.length === klubbar.length ? [] : klubbar.map((k) => k.id)))}>
                {valda.length === klubbar.length ? "Avmarkera alla" : "Välj alla"}
              </button>
            ) : null}
          </div>
          {kollektioner.length > 1 ? (
            <div className="m-falt min-w-0">
              <span className="m-falt-namn">Kollektioner</span>
              <div className="m-val max-h-[168px] overflow-y-auto" role="group" aria-label="Kollektioner">
                <button type="button" aria-pressed={!med.length} onClick={() => setKoll([])}>
                  Alla
                </button>
                {kollektioner.map(([id, namn]) => (
                  <button key={id} type="button" aria-pressed={med.includes(id)} onClick={() => setKoll((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]))}>
                    {namn}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="m-falt">
            <label htmlFor="sm-pris">Priser</label>
            <select id="sm-pris" value={pris} onChange={(e) => setPris(e.target.value)}>
              <option value="butik">Shoppens, inkl. moms</option>
              {priser ? <option value="lista">Prislistans, exkl. moms</option> : null}
              <option value="inga">Inga</option>
            </select>
          </div>
          {valda.length > MAX ? <p className="m-fel">Högst {MAX} klubbar i ett material.</p> : null}
          <button
            type="button"
            className="m-knapp m-bred"
            disabled={vantar || !valda.length || valda.length > MAX}
            onClick={() =>
              start(async () => {
                setFel("");
                const r = await skapa({ slag, titel: butik?.namn ?? "", klubbar: valda, kollektioner: med, pris });
                if ("fel" in r) setFel(r.fel);
                else router.push(`${bas}/${r.id}`);
              })
            }
          >
            {vantar ? "Skapar…" : "Skapa"}
          </button>
          {fel ? (
            <p role="alert" className="m-fel">
              {fel}
            </p>
          ) : null}
        </div>
      </Ruta>
    </>
  );
}
