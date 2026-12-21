import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OrderVy } from "@/components/b2b/OrderVy";
import { orderHandelser } from "@/lib/b2b/handelser";
import { farAndra, hamtaOrder } from "@/lib/b2b/order";
import { far } from "@/lib/konto/atkomst";
import { portalen } from "../../klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order · Next Wave" };

/** Ordern i portalen: beställaren (och företaget) ändrar, rättar och avbryter sin egen; godkännandet och läget sköts i dashboarden. */
export default async function PortalOrder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { v, insyn } = await portalen(`/portal/ordrar/${encodeURIComponent(id)}`);
  const o = await hamtaOrder(id, v.companyId, insyn);
  if (!o) notFound();
  const andra = far(v, "bestalla") && farAndra(o, insyn);
  const avbryt = andra || (far(v, "bestalla") && o.status === "att_godkanna" && farAndra({ ...o, status: "utkast" }, insyn));
  return <OrderVy o={o} handelser={await orderHandelser(o.id)} tillbaka={{ href: "/portal/ordrar", namn: "Ordrar" }} sida={`/portal/ordrar/${o.id}`} far={{ personal: false, godkanna: false, order: false, priser: far(v, "priser"), andra, avbryt }} andraVag={`/portal/bestall?order=${o.id}`} />;
}
