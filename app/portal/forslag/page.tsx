import type { Metadata } from "next";
import Link from "next/link";
import { NyttForslag } from "@/components/forslag/NyttForslag";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { sortiment } from "@/lib/b2b/order";
import { forslagslank, listaForslag } from "@/lib/forslag/forslag";
import { far } from "@/lib/konto/atkomst";
import { inloggad, kravBehorighet } from "@/lib/konto/session";
import { portalen } from "../klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Förslag · Next Wave" };

const dag = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });

/** Säljarens förslag (krav 14.3): de skickade, och ett nytt för en av klubbarna. */
export default async function Forslag({ searchParams }: { searchParams: Promise<{ klubb?: string }> }) {
  const p = await searchParams;
  await kravBehorighet("salj", "/portal/forslag");
  const { v, insyn, klubbar } = await portalen("/portal/forslag");
  const klubb = klubbar.find((k) => k.id === p.klubb);
  const inne = await inloggad();
  if (klubb) {
    // Bolagets prislista, som kunden ser den; inte partnerns egna priser.
    const rader = await sortiment(v.companyId, klubb.id);
    return (
      <div className="m-sida">
        <Sidhuvud
          oga={
            <Link href="/portal/forslag" className="hover:text-[var(--m-ink)]">
              Förslag
            </Link>
          }
          titel={klubb.namn}
        />
        <NyttForslag klubb={{ id: klubb.id, namn: klubb.namn }} sortiment={far(v, "priser") ? rader : rader.map((r) => ({ ...r, pris: null }))} priser={far(v, "priser")} />
      </div>
    );
  }
  const forslag = await listaForslag({ companyId: v.companyId, insyn });
  return (
    <div className="m-sida">
      <Sidhuvud oga={inne?.company?.name} titel="Förslag" />
      <Kort rubrik="Nytt förslag">
        {klubbar.length ? (
          <ul>
            {klubbar.map((k) => (
              <li key={k.id}>
                <Link href={`/portal/forslag?klubb=${k.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                  <span className="truncate font-semibold">{k.namn}</span>
                  <span className="m-dam">{k.produkter} produkter</span>
                  <span className="m-rund" aria-hidden>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Inga klubbar med sortiment.</p>
        )}
      </Kort>
      <Kort rubrik="Skickade">
        {forslag.length ? (
          <ul>
            {forslag.map((f) => (
              <li key={f.id} className="m-rad grid-cols-[minmax(0,1fr)_auto_auto]">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{f.rubrik}</span>
                  <span className="m-dam">
                    {f.clubName} · {dag(f.createdAt)} · {f.produkter.length} produkter
                  </span>
                </span>
                <span className={`m-marke ${f.visningar ? "m-gron" : "m-gra"}`}>{f.visningar ? `Öppnat ${f.visningar} ggr` : "Inte öppnat"}</span>
                <a href={forslagslank(f.id).url} target="_blank" rel="noopener" className="m-knapp-tyst m-liten">
                  Öppna
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Inga förslag än.</p>
        )}
      </Kort>
    </div>
  );
}
