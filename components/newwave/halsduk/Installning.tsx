"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type HalsdukSvar, sparaHalsduken, sparaSparradeOrd } from "@/app/newwave/craft/bolag/halsduk";
import { Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import { Kort } from "@/components/newwave/mall/Sidhuvud";

const Pil = () => (
  <span className="m-rund" aria-hidden>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  </span>
);

const NERE = { fel: "Det gick inte just nu. Försök igen." };

/** Den stickade halsduken för bolaget: av eller på i flödet, och vägen till garnerna och nivåerna. `alltid`: byggflaggan visar den för alla. */
export function BolagetsHalsduk({ pa, alltid, garn }: { pa: boolean; alltid: boolean; garn: string }) {
  const router = useRouter();
  const [lage, setLage] = useState(pa || alltid);
  const [fel, setFel] = useState<string | null>(null);
  const [vantar, start] = useTransition();
  return (
    <Kort rubrik="Stickad halsduk">
      <ul>
        <li className="m-rad grid-cols-[minmax(0,1fr)_auto]">
          <span id="halsduk-flodet" className="min-w-0 font-semibold">
            Stickad halsduk i klubbkollektionen
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={lage}
            aria-labelledby="halsduk-flodet"
            className="m-brytare"
            disabled={vantar || alltid}
            onClick={() => {
              const nytt = !lage;
              setFel(null);
              setLage(nytt);
              start(async () => {
                const r: HalsdukSvar = await sparaHalsduken(nytt).catch(() => NERE);
                if ("fel" in r) {
                  setFel(r.fel);
                  setLage(!nytt);
                } else router.refresh();
              });
            }}
          />
        </li>
        <li>
          <Link href="/newwave/craft/bolag/garn" className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px]">
            <span className="min-w-0">
              <span className="block font-semibold">Garner och nivåer</span>
              <span className="m-dam block truncate">{garn}</span>
            </span>
            <Pil />
          </Link>
        </li>
      </ul>
      {fel ? (
        <p role="alert" className="m-fel px-6 pb-4">
          {fel}
        </p>
      ) : null}
    </Kort>
  );
}

function OrdForm({ ord }: { ord: string[] }) {
  const router = useRouter();
  const stang = useStangRuta();
  const [text, setText] = useState(ord.join("\n"));
  const [fel, setFel] = useState<string | null>(null);
  const [vantar, start] = useTransition();
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await sparaSparradeOrd(text).catch(() => NERE);
          if ("fel" in r) return setFel(r.fel);
          stang();
          router.refresh();
        });
      }}
    >
      <div className="m-falt">
        <label htmlFor="sparrade-ord">Ett ord eller en fras per rad</label>
        <textarea id="sparrade-ord" rows={14} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      </div>
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      <button type="submit" className="m-knapp m-bred" disabled={vantar}>
        {vantar ? "Sparar…" : "Spara"}
      </button>
    </form>
  );
}

/** Orden som inte får stickas eller tryckas i kundens namn och texter. */
export function SparradeOrd({ ord }: { ord: string[] }) {
  return (
    <Kort
      rubrik="Kundens namn och texter"
      slut={
        <Ruta knapp={{ label: ord.length ? "Ändra" : "Lägg in", className: "m-knapp-tyst m-liten", aria: "Ändra de spärrade orden" }} titel="Spärrade ord" bred>
          <OrdForm key={ord.join("\n")} ord={ord} />
        </Ruta>
      }
    >
      <p className="m-rad grid-cols-[minmax(0,1fr)_auto]">
        <span className="font-semibold">Spärrade ord</span>
        <span className="m-dam">{ord.length ? ord.length.toLocaleString("sv-SE") : "Inga"}</span>
      </p>
    </Kort>
  );
}
