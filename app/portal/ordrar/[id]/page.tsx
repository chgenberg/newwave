import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OrderVy } from "@/components/b2b/OrderVy";
import { hamtaOrder } from "@/lib/b2b/order";
import { arKlubbsparr } from "@/lib/konto/roller";
import { portalen } from "../../klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order · Next Wave" };

export default async function PortalOrder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { inne, sparr } = await portalen(`/portal/ordrar/${encodeURIComponent(id)}`);
  const o = await hamtaOrder(id, inne.company.id, sparr);
  if (!o) notFound();
  return <OrderVy o={o} tillbaka={{ href: "/portal/ordrar", namn: "Ordrar" }} sida={`/portal/ordrar/${o.id}`} personal={!arKlubbsparr(inne.role)} egen={o.skapadAv === inne.user.id} andraVag={`/portal/bestall?order=${o.id}`} />;
}
