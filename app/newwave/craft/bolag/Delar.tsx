"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { KlubbValjare } from "@/components/konto/KlubbValjare";
import { Ruta, useStangRuta } from "@/components/newwave/mall/Ruta";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import type { KlubbTraff } from "@/lib/konto/klubbsok";
import { type BolagSvar, sparaKanal, sparaKlubbar, sparaProdukter } from "./actions";

const antalText = (n: number) => n.toLocaleString("sv-SE");

function KlubbForm({ valda }: { valda: KlubbTraff[] }) {
  const router = useRouter();
  const stang = useStangRuta();
  const [val, setVal] = useState(valda);
  const [fel, setFel] = useState<string | null>(null);
  const [vantar, start] = useTransition();
  const spara = (p: Parameters<typeof sparaKlubbar>[0]) =>
    start(async () => {
      const r = await sparaKlubbar(p);
      if (r && "fel" in r) return setFel(r.fel);
      stang();
      router.refresh();
    });
  return (
    <div className="grid gap-5">
      <KlubbValjare valda={valda} hela onAndra={(_n, v) => { setFel(null); setVal(v); }} />
      {fel ? (
        <p role="alert" className="m-fel">
          {fel}
        </p>
      ) : null}
      <div className="grid gap-2">
        <button type="button" className="m-knapp m-bred" disabled={vantar || !val.length} onClick={() => spara({ klubbar: val.map((k) => k.id) })}>
          {vantar ? "Sparar…" : val.length ? `Bara ${val.length === 1 ? "den valda klubben" : `de ${antalText(val.length)} valda`}` : "Välj klubbar"}
        </button>
        {valda.length ? (
          <button type="button" className="m-knapp-tyst m-bred" disabled={vantar} onClick={() => spara({ alla: true })}>
            Alla klubbar i registret
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Klubbarna bolaget arbetar med: alla i registret, eller ett urval. */
export function BolagetsKlubbar({ valda, iRegistret }: { valda: KlubbTraff[]; iRegistret: number }) {
  return (
    <Kort
      rubrik="Klubbar"
      slut={
        <Ruta knapp={{ label: "Välj klubbar", className: "m-knapp-tyst m-liten" }} titel="Bolagets klubbar" bred>
          <KlubbForm key={valda.map((k) => k.id).join()} valda={valda} />
        </Ruta>
      }
    >
      <p className="m-rad grid-cols-[minmax(0,1fr)_auto]">
        <span className="min-w-0 truncate font-semibold">{valda.length ? valda.slice(0, 6).map((k) => k.namn).join(", ") + (valda.length > 6 ? ` och ${antalText(valda.length - 6)} till` : "") : "Alla klubbar i registret"}</span>
        <span className="m-dam">{antalText(valda.length || iRegistret)}</span>
      </p>
    </Kort>
  );
}

/** Produkterna som går att välja i klubbkollektionen, shopparna och säsongerna. */
export function BolagetsProdukter({ rader }: { rader: { sku: string; namn: string; foto?: string; valbar: boolean }[] }) {
  const router = useRouter();
  const fran = new Set(rader.filter((r) => r.valbar).map((r) => r.sku));
  const [pa, setPa] = useState(fran);
  const [svar, setSvar] = useState<BolagSvar>(null);
  const [vantar, start] = useTransition();
  const andrat = rader.some((r) => pa.has(r.sku) !== fran.has(r.sku));
  return (
    <Kort rubrik="Valbara produkter" slut={<span className="m-dam">{pa.size === rader.length ? "Alla" : `${pa.size} av ${rader.length}`}</span>}>
      <ul className="sm:grid sm:grid-cols-2">
        {rader.map((r) => (
          <li key={r.sku}>
            <label className="m-rad m-rad-klick grid-cols-[20px_48px_minmax(0,1fr)]">
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0 accent-[var(--m-ink)]"
                checked={pa.has(r.sku)}
                onChange={(e) => {
                  setSvar(null);
                  setPa((v) => (e.target.checked ? new Set([...v, r.sku]) : new Set([...v].filter((x) => x !== r.sku))));
                }}
              />
              <span className="m-bild h-12 w-12">
                {/* eslint-disable-next-line @next/next/no-img-element -- produktfoto */}
                {r.foto ? <img src={r.foto} alt="" loading="lazy" /> : null}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{r.namn}</span>
                <span className="m-dam font-[family-name:var(--m-mono)] text-[12px]">{r.sku}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {andrat || svar ? (
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--m-line)] px-6 py-4">
          {svar && "fel" in svar ? (
            <p role="alert" className="m-fel mr-auto">
              {svar.fel}
            </p>
          ) : svar && !andrat ? (
            <p role="status" className="m-dam mr-auto">
              Sparat.
            </p>
          ) : null}
          <button
            type="button"
            className="m-knapp"
            disabled={vantar || !andrat || !pa.size}
            onClick={() =>
              start(async () => {
                setSvar(await sparaProdukter(rader.map((r) => r.sku), [...pa]));
                router.refresh();
              })
            }
          >
            {vantar ? "Sparar…" : "Spara"}
          </button>
        </div>
      ) : null}
    </Kort>
  );
}

/** Vart bolaget publicerar. En brytare sparas direkt. */
export function BolagetsPublicering({ rader }: { rader: { kanal: string; namn: string; pa: boolean }[] }) {
  const router = useRouter();
  const [lage, setLage] = useState(() => new Map(rader.map((r) => [r.kanal, r.pa])));
  const [fel, setFel] = useState<string | null>(null);
  const [vantar, start] = useTransition();
  const satt = (kanal: string, pa: boolean) => {
    setFel(null);
    setLage((m) => new Map(m).set(kanal, pa));
    start(async () => {
      const r = await sparaKanal(kanal, pa).catch(() => ({ fel: "Det gick inte just nu. Försök igen." }));
      if (r && "fel" in r) {
        setFel(r.fel);
        setLage((m) => new Map(m).set(kanal, !pa));
      } else router.refresh();
    });
  };
  return (
    <Kort rubrik="Publicerar till">
      <ul>
        {rader.map((r) => (
          <li key={r.kanal} className="m-rad grid-cols-[minmax(0,1fr)_auto]">
            <span id={`kanal-${r.kanal}`} className="min-w-0 truncate font-semibold">
              {r.namn}
            </span>
            <button type="button" role="switch" aria-checked={lage.get(r.kanal) ?? r.pa} aria-labelledby={`kanal-${r.kanal}`} className="m-brytare" disabled={vantar} onClick={() => satt(r.kanal, !(lage.get(r.kanal) ?? r.pa))} />
          </li>
        ))}
      </ul>
      {fel ? (
        <p role="alert" className="m-fel px-6 pb-4">
          {fel}
        </p>
      ) : null}
    </Kort>
  );
}
