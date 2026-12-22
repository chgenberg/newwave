import type { Metadata } from "next";
import { Dokumentet } from "@/components/salj/Dokumentet";
import { saljare } from "@/lib/salj/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Säljmaterial · Next Wave" };

export default async function PortalensDokument({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await saljare(`/portal/saljmaterial/${encodeURIComponent(id)}`);
  return <Dokumentet s={s} id={id} bas="/portal/saljmaterial" />;
}
