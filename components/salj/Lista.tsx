import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { far } from "@/lib/konto/atkomst";
import { minaDokument, type Saljare, SKRIVER } from "@/lib/salj/atkomst";
import { butikerna, valbaraKlubbar } from "@/lib/salj/dokument";
import { SLAG_NAMN } from "@/lib/salj/sidor";
import { NyttMaterial } from "./NyttMaterial";

const dag = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });
export const Pil = () => (
  <span className="m-rund" aria-hidden>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  </span>
);

/** Säljmaterialet (krav 8.1 och 14.3): säljbladen, katalogerna och presentationerna, i portalen och i dashboarden. */
export async function Saljmaterialet({ s, bas, oga, forval }: { s: Saljare; bas: string; oga?: string; forval?: string }) {
  const [dokument, klubbar] = await Promise.all([minaDokument(s), valbaraKlubbar(s.v.companyId, s.insyn?.klubbar)]);
  const butiker = await butikerna(s.v.companyId, klubbar.map((k) => k.id), s.insyn);
  const namn = new Map(klubbar.map((k) => [k.id, k.namn]));
  const personal = !bas.startsWith("/portal");
  return (
    <div className="m-sida">
      <Sidhuvud oga={oga} titel="Säljmaterial">
        {personal && far(s.v, SKRIVER) ? (
          <Link href={`${bas}/argument`} className="m-knapp-tyst">
            Säljargument
          </Link>
        ) : null}
        <NyttMaterial key={forval ?? ""} klubbar={klubbar} butiker={butiker} priser={far(s.v, "priser")} bas={bas} forval={forval} />
      </Sidhuvud>
      <Kort>
        {dokument.length ? (
          <ul>
            {dokument.map((d) => (
              <li key={d.id}>
                <Link href={`${bas}/${d.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_120px_auto_36px]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{d.titel}</span>
                    <span className="m-dam block truncate">
                      {[d.klubbar.length === 1 ? (namn.get(d.klubbar[0]) === d.titel ? "" : (namn.get(d.klubbar[0]) ?? "")) : `${d.klubbar.length} klubbar`, d.skapare, dag(d.updatedAt)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="m-dam max-sm:col-start-1 max-sm:row-start-2">{SLAG_NAMN[d.slag]}</span>
                  <span className={`m-marke max-sm:hidden ${d.visningar ? "m-gron" : "m-gra"}`}>{d.visningar ? `Öppnat ${d.visningar} ggr` : d.delningar ? "Delat" : "Inte delat"}</span>
                  <Pil />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">{klubbar.length ? "Inget säljmaterial än." : "Inga klubbar med publicerade produkter."}</p>
        )}
      </Kort>
    </div>
  );
}
