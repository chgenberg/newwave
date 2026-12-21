import type { Metadata } from "next";
import Link from "next/link";
import { OrderLista } from "@/components/b2b/OrderLista";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { SER_ORDRAR } from "@/lib/b2b/insyn";
import { antalPerLage, B2B_STATUS_NAMN, B2B_STATUSAR, type B2bStatus, listaOrdrar } from "@/lib/b2b/order";
import { behorigPersonal, far } from "@/lib/konto/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Beställningar · Next Wave" };

const SIDA = "/newwave/craft/bestallningar";

/** Bulk- och B2B-beställningarna (krav 11, 15): bolagets alla, från personalen, klubbportalen och partnerna. */
export default async function Bestallningar({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const raw = (await searchParams).status;
  const status = B2B_STATUSAR.includes(raw as B2bStatus) ? (raw as B2bStatus) : undefined;
  const v = await behorigPersonal(SER_ORDRAR, `${SIDA}${status ? `?status=${status}` : ""}`);
  const [visade, per] = await Promise.all([listaOrdrar({ companyId: v.companyId, status, limit: 500 }), antalPerLage(v.companyId)]);
  const antal = (s: B2bStatus) => per[s] ?? 0;
  const alla = Object.values(per).reduce((n, x) => n + x, 0);
  const godkanna = far(v, "godkanna") ? antal("att_godkanna") : 0;
  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel={godkanna ? <>{godkanna} {godkanna === 1 ? "beställning" : "beställningar"} <em>att godkänna.</em></> : "Beställningar"}>
        {alla ? (
          <a href={`/api/v1/b2b/ordrar/excel${status ? `?status=${status}` : ""}`} className="m-knapp-tyst" download>
            Excel
          </a>
        ) : null}
        {far(v, "anvandare") ? (
          <Link href={`${SIDA}/priser`} className="m-knapp-tyst">
            Priser och villkor
          </Link>
        ) : null}
        {far(v, "bestalla") ? (
          <Link href={`${SIDA}/ny`} className="m-knapp">
            Ny beställning
          </Link>
        ) : null}
      </Sidhuvud>
      <nav className="m-filter justify-self-start" aria-label="Läge">
        <Link href={SIDA} aria-current={!status ? "page" : undefined}>
          Alla <small>{alla}</small>
        </Link>
        {B2B_STATUSAR.filter((s) => antal(s) || s === status).map((s) => (
          <Link key={s} href={`${SIDA}?status=${s}`} aria-current={status === s ? "page" : undefined}>
            {B2B_STATUS_NAMN[s]} <small>{antal(s)}</small>
          </Link>
        ))}
      </nav>
      <OrderLista ordrar={visade} bas={SIDA} tomt={alla ? "Inget här." : "Inga beställningar än."} priser={far(v, "priser")} />
    </div>
  );
}
