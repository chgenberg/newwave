import type { Metadata } from "next";
import { Forslaget } from "@/components/forslag/Forslaget";
import { saljarePersonal } from "@/lib/salj/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Förslag · Next Wave" };

export default async function EttForslag({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await saljarePersonal(`/newwave/craft/forslag/${encodeURIComponent(id)}`);
  return <Forslaget s={s} id={id} bas="/newwave/craft/forslag" />;
}
