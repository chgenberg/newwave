import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Andring, belopp as beloppet, Flikar, flikens, OVERSIKT, Pil, st, tal } from "@/components/oversikt/delar";
import { antalRader, Ordning, PER_SIDA, SokFalt, VisaFler } from "@/components/oversikt/Lista";
import { Urval } from "@/components/oversikt/Urval";
import { dashboard, type ProduktTal } from "@/lib/oversikt/dashboard";
import { type Fraga, filterFraga } from "@/lib/oversikt/filter";
import { KATEGORI_NAMN } from "@/lib/oversikt/kategori";
import { en, excelfil, oversiktssida } from "@/lib/oversikt/sida";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Artiklarna · Next Wave" };

const SIDA = flikens("artiklar");
const ORDNING = { antal: "Sålda", forsaljning: "Försäljning", okar: "Ökar mest", minskar: "Minskar mest" } as const;
type Ordn = keyof typeof ORDNING;
const V: Record<Ordn, (p: ProduktTal) => number> = { antal: (p) => p.antal, forsaljning: (p) => p.forsaljning ?? 0, okar: (p) => p.antal - p.fore.antal, minskar: (p) => p.fore.antal - p.antal };
const RAD = "m-rad grid-cols-[minmax(0,1fr)_auto_36px] md:grid-cols-[minmax(0,1fr)_100px_120px_90px_90px_36px]";

/** Alla artiklar som sålts under perioden eller perioden innan. En artikel öppnar översikten för den: utvecklingen och klubbarna. */
export default async function Artiklarna({ searchParams }: { searchParams: Promise<Fraga> }) {
  const sida = await oversiktssida(searchParams, SIDA);
  const { rapport, filter, urval, med, q } = sida;
  const belopp = rapport.bolag.belopp;
  const val = en(q.ordning) as Ordn | undefined;
  const ordning: Ordn = val && val in ORDNING && (belopp || val !== "forsaljning") ? val : "antal";
  const sok = en(q.q)?.toLowerCase();
  const visa = antalRader(en(q.visa));
  const andra = { ordning: ordning === "antal" ? undefined : ordning, q: en(q.q) };
  const { produkter } = await dashboard(urval);
  const rader = produkter.filter((p) => !sok || p.titel.toLowerCase().includes(sok) || p.sku.toLowerCase().includes(sok)).sort((a, b) => V[ordning](b) - V[ordning](a) || b.antal - a.antal || a.sku.localeCompare(b.sku));
  const har = (extra: Record<string, string | undefined>) => med(SIDA, {}, { ...andra, ...extra });
  const dolda = filterFraga(filter);
  if (andra.ordning) dolda.set("ordning", andra.ordning);
  return (
    <div className="m-sida">
      <Sidhuvud oga="Översikt" titel={<>{tal(produkter.length)} <em>{produkter.length === 1 ? "artikel." : "artiklar."}</em></>}>
        <a href={excelfil(sida, "artiklar")} download className="m-knapp-tyst">
          Excel
        </a>
      </Sidhuvud>
      <Flikar aktiv="artiklar" filter={filter} rapport={rapport} />
      <Urval sida={SIDA} filter={filter} rapport={rapport} klubbar={sida.klubbar} artikel={sida.artikel} andra={andra} falt={["bolag", "datum", "kalla", "klubb"]} />
      <div className="m-verktyg justify-between">
        <Ordning val={(Object.entries(ORDNING) as [Ordn, string][]).filter(([k]) => belopp || k !== "forsaljning")} valt={ordning} href={(v) => har({ ordning: v })} />
        <SokFalt sida={SIDA} dolda={dolda} q={andra.q} placeholder="Sök artikel" />
      </div>
      <Kort>
        <div className={`${RAD} m-th !hidden md:!grid`}>
          <span>Artikel</span>
          <span className="text-right">Sålda</span>
          <span className="text-right">{belopp ? "Försäljning" : ""}</span>
          <span className="text-right">Klubbar</span>
          <span className="text-right">Ändring</span>
          <span />
        </div>
        {rader.length ? (
          <ul>
            {rader.slice(0, visa).map((p) => (
              <li key={p.sku}>
                <Link href={med(OVERSIKT, { artikel: p.sku })} className={`${RAD} m-rad-klick`}>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{p.titel}</span>
                    <span className="m-dam block truncate">
                      {KATEGORI_NAMN[p.kategori]} · {p.sku}
                    </span>
                  </span>
                  <span className="text-right font-semibold tabular-nums">{st(p.antal)}</span>
                  <span className="hidden text-right tabular-nums md:block">{beloppet(p)}</span>
                  <span className="hidden text-right tabular-nums md:block">{tal(p.klubbar)}</span>
                  <span className="hidden justify-self-end md:block">
                    <Andring kort nu={p.antal} fore={p.fore.antal} />
                  </span>
                  <span className="m-rund">
                    <Pil />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">{sok ? "Ingen artikel hittades." : "Inga ordrar under perioden."}</p>
        )}
      </Kort>
      <VisaFler href={har({ visa: String(visa + PER_SIDA * 2) })} kvar={rader.length - visa} />
    </div>
  );
}
