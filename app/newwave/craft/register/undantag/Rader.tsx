"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { INTE_PUBLICERA, useFar } from "@/components/newwave/Behorighet";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { FargRuta, SmeknamnFalt, TypsnittRuta } from "@/components/newwave/register/Atgard";
import { gorOmKlubben } from "@/components/newwave/register/gorOm";
import { KlubbMarke } from "@/components/newwave/register/KlubbMarke";
import { LAND_NAMN, TYP_NAMN } from "@/lib/register/typer";
import type { Slag, Undantag } from "@/lib/register/undantag";

/** Ett undantag: klubben, vad som saknas, och åtgärden på raden. */
export function UndantagRad({ slag, u }: { slag: Slag; u: Undantag }) {
  return (
    <div className="m-rad grid-cols-[44px_minmax(0,1fr)] sm:grid-cols-[44px_minmax(0,1fr)_auto]" data-undantag={u.id}>
      <span className="m-bild h-11 w-11 shrink-0 p-1.5 shadow-[inset_0_0_0_1px_var(--m-line)]">
        {/* eslint-disable-next-line @next/next/no-img-element -- klubbregistrets egna bilder */}
        {u.logga ? <img src={u.logga} alt="" loading="lazy" /> : <span className="text-[15px] font-extrabold">{u.namn.slice(0, 1)}</span>}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{u.namn}</span>
        <span className="m-dam block [overflow-wrap:anywhere] sm:truncate" title={u.skal}>
          {[u.typ !== "klubb" ? TYP_NAMN[u.typ] : "", u.land !== "SE" ? LAND_NAMN[u.land] : "", u.skal].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="col-start-2 flex items-center justify-self-start sm:col-start-3 sm:justify-self-end">
        <Atgarden slag={slag} u={u} />
      </span>
    </div>
  );
}

function Atgarden({ slag, u }: { slag: Slag; u: Undantag }) {
  const router = useRouter();
  const far = useFar();
  const [klart, setKlart] = useState("");
  const uppdatera = () => router.refresh();
  if (klart) return <span className="m-marke m-gron">{klart}</span>;
  if (slag === "smeknamn") return far.register ? <SmeknamnFalt id={u.id} namn={u.namn} /> : null;
  if (slag === "farger") return far.register ? <FargRuta id={u.id} namn={u.namn} onKlar={uppdatera} /> : null;
  if (slag === "typsnitt") return far.register ? <TypsnittRuta typsnitt={u.typsnitt!} onKlar={() => (setKlart("Klart"), uppdatera())} /> : null;
  if (slag === "andrade") return <GorOm u={u} onKlar={(t) => (setKlart(t), uppdatera())} />;
  if (u.flode)
    return (
      <Link href={u.flode} className="m-knapp-tyst m-liten">
        Öppna i flödet
      </Link>
    );
  if (slag === "marke" && !far.register) return null;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {u.iShoppen ? (
        <Link href={`/newwave/craft/shoppar?klubb=${encodeURIComponent(u.id)}`} className="m-knapp-tyst m-liten">
          {u.iShoppen.toLocaleString("sv-SE")} i shoppen
        </Link>
      ) : null}
      <Ruta knapp={{ label: slag === "marke" ? "Lägg till märke" : u.avvisad ? "Öppna" : "Granska", className: "m-knapp-tyst m-liten" }} titel={u.namn} bred>
        <KlubbMarke id={u.id} onAndrad={uppdatera} />
      </Ruta>
    </span>
  );
}

function GorOm({ u, onKlar }: { u: Undantag; onKlar: (text: string) => void }) {
  const far = useFar();
  const [busy, setBusy] = useState(false);
  const [fel, setFel] = useState("");
  const [lage, setLage] = useState("");
  const kor = async () => {
    setBusy(true);
    setFel("");
    setLage("");
    try {
      const r = await gorOmKlubben(u.id, (klara, av) => setLage(`${klara} av ${av}`));
      const kvar = [r.stoppade.length ? `${r.stoppade.length} stoppade i bildgranskningen` : "", r.hoppade ? `${r.hoppade} säljs inte längre` : ""].filter(Boolean);
      if (kvar.length) setFel([`${r.gjorda} klara`, ...kvar].join(", "));
      else onKlar(`${r.gjorda} klara${r.annanFarg ? `, ${r.annanFarg} med ny plaggfärg` : ""}`);
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Det gick inte.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="flex flex-wrap items-center gap-2 sm:justify-end">
      {fel ? <span className="m-fel">{fel}</span> : null}
      <button type="button" disabled={busy || !far.publicera} title={far.publicera ? undefined : INTE_PUBLICERA} onClick={kor} className="m-knapp-tyst m-liten">
        {busy ? lage || "Gör om…" : `Gör om ${u.antal} ${u.antal === 1 ? "produkt" : "produkter"}`}
      </button>
    </span>
  );
}
