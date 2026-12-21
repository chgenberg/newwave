import type { Metadata } from "next";
import Link from "next/link";
import { PrisHuvud } from "@/components/b2b/PrisHuvud";
import { Kort } from "@/components/newwave/mall/Sidhuvud";
import { kundprislistor } from "@/lib/b2b/kundpris";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { klubbarnasNamn } from "@/lib/konto/klubbsok";
import { kunder } from "@/lib/konto/kund";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Kundpriser · Next Wave" };

const SIDA = "/newwave/craft/bestallningar/priser/kunder";

/** Kundernas prislistor (krav 11.2, 14.4): en rad per lista med mottagarna och vad den ändrar. */
export default async function Kundpriser() {
  const v = await behorigPersonal("anvandare", SIDA);
  const [listor, alla] = await Promise.all([kundprislistor(v.companyId), kunder(v.companyId)]);
  const klubbar = await klubbarnasNamn(v.companyId, [...new Set(listor.flatMap((l) => l.mottagare.filter((m) => m.typ === "klubb").map((m) => m.id)))]);
  const kund = new Map(alla.map((k) => [k.id, k.namn]));
  return (
    <div className="m-sida">
      <PrisHuvud flik="/kunder">
        <Link href={`${SIDA}/ny`} className="m-knapp">
          Ny prislista
        </Link>
      </PrisHuvud>
      <Kort>
        {listor.length ? (
          <ul>
            {listor.map((l) => {
              const namn = l.mottagare.flatMap((m) => (m.typ === "kund" ? (kund.get(m.id) ?? []) : (klubbar.get(m.id)?.namn ?? m.id)));
              const egna = Object.keys(l.priser).length;
              return (
                <li key={l.id}>
                  <Link href={`${SIDA}/${l.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{l.namn}</span>
                      <span className="m-dam block truncate">{namn.length ? namn.join(", ") : "Ingen mottagare"}</span>
                    </span>
                    <span className="m-dam text-right">{[l.rabatt ? `${(l.rabatt * 100).toLocaleString("sv-SE", { maximumFractionDigits: 2 })} % rabatt` : null, egna ? `${egna} ${egna === 1 ? "eget pris" : "egna priser"}` : null].filter(Boolean).join(" · ")}</span>
                    <span className="m-rund" aria-hidden>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-tomt">Alla har bolagets priser.</p>
        )}
      </Kort>
    </div>
  );
}
