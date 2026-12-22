import type { Metadata } from "next";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Andring, belopp as beloppet, Flikar, flikens, OVERSIKT, tal } from "@/components/oversikt/delar";
import { KlubbLista } from "@/components/oversikt/KlubbLista";
import { antalRader, Ordning, PER_SIDA, SokFalt, VisaFler } from "@/components/oversikt/Lista";
import { Urval } from "@/components/oversikt/Urval";
import { type Fraga, filterFraga } from "@/lib/oversikt/filter";
import { isSortering, klubbrader, sokKlubbrader, sorteraKlubbar, type Sortering } from "@/lib/oversikt/klubbar";
import { en, excelfil, oversiktssida } from "@/lib/oversikt/sida";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Klubbarna · Next Wave" };

const SIDA = flikens("klubbar");
const NAMN: Record<Sortering, string> = { forsaljning: "Försäljning", antal: "Sålda", ordrar: "Ordrar", forandring: "Ökar mest", publicerade: "Publicerade", namn: "Namn" };

/** Alla klubbar med nyckeltal (krav U2 13.2, 13.3): sök, ordna, öppna en, eller kryssa i upp till fem och jämför. */
export default async function Klubbarna({ searchParams }: { searchParams: Promise<Fraga> }) {
  const sida = await oversiktssida(searchParams, SIDA);
  const { rapport, filter, urval, med, q } = sida;
  const belopp = rapport.bolag.belopp;
  const val = en(q.ordning);
  const ordning: Sortering = isSortering(val) && (belopp || val !== "forsaljning") ? val : belopp ? "forsaljning" : "antal";
  const sok = en(q.q);
  const visa = antalRader(en(q.visa));
  const andra = { ordning: val ? ordning : undefined, q: sok };
  const alla = await klubbrader(urval);
  const rader = sorteraKlubbar(sokKlubbrader(alla, sok), ordning);
  const har = (extra: Record<string, string | undefined>) => med(SIDA, {}, { ...andra, ...extra });
  const dolda = filterFraga(filter);
  if (andra.ordning) dolda.set("ordning", andra.ordning);
  return (
    <div className="m-sida">
      <Sidhuvud oga="Översikt" titel={<>{tal(alla.length)} <em>klubbar.</em></>}>
        <a href={excelfil(sida, "klubbar", { q: sok })} download className="m-knapp-tyst">
          Excel
        </a>
      </Sidhuvud>
      <Flikar aktiv="klubbar" filter={filter} rapport={rapport} />
      <Urval sida={SIDA} filter={filter} rapport={rapport} klubbar={sida.klubbar} artikel={sida.artikel} andra={andra} falt={["bolag", "datum", "kalla", "klubb", "artikel"]} />
      <div className="m-verktyg justify-between">
        <Ordning val={(Object.entries(NAMN) as [Sortering, string][]).filter(([k]) => belopp || k !== "forsaljning")} valt={ordning} href={(v) => har({ ordning: v })} />
        <SokFalt sida={SIDA} dolda={dolda} q={sok} placeholder="Sök klubb eller sport" />
      </div>
      {rader.length ? (
        <KlubbLista
          jamfor={med(flikens("jamfor"), { klubb: undefined })}
          rubriker={[...(belopp ? ["Försäljning"] : []), "Sålda", "Ordrar", "Publicerade"]}
          rader={rader.slice(0, visa).map((k) => ({
            id: k.clubId,
            namn: k.namn,
            under: [k.sport, k.vantar ? `${tal(k.vantar)} väntar på uppladdning` : ""].filter(Boolean).join(" · ") || " ",
            href: med(`${OVERSIKT}/klubb/${k.clubId}`, { klubb: undefined }),
            tal: [...(k.forsaljning !== null ? [beloppet(k)] : []), tal(k.antal), tal(k.ordrar), tal(k.publicerade)],
            andring: <Andring kort nu={belopp ? k.forsaljning : k.antal} fore={belopp ? k.fore.forsaljning : k.fore.antal} />,
          }))}
        />
      ) : (
        <Kort>
          <p className="m-tomt">{alla.length ? "Ingen klubb hittades." : "Inga klubbar med shop eller ordrar än."}</p>
        </Kort>
      )}
      <VisaFler href={har({ visa: String(visa + PER_SIDA * 2) })} kvar={rader.length - visa} />
    </div>
  );
}
