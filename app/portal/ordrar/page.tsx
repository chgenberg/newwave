import type { Metadata } from "next";
import { OrderLista } from "@/components/b2b/OrderLista";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { listaOrdrar } from "@/lib/b2b/order";
import { far } from "@/lib/konto/atkomst";
import { inloggad } from "@/lib/konto/session";
import { portalen } from "../klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ordrar · Next Wave" };

export default async function PortalOrdrar() {
  const { v, insyn } = await portalen("/portal/ordrar");
  const [ordrar, inne] = await Promise.all([listaOrdrar({ companyId: v.companyId, klubbar: insyn, limit: 500 }), inloggad()]);
  return (
    <div className="m-sida">
      <Sidhuvud oga={inne?.company?.name} titel="Ordrar">
        {ordrar.length ? (
          <a href="/api/v1/b2b/ordrar/excel" className="m-knapp-tyst" download>
            Excel
          </a>
        ) : null}
      </Sidhuvud>
      <OrderLista ordrar={ordrar} bas="/portal/ordrar" tomt="Inga ordrar än." priser={far(v, "priser")} />
    </div>
  );
}
