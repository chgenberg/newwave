import type { Metadata } from "next";
import Link from "next/link";
import { OrderLista } from "@/components/b2b/OrderLista";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { listaOrdrar } from "@/lib/b2b/order";
import { portalen } from "./klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Portalen · Next Wave" };

/** Portalens start: klubbarna man når, med en väg till beställningen, och de senaste ordrarna. */
export default async function Portal() {
  const { inne, sparr, klubbar } = await portalen("/portal");
  const ordrar = await listaOrdrar({ companyId: inne.company.id, klubbar: sparr, limit: 5 });
  const fornamn = (inne.user.name || "").split(" ")[0];
  return (
    <div className="m-sida">
      <Sidhuvud oga={inne.company.name} titel={fornamn ? <>Hej <em>{fornamn}.</em></> : "Portalen"} />
      <Kort rubrik="Klubbar" slut={<span className="m-antal">{klubbar.length}</span>}>
        {klubbar.length ? (
          <ul>
            {klubbar.map((k) => (
              <li key={k.id}>
                <Link href={`/portal/bestall?klubb=${k.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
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
          <p className="m-tomt">{sparr ? "Inga klubbar är kopplade till dig än. Kontakta oss." : "Ingen klubb har publicerade produkter än."}</p>
        )}
      </Kort>
      <OrderLista ordrar={ordrar} bas="/portal/ordrar" tomt="Inga ordrar än." />
    </div>
  );
}
