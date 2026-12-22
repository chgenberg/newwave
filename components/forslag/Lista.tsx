import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Pil } from "@/components/salj/Lista";
import { listaForslag } from "@/lib/forslag/forslag";
import { svarPa } from "@/lib/forslag/svar";
import { SVAR_NAMN } from "@/lib/forslag/typer";
import type { Saljare } from "@/lib/salj/atkomst";

const dag = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });

/** Förslagen till kunderna (krav 14.3) och vad kunderna svarat, i portalen och i dashboarden. */
export async function Forslagen({ s, bas, oga }: { s: Saljare; bas: string; oga?: string }) {
  const forslag = await listaForslag({ companyId: s.v.companyId, insyn: s.insyn, limit: 300 });
  const svar = await svarPa(forslag.map((f) => f.id), s.insyn);
  return (
    <div className="m-sida">
      <Sidhuvud oga={oga} titel="Förslag">
        <Link href={`${bas}/ny`} className="m-knapp">
          Nytt förslag
        </Link>
      </Sidhuvud>
      <Kort>
        {forslag.length ? (
          <ul>
            {forslag.map((f) => {
              const alla = svar.get(f.id) ?? [];
              const olast = alla.some((x) => !x.sedd);
              const n = f.varor?.length ?? f.produkter.length;
              const [text, ton] = f.kollektionKlar
                ? ["Klubbkollektion", "m-gron"]
                : f.kollektionAt
                  ? ["Kollektionen påbörjad", "m-gul"]
                : f.aterkallad
                  ? ["Avstängt", "m-gra"]
                  : alla[0]
                    ? [`${SVAR_NAMN[alla[0].svar]}${alla.length > 1 ? ` (${alla.length})` : ""}`, alla[0].svar === "gillar" ? "m-gron" : "m-gul"]
                    : f.lage === "utkast"
                      ? ["Utkast", "m-gra"]
                      : f.visningar
                        ? [`Öppnat ${f.visningar} ggr`, "m-gron"]
                        : ["Inte öppnat", "m-gra"];
              return (
                <li key={f.id}>
                  <Link href={`${bas}/${f.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-semibold">{f.rubrik}</span>
                        {olast ? <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--m-accent)]" aria-label="Nytt svar" role="img" /> : null}
                      </span>
                      <span className="m-dam block truncate">{[f.clubName, f.saljare, dag(f.createdAt), `${n} ${n === 1 ? "produkt" : "produkter"}`].join(" · ")}</span>
                    </span>
                    <span className={`m-marke max-sm:col-start-1 max-sm:row-start-2 max-sm:justify-self-start ${ton}`}>{text}</span>
                    <Pil />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-tomt">Inga förslag än.</p>
        )}
      </Kort>
    </div>
  );
}
