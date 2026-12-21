import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { behorig } from "@/lib/konto/atkomst";
import { nwgBaser, nwgEjKlara } from "@/lib/nwg/bas";
import { laddaPlaggAdmin, plaggAdmin } from "@/lib/nwg/plaggAdmin";
import { sortiment } from "@/lib/nwg/sortiment";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Produkter · Next Wave" };

/** New Waves sortiment (krav 5.3): vilka plagg som går att trycka på, och ytorna, hindren och måtten för varje plagg. */
export default async function Produkter() {
  await behorig("anvandare", "/newwave/craft/produkter");
  await laddaPlaggAdmin();
  const plagg = sortiment()?.plagg ?? [];
  const klara = new Set(nwgBaser().map((b) => b.plagg.nr));
  const ejKlara = new Map(nwgEjKlara().map((e) => [e.nr, e.skal]));
  const egna = plaggAdmin();
  return (
    <div className="m-sida">
      <Sidhuvud oga="Gemensamt för alla bolag" titel="Produkter" />
      <Kort rubrik="New Waves sortiment" slut={<span className="m-antal">{plagg.length}</span>}>
        {plagg.length ? (
          <ul>
            {plagg.map((p) => (
              <li key={p.nr}>
                <Link href={`/newwave/craft/produkter/${p.nr}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]" data-plagg={p.nr}>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{p.namn}</span>
                    <span className="m-dam block truncate">
                      {p.nr} · {p.farger.length} färger{ejKlara.get(p.nr) ? ` · ${ejKlara.get(p.nr)}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-wrap justify-end gap-1.5">
                    {egna[p.nr] ? <span className="m-marke m-bla">Egna ytor</span> : null}
                    <span className={`m-marke ${klara.has(p.nr) ? "m-gron" : "m-orange"}`}>{klara.has(p.nr) ? "Valbart" : "Saknar ytor"}</span>
                  </span>
                  <span className="m-rund" aria-hidden>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Sortimentet är inte hämtat.</p>
        )}
      </Kort>
    </div>
  );
}
