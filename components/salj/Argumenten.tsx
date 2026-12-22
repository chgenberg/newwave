"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SearchBox } from "@/components/newwave/craft/SearchBox";
import { sok } from "@/components/newwave/mall/grupper";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { Argument, ArgumentRad } from "@/lib/salj/argument";
import type { Uppgifter } from "@/lib/salj/uppgifter";
import { sparaArgumenten, sparaUppgifterna, utkastTillArgument } from "./actions";

const rader = (t: string) => t.split("\n").map((r) => r.trim()).filter(Boolean);

/** Säljargumenten per kollektion och produkt: skrivs en gång och följer med i allt säljmaterial. */
export function Argumenten({ rader: alla, max, tecken }: { rader: ArgumentRad[]; max: number; tecken: number }) {
  const [q, setQ] = useState("");
  const [vald, setVald] = useState<ArgumentRad | null>(null);
  const traffar = sok(alla, q, (r) => [r.namn, r.ref]);
  return (
    <>
      <div className="m-verktyg">
        <SearchBox mall value={q} onChange={setQ} placeholder={`Sök bland ${alla.length}`} />
      </div>
      {(["kollektion", "produkt"] as const).map((slag) => {
        const lista = traffar.filter((r) => r.slag === slag);
        return lista.length ? (
          <section key={slag} className="m-kort m-lista">
            <div className="m-list-huvud">
              <h2 className="m-rubrik2">{slag === "kollektion" ? "Kollektioner" : "Produkter"}</h2>
            </div>
            <ul>
              {lista.map((r) => (
                <li key={r.ref}>
                  <button type="button" onClick={() => setVald(r)} className="m-rad m-rad-klick w-full grid-cols-[minmax(0,1fr)_auto] text-left">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{r.namn}</span>
                      <span className="m-dam block truncate">{r.argument.sv[0] ?? r.argument.de[0] ?? `${r.antal} ${r.antal === 1 ? "klubb" : "klubbar"}`}</span>
                    </span>
                    <span className={`m-marke ${r.argument.sv.length ? "m-gron" : "m-gra"}`}>{r.argument.sv.length || "Saknas"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
      {!traffar.length ? <p className="m-kort m-tomt border-t-0">{alla.length ? "Inget matchar." : "Inga publicerade produkter än."}</p> : null}
      {vald ? <Skriv key={`${vald.slag}:${vald.ref}`} rad={vald} max={max} tecken={tecken} stang={() => setVald(null)} /> : null}
    </>
  );
}

function Skriv({ rad, max, tecken, stang }: { rad: ArgumentRad; max: number; tecken: number; stang: () => void }) {
  const router = useRouter();
  const [text, setText] = useState({ sv: rad.argument.sv.join("\n"), de: rad.argument.de.join("\n") });
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  const argument = (): Argument => ({ sv: rader(text.sv), de: rader(text.de) });
  const forManga = argument().sv.length > max || argument().de.length > max || [...argument().sv, ...argument().de].some((r) => r.length > tecken);
  return (
    <Ruta titel={rad.namn} oppen onStang={stang} last={vantar}>
      <div className="grid gap-4">
        {(["sv", "de"] as const).map((s) => (
          <div key={s} className="m-falt">
            <label htmlFor={`sa-${s}`}>{s === "sv" ? "Svenska" : "Tyska"}</label>
            <textarea id={`sa-${s}`} rows={5} value={text[s]} placeholder="Ett argument per rad" onChange={(e) => setText((t) => ({ ...t, [s]: e.target.value }))} />
          </div>
        ))}
        {forManga ? <p className="m-dam">{`Högst ${max} rader, ${tecken} tecken per rad.`}</p> : null}
        {fel ? (
          <p role="alert" className="m-fel">
            {fel}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="m-knapp-tyst"
            disabled={vantar}
            onClick={() =>
              start(async () => {
                setFel("");
                const r = await utkastTillArgument(rad.slag, rad.ref);
                if ("fel" in r) setFel(r.fel);
                else if (!r.argument.sv.length) setFel("Produktunderlaget säger inget att bygga på.");
                // Det som redan är skrivet står kvar; utkastet läggs efter.
                else setText((t) => ({ sv: [...new Set([...rader(t.sv), ...r.argument.sv])].join("\n"), de: [...new Set([...rader(t.de), ...r.argument.de])].join("\n") }));
              })
            }
          >
            Utkast
          </button>
          <button
            type="button"
            className="m-knapp"
            disabled={vantar || forManga}
            onClick={() =>
              start(async () => {
                setFel("");
                const r = await sparaArgumenten(rad.slag, rad.ref, argument());
                if ("fel" in r) return setFel(r.fel);
                router.refresh();
                stang();
              })
            }
          >
            {vantar ? "Vänta…" : "Spara"}
          </button>
        </div>
      </div>
    </Ruta>
  );
}

const FALT: [keyof Uppgifter, string, "text" | "email" | "tel" | "lang"][] = [
  ["kontakt", "Kontakt", "text"],
  ["epost", "E-post", "email"],
  ["telefon", "Telefon", "tel"],
  ["leveranstid", "Leveranstid", "text"],
  ["leveranstidDe", "Leveranstid på tyska", "text"],
  ["villkorDe", "Villkor på tyska", "lang"],
];

/** Kontakten, leveranstiden och de tyska villkoren i allt säljmaterial. */
export function Uppgifterna({ uppgifter }: { uppgifter: Uppgifter }) {
  const router = useRouter();
  const [oppen, setOppen] = useState(false);
  const [u, setU] = useState(uppgifter);
  const [fel, setFel] = useState("");
  const [vantar, start] = useTransition();
  return (
    <>
      <button type="button" className="m-knapp-tyst" onClick={() => setOppen(true)}>
        Uppgifter
      </button>
      <Ruta titel="Uppgifter" oppen={oppen} onStang={() => setOppen(false)} last={vantar}>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setFel("");
              const r = await sparaUppgifterna(u);
              if ("fel" in r) return setFel(r.fel);
              router.refresh();
              setOppen(false);
            });
          }}
        >
          {FALT.map(([falt, namn, typ]) => (
            <div key={falt} className="m-falt">
              <label htmlFor={`su-${falt}`}>{namn}</label>
              {typ === "lang" ? <textarea id={`su-${falt}`} rows={4} value={u[falt]} onChange={(e) => setU({ ...u, [falt]: e.target.value })} /> : <input id={`su-${falt}`} type={typ} value={u[falt]} onChange={(e) => setU({ ...u, [falt]: e.target.value })} />}
            </div>
          ))}
          {fel ? (
            <p role="alert" className="m-fel">
              {fel}
            </p>
          ) : null}
          <button className="m-knapp m-bred" disabled={vantar}>
            {vantar ? "Sparar…" : "Spara"}
          </button>
        </form>
      </Ruta>
    </>
  );
}
