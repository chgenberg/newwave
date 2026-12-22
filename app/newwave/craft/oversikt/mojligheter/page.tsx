import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Flikar, flikens, OVERSIKT, tal } from "@/components/oversikt/delar";
import { antalRader, PER_SIDA, VisaFler } from "@/components/oversikt/Lista";
import { MojlighetRader, SaRaknat } from "@/components/oversikt/Mojligheter";
import { Urval } from "@/components/oversikt/Urval";
import type { Fraga } from "@/lib/oversikt/filter";
import { isSlag, mojligheter, SLAG, SLAG_NAMN } from "@/lib/oversikt/mojligheter";
import { en, excelfil, oversiktssida } from "@/lib/oversikt/sida";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Möjligheter · Next Wave" };

const SIDA = flikens("mojligheter");

/** Försäljningsmöjligheterna (krav U2 13.4), räknade ur riktiga siffror. Varje rad leder till det man gör åt den. */
export default async function Mojligheterna({ searchParams }: { searchParams: Promise<Fraga> }) {
  const sida = await oversiktssida(searchParams, SIDA);
  const { rapport, filter, urval, med, q } = sida;
  const alla = await mojligheter(urval);
  const antal = Object.fromEntries(SLAG.map((s) => [s, alla.filter((m) => m.slag === s).length])) as Record<(typeof SLAG)[number], number>;
  const valt = en(q.slag);
  const slag = isSlag(valt) ? valt : (SLAG.find((s) => antal[s]) ?? "lucka");
  const rader = alla.filter((m) => m.slag === slag);
  const visa = antalRader(en(q.visa));
  return (
    <div className="m-sida">
      <Sidhuvud oga="Översikt" titel={<>{tal(alla.length)} <em>{alla.length === 1 ? "möjlighet." : "möjligheter."}</em></>}>
        <SaRaknat slag={SLAG} />
        <a href={excelfil(sida, "mojligheter")} download className="m-knapp-tyst">
          Excel
        </a>
      </Sidhuvud>
      <Flikar aktiv="mojligheter" filter={filter} rapport={rapport} />
      <Urval sida={SIDA} filter={filter} rapport={rapport} klubbar={sida.klubbar} andra={{ slag: isSlag(valt) ? valt : undefined }} falt={["bolag", "datum", "klubb"]} />
      <nav className="m-filter justify-self-start" aria-label="Slag">
        {SLAG.map((s) => (
          <Link key={s} href={med(SIDA, {}, { slag: s })} scroll={false} aria-current={s === slag ? "page" : undefined}>
            {SLAG_NAMN[s]} <small>{tal(antal[s])}</small>
          </Link>
        ))}
      </nav>
      <Kort>{rader.length ? <MojlighetRader rader={rader.slice(0, visa)} far={rapport.eget ? rapport.vem.behorigheter : []} klubb={(id) => med(`${OVERSIKT}/klubb/${id}`, { klubb: undefined })} /> : <p className="m-tomt">Inget här.</p>}</Kort>
      <VisaFler href={med(SIDA, {}, { slag, visa: String(visa + PER_SIDA * 2) })} kvar={rader.length - visa} />
    </div>
  );
}
