import type { Metadata } from "next";
import Link from "next/link";
import { OrderLista } from "@/components/b2b/OrderLista";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { listaOrdrar } from "@/lib/b2b/order";
import { far } from "@/lib/konto/atkomst";
import { inloggad } from "@/lib/konto/session";
import { portalen } from "./klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Portalen · Next Wave" };

/** Portalens start: klubbarna man når, med en väg till beställningen, och de senaste ordrarna. */
export default async function Portal() {
  const { v, insyn, sparr, klubbar } = await portalen("/portal");
  const [attRatta, senaste, inne] = await Promise.all([listaOrdrar({ companyId: v.companyId, klubbar: insyn, status: "nekad", limit: 5 }), listaOrdrar({ companyId: v.companyId, klubbar: insyn, limit: 5 }), inloggad()]);
  // Det som ska rättas först, sedan de senaste.
  const ordrar = [...attRatta, ...senaste.filter((o) => o.status !== "nekad")].slice(0, Math.max(5, attRatta.length));
  const fornamn = (inne?.user.name || "").split(" ")[0];
  const bestalla = far(v, "bestalla");
  return (
    <div className="m-sida">
      <Sidhuvud oga={inne?.company?.name} titel={fornamn ? <>Hej <em>{fornamn}.</em></> : "Portalen"} />
      <Kort rubrik="Klubbar" slut={<span className="m-antal">{klubbar.length}</span>}>
        {klubbar.length ? (
          <ul>
            {klubbar.map((k) => (
              <li key={k.id}>
                {bestalla ? (
                  <Link href={`/portal/bestall?klubb=${k.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="truncate font-semibold">{k.namn}</span>
                    <span className="m-dam">{k.produkter} produkter</span>
                    <span className="m-rund" aria-hidden>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </span>
                  </Link>
                ) : (
                  <div className="m-rad grid-cols-[minmax(0,1fr)_auto]">
                    <span className="truncate font-semibold">{k.namn}</span>
                    <span className="m-dam">{k.produkter} produkter</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">{sparr ? "Inga klubbar är kopplade till dig än. Kontakta oss." : "Ingen klubb har publicerade produkter än."}</p>
        )}
      </Kort>
      <OrderLista ordrar={ordrar} bas="/portal/ordrar" tomt="Inga ordrar än." priser={far(v, "priser")} />
    </div>
  );
}
