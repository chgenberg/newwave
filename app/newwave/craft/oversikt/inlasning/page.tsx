import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { dag, Flikar, flikens, tal, Talkort } from "@/components/oversikt/delar";
import { InlasningRuta, LasInFil, NyttSystem, OhopparadRad, ParaOm, Rattade, SystemRad } from "@/components/oversikt/Inlasning";
import { kallor } from "@/lib/forsaljning/kallor";
import { inlasningar, ohopparat, rattade } from "@/lib/forsaljning/lista";
import { andelIhopparat, datastatus } from "@/lib/forsaljning/status";
import { behorigPersonal, far } from "@/lib/konto/atkomst";
import { INGEN_BEHORIGHET } from "@/lib/konto/session";
import { lasFilter } from "@/lib/oversikt/filter";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Inläst data · Next Wave" };

const SIDA = flikens("inlasning");
const tid = (iso: string) => new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

/**
 * Den inlästa försäljningen (krav U2 13.3, 13.6): läs in en fil eller anslut ett system, para ihop det som inte gick,
 * se hur färska och hela siffrorna är, och ångra en inläsning. Bara administratören.
 */
export default async function InlastData() {
  const vem = await behorigPersonal("anvandare", SIDA);
  if (!far(vem, "rapporter")) redirect(`${INGEN_BEHORIGHET}?behov=rapporter`);
  const bolag = vem.companyId;
  const [status, lista, kvar, ratt, system] = await Promise.all([datastatus(bolag), inlasningar(bolag), ohopparat(bolag), rattade(bolag), kallor(bolag)]);
  const belopp = far(vem, "priser");
  const antal = kvar.klubbar + kvar.artiklar;
  const grupp = (typ: "klubb" | "artikel", rubrik: string, n: number) => {
    const rader = kvar.rader.filter((o) => o.typ === typ);
    return rader.length ? (
      <Kort rubrik={rubrik} slut={<span className="m-antal">{tal(n)}</span>}>
        <ul>
          {rader.map((o) => (
            <OhopparadRad key={o.nyckel} o={o} belopp={belopp} />
          ))}
        </ul>
      </Kort>
    ) : null;
  };
  return (
    <div className="m-sida">
      <Sidhuvud oga="Översikt" titel={antal ? <>{tal(antal)} <em>att para ihop.</em></> : "Inläst data"}>
        {ratt.length ? <Rattade rader={ratt} /> : null}
        <NyttSystem />
        <LasInFil />
      </Sidhuvud>
      <Flikar aktiv="inlasning" filter={lasFilter({})} rapport={{ vem, eget: true }} />
      {status.rader || lista.length ? (
        <div className="grid grid-cols-2 gap-[14px] lg:grid-cols-4">
          <Talkort namn="Senast uppdaterad" varde={status.senast ? dag(status.senast) : "–"} />
          <Talkort i={1} namn="Rader" varde={tal(status.rader)} />
          <Talkort i={2} namn="Ihopparat" varde={status.rader ? `${andelIhopparat(status)} %` : "–"} />
          <Talkort i={3} namn="Utan klubb" varde={tal(status.utanKlubb)} />
        </div>
      ) : null}
      {antal ? (
        <div className="flex justify-end">
          <ParaOm />
        </div>
      ) : null}
      {grupp("klubb", "Klubbar", kvar.klubbar)}
      {grupp("artikel", "Artiklar", kvar.artiklar)}
      {system.length ? (
        <Kort rubrik="Anslutna system">
          <ul>
            {system.map((k) => (
              <SystemRad key={k.id} k={k} senast={k.senastAt ? `Senast ${tid(k.senastAt)}` : "Har inte skickat något än"} />
            ))}
          </ul>
        </Kort>
      ) : null}
      <Kort rubrik="Inläsningar">
        {lista.length ? (
          <ul>
            {lista.map((i) => (
              <li key={i.id} className="m-rad grid-cols-[minmax(0,1fr)_auto_36px]">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{i.namn}</span>
                  <span className="m-dam block truncate">
                    {tid(i.updatedAt)} · {tal(i.resultat.rader ?? 0)} {i.resultat.rader === 1 ? "rad" : "rader"}
                    {(i.resultat.nya ?? 0) < (i.resultat.rader ?? 0) ? `, ${tal(i.resultat.nya ?? 0)} nya` : ""}
                  </span>
                </span>
                {i.angradAt ? <span className="m-marke m-gra">Ångrad</span> : i.resultat.avvisade ? <span className="m-marke m-orange">{tal(i.resultat.avvisade)} fel</span> : <span />}
                <InlasningRuta i={i} belopp={belopp} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Inget inläst än.</p>
        )}
      </Kort>
    </div>
  );
}
