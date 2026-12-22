"use client";

import { useActionState, useState, useTransition } from "react";
import { Nyckel } from "@/components/koppling/Kanaler";
import { Kryss, Ruta } from "@/components/newwave/mall/Ruta";
import type { Historiknyckel } from "@/lib/historik/nycklar";
import { aterkallaNyckel, type NyckelSvar, skapaNyckel } from "./actions";

const dag = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Stockholm" });

/** Läsnycklarna till historik-API:et (docs/historik-api.yaml): skapa, se när de använts och återkalla. */
export function Nycklar({ nycklar, adress }: { nycklar: Historiknyckel[]; adress: string }) {
  const [s, action, pending] = useActionState<NyckelSvar, FormData>(skapaNyckel, null);
  return (
    <Ruta knapp={{ label: "API", className: "m-knapp-tyst" }} titel="Historiken som API">
      <div className="grid gap-6">
        <dl className="m-uppgifter">
          {[
            ["Händelser", "/handelser"],
            ["AI", "/ai"],
          ].map(([namn, varde]) => (
            <div key={namn}>
              <dt>{namn}</dt>
              <dd className="font-[family-name:var(--m-mono)] text-[12.5px]">
                GET {new URL(adress).origin}
                <wbr />
                {new URL(adress).pathname}
                {varde}
              </dd>
            </div>
          ))}
        </dl>
        <a className="m-knapp-tyst m-bred" href="/api/v1/historik/openapi" target="_blank" rel="noreferrer">
          Beskrivningen (OpenAPI)
        </a>
        {s && "nyckel" in s ? <Nyckel key={s.nyckel} nyckel={s.nyckel} /> : null}
        {nycklar.length ? (
          <ul className="m-kort m-lista">
            {nycklar.map((n) => (
              <Rad key={n.id} n={n} />
            ))}
          </ul>
        ) : null}
        <form action={action} className="grid gap-4">
          <div className="m-falt">
            <label htmlFor="nyckel-namn">Ny läsnyckel till</label>
            <input id="nyckel-namn" name="namn" required maxLength={60} autoComplete="off" />
          </div>
          <button type="submit" className="m-knapp m-bred" disabled={pending}>
            {pending ? "Skapar…" : "Skapa nyckel"}
          </button>
          {s && "fel" in s ? (
            <p role="alert" className="m-fel">
              {s.fel}
            </p>
          ) : null}
        </form>
      </div>
    </Ruta>
  );
}

function Rad({ n }: { n: Historiknyckel }) {
  const [vantar, starta] = useTransition();
  const [fel, setFel] = useState("");
  return (
    <li className="m-rad min-h-[60px] grid-cols-[minmax(0,1fr)_36px] py-2">
      <span className="min-w-0">
        <span className="block truncate font-semibold">{n.namn}</span>
        <span className="m-dam block text-[12.5px]">{[`…${n.slut}`, `${n.skapadAv}, ${dag(n.skapadAt)}`, n.anvandAt ? `använd ${dag(n.anvandAt)}` : "inte använd"].join(" · ")}</span>
        {fel ? (
          <span role="alert" className="m-fel block">
            {fel}
          </span>
        ) : null}
      </span>
      <button
        type="button"
        className="m-rund m-kryss"
        aria-label={`Återkalla ${n.namn}`}
        disabled={vantar}
        onClick={() => {
          if (!confirm(`Återkalla ${n.namn}? Nyckeln slutar gälla direkt.`)) return;
          starta(async () => {
            const r = await aterkallaNyckel(n.id);
            setFel("fel" in r ? r.fel : "");
          });
        }}
      >
        <Kryss />
      </button>
    </li>
  );
}
