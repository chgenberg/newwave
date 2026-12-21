import type { Metadata } from "next";
import Link from "next/link";
import { OrderLista } from "@/components/b2b/OrderLista";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { B2B_STATUS_NAMN, B2B_STATUSAR, type B2bStatus, listaOrdrar } from "@/lib/b2b/order";
import { behorig } from "@/lib/konto/atkomst";
import { kan } from "@/lib/konto/roller";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Beställningar · Next Wave" };

const SIDA = "/newwave/craft/bestallningar";

/** Bulk- och B2B-beställningarna (krav 11, 15): bolagets alla, från personalen, klubbportalen och partnerna. */
export default async function Bestallningar({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const raw = (await searchParams).status;
  const status = B2B_STATUSAR.includes(raw as B2bStatus) ? (raw as B2bStatus) : undefined;
  const v = await behorig("bestalla", `${SIDA}${status ? `?status=${status}` : ""}`);
  const alla = await listaOrdrar({ companyId: v.companyId, limit: 500 });
  const antal = (s: B2bStatus) => alla.filter((o) => o.status === s).length;
  const visade = status ? alla.filter((o) => o.status === status) : alla;
  const godkanna = antal("att_godkanna");
  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel={godkanna ? <>{godkanna} {godkanna === 1 ? "beställning" : "beställningar"} <em>att godkänna.</em></> : "Beställningar"}>
        {!v.roll || kan(v.roll, "anvandare") ? (
          <Link href={`${SIDA}/priser`} className="m-knapp-tyst">
            Prislista
          </Link>
        ) : null}
        <Link href={`${SIDA}/ny`} className="m-knapp">
          Ny beställning
        </Link>
      </Sidhuvud>
      <nav className="m-filter justify-self-start" aria-label="Läge">
        <Link href={SIDA} aria-current={!status ? "page" : undefined}>
          Alla <small>{alla.length}</small>
        </Link>
        {B2B_STATUSAR.filter((s) => antal(s) || s === status).map((s) => (
          <Link key={s} href={`${SIDA}?status=${s}`} aria-current={status === s ? "page" : undefined}>
            {B2B_STATUS_NAMN[s]} <small>{antal(s)}</small>
          </Link>
        ))}
      </nav>
      <OrderLista ordrar={visade} bas={SIDA} tomt={alla.length ? "Inget här." : "Inga beställningar än."} />
    </div>
  );
}
