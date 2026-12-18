import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OrderVy } from "@/components/b2b/OrderVy";
import { hamtaOrder } from "@/lib/b2b/order";
import { behorig } from "@/lib/konto/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Beställning · Next Wave" };

const SIDA = "/newwave/craft/bestallningar";

export default async function Bestallning({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await behorig("bestalla", `${SIDA}/${encodeURIComponent(id)}`);
  const o = await hamtaOrder(id, v.companyId);
  if (!o) notFound();
  return <OrderVy o={o} tillbaka={{ href: SIDA, namn: "Beställningar" }} sida={`${SIDA}/${o.id}`} personal egen={o.skapadAv === v.userId} andraVag={`${SIDA}/ny?order=${o.id}`} />;
}
