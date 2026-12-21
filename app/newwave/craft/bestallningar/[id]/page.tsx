import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OrderVy } from "@/components/b2b/OrderVy";
import { orderHandelser } from "@/lib/b2b/handelser";
import { SER_ORDRAR } from "@/lib/b2b/insyn";
import { farAndra, hamtaOrder } from "@/lib/b2b/order";
import { behorigPersonal, far } from "@/lib/konto/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Beställning · Next Wave" };

const SIDA = "/newwave/craft/bestallningar";
const KAN_AVBRYTAS = ["utkast", "att_godkanna", "nekad", "bekraftad", "avvikelse"];

export default async function Bestallning({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await behorigPersonal(SER_ORDRAR, `${SIDA}/${encodeURIComponent(id)}`);
  const o = await hamtaOrder(id, v.companyId);
  if (!o) notFound();
  const rattigheter = { personal: true, godkanna: far(v, "godkanna"), order: far(v, "order"), priser: far(v, "priser"), andra: far(v, "bestalla") && farAndra(o), avbryt: KAN_AVBRYTAS.includes(o.status) };
  return <OrderVy o={o} handelser={await orderHandelser(o.id)} tillbaka={{ href: SIDA, namn: "Beställningar" }} sida={`${SIDA}/${o.id}`} far={rattigheter} andraVag={`${SIDA}/ny?order=${o.id}`} />;
}
