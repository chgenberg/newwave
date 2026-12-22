import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { listaKorningar } from "@/lib/bildmallar/korning";
import { isMallTyp, listaMallar, TYP_NAMN, TYPER } from "@/lib/bildmallar/mallar";
import { egnaLage } from "@/lib/egna/lager";
import { behorig } from "@/lib/konto/atkomst";
import { TEMPLATES } from "@/lib/newwave/wordmark/templates";
import { ImporteraNwg, NyMall } from "./Delar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Bildmallar · Next Wave" };

const SIDA = "/newwave/craft/bildmallar";
const datum = (d: Date | string) => new Date(d).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });

/** Bildmallarna (krav 16): produktbilder ur riktiga foton utan generativ AI, och körningarna för många klubbar. */
export default async function Bildmallar({ searchParams }: { searchParams: Promise<{ typ?: string }> }) {
  const p = await searchParams;
  const typ = isMallTyp(p.typ) ? p.typ : undefined;
  const vem = await behorig("design", typ ? `${SIDA}?typ=${typ}` : SIDA);
  const [alla, korningar] = await Promise.all([listaMallar(vem.companyId), listaKorningar(vem.companyId)]);
  const mallar = typ ? alla.filter((m) => m.typ === typ) : alla;
  const namn = new Map(alla.map((m) => [m.id, m.namn]));
  const wm = new Map(TEMPLATES.map((t) => [t.id, t.name]));

  return (
    <div className="m-sida">
      <Sidhuvud oga="Skapa" titel="Bildmallar">
        <ImporteraNwg egna={egnaLage().produkter.some((e) => e.companyId === vem.companyId && !e.dold)} />
        <NyMall typer={TYPER.map((t) => ({ id: t, namn: TYP_NAMN[t] }))} />
      </Sidhuvud>

      {alla.length ? (
        <nav className="m-filter" aria-label="Typ">
          <Link href={SIDA} aria-current={!typ ? "page" : undefined}>
            Alla <small>{alla.length}</small>
          </Link>
          {TYPER.filter((t) => alla.some((m) => m.typ === t)).map((t) => (
            <Link key={t} href={`${SIDA}?typ=${t}`} aria-current={typ === t ? "page" : undefined}>
              {TYP_NAMN[t]} <small>{alla.filter((m) => m.typ === t).length}</small>
            </Link>
          ))}
        </nav>
      ) : null}

      {mallar.length ? (
        <ul className="grid grid-cols-2 gap-[14px] sm:grid-cols-3 lg:grid-cols-4">
          {mallar.map((m, i) => (
            <li key={m.id} className="m-upp" style={{ "--i": Math.min(i, 12) } as React.CSSProperties}>
              <Link href={`${SIDA}/${m.id}`} className="m-kort m-kort-lyft grid gap-3 p-3 no-underline" data-mall={m.id}>
                <span className="m-bild aspect-[4/5]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/v1/bildmallar/${m.id}/foto?w=480&v=${Date.parse(m.updatedAt)}`} alt="" loading="lazy" />
                </span>
                <span className="grid gap-1.5 px-1 pb-1">
                  <span className="truncate text-[14px] font-semibold text-[var(--m-ink)]">{m.namn}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className={`m-marke ${m.status === "godkand" ? "m-gron" : "m-gra"}`}>{m.status === "godkand" ? "Godkänd" : "Utkast"}</span>
                    <span className="m-dam text-[12.5px]">
                      {TYP_NAMN[m.typ]} · {m.ytor.length} {m.ytor.length === 1 ? "yta" : "ytor"}
                    </span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Kort>
          <p className="m-tomt">{alla.length ? "Inga mallar av den typen." : "Inga mallar än."}</p>
        </Kort>
      )}

      {korningar.length ? (
        <Kort rubrik="Körningar" slut={<span className="m-antal">{korningar.length}</span>}>
          <ul>
            {korningar.map((k) => {
              const ritade = Number(k.klara) + Number(k.undantag) + Number(k.godkanda);
              return (
                <li key={k.id}>
                  <Link href={`${SIDA}/korning/${k.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] sm:grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{namn.get(k.template_id) ?? "Borttagen mall"}</span>
                      <span className="m-dam block truncate">
                        {k.design.wordmark ? (wm.get(k.design.wordmark) ?? k.design.wordmark) : "Märket"} · {Number(k.antal).toLocaleString("sv-SE")} klubbar · {datum(k.created_at)}
                      </span>
                    </span>
                    <span className="col-span-2 row-start-2 flex flex-wrap gap-1.5 sm:col-span-1 sm:row-start-auto">
                      {ritade < Number(k.antal) ? (
                        <span className="m-marke m-bla">
                          {ritade}/{k.antal} ritade
                        </span>
                      ) : null}
                      {Number(k.godkanda) ? <span className="m-marke m-gron">{k.godkanda} godkända</span> : null}
                      {Number(k.undantag) ? <span className="m-marke m-orange">{k.undantag} undantag</span> : null}
                    </span>
                    <span className="m-rund col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto" aria-hidden>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M9 6l6 6-6 6" />
                      </svg>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Kort>
      ) : null}
    </div>
  );
}
