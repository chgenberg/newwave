import type { Metadata } from "next";
import { OrderLista } from "@/components/b2b/OrderLista";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { listaOrdrar } from "@/lib/b2b/order";
import { portalen } from "../klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ordrar · Next Wave" };

export default async function PortalOrdrar() {
  const { inne, sparr } = await portalen("/portal/ordrar");
  const ordrar = await listaOrdrar({ companyId: inne.company.id, klubbar: sparr, limit: 500 });
  return (
    <div className="m-sida">
      <Sidhuvud oga={inne.company.name} titel="Ordrar" />
      <OrderLista ordrar={ordrar} bas="/portal/ordrar" tomt="Inga ordrar än." />
    </div>
  );
}
