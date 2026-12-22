import type { Metadata } from "next";
import { Dokumentet } from "@/components/salj/Dokumentet";
import { saljarePersonal } from "@/lib/salj/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Säljmaterial · Next Wave" };

export default async function Saljdokument({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await saljarePersonal(`/newwave/craft/saljmaterial/${encodeURIComponent(id)}`);
  return <Dokumentet s={s} id={id} bas="/newwave/craft/saljmaterial" />;
}
