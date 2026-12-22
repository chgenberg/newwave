/* eslint-disable @next/next/no-img-element -- produktens egna foton */
import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { egetFotoUrl, teknikerna } from "@/lib/egna/bas";
import { egnaFor, kategorierFor, laddaEgna } from "@/lib/egna/lager";
import { TEKNIK_NAMN } from "@/lib/egna/typer";
import { behorig } from "@/lib/konto/atkomst";
import { nwgBaser, nwgEjKlara } from "@/lib/nwg/bas";
import { laddaPlaggAdmin, plaggAdmin } from "@/lib/nwg/plaggAdmin";
import { sortiment } from "@/lib/nwg/sortiment";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Produkter · Next Wave" };

const Pil = () => (
  <span className="m-rund" aria-hidden>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M9 6l6 6-6 6" />
    </svg>
  </span>
);

/**
 * Bolagets egna produkter (krav U2 5.1–5.3), när det finns några, och New Waves sortiment (krav 5.3): vilka plagg som
 * går att trycka på, och ytorna, hindren och måtten för varje plagg.
 */
export default async function Produkter() {
  const v = await behorig("anvandare", "/newwave/craft/produkter");
  await Promise.all([laddaPlaggAdmin(), laddaEgna()]);
  const mina = await egnaFor(v.companyId);
  const kategori = new Map(kategorierFor(v.companyId).map((k) => [k.id, k.namn]));
  const plagg = sortiment()?.plagg ?? [];
  const klara = new Set(nwgBaser().map((b) => b.plagg.nr));
  const ejKlara = new Map(nwgEjKlara().map((e) => [e.nr, e.skal]));
  const egna = plaggAdmin();
  return (
    <div className="m-sida">
      <Sidhuvud oga="Inställningar" titel="Produkter">
        <Link href="/newwave/craft/produkter/regler" className="m-knapp-tyst">
          Kategorier och regler
        </Link>
        <Link href="/newwave/craft/produkter/egna/ny" className="m-knapp" data-ny-produkt>
          Ny produkt
        </Link>
      </Sidhuvud>
      {mina.length ? (
        <Kort rubrik="Egna produkter" slut={<span className="m-antal">{mina.length}</span>}>
          <ul>
            {mina.map((p) => {
              const foto = p.data.farger[0]?.foton.fram;
              return (
                <li key={p.id}>
                  <Link href={`/newwave/craft/produkter/egna/${p.id}`} className="m-rad m-rad-klick grid-cols-[48px_minmax(0,1fr)_auto_36px]" data-egen={p.sku}>
                    <span className="m-bild h-12 w-12">{foto ? <img src={egetFotoUrl(foto.id, 120)} alt="" loading="lazy" /> : null}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{p.data.namn}</span>
                      <span className="m-dam block truncate">{[p.sku, kategori.get(p.data.kategori), ...teknikerna(p.data).map((t) => TEKNIK_NAMN[t])].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="flex flex-wrap justify-end gap-1.5">{p.dold ? <span className="m-marke m-gra">Dold</span> : <span className="m-marke m-gron">Valbar</span>}</span>
                    <Pil />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Kort>
      ) : null}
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
                  <Pil />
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
