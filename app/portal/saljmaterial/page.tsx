import type { Metadata } from "next";
import { Saljmaterialet } from "@/components/salj/Lista";
import { inloggad } from "@/lib/konto/session";
import { saljare } from "@/lib/salj/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Säljmaterial · Next Wave" };

/** Säljarens säljblad, kataloger och presentationer för de egna klubbarna (krav 8.1 och 14.3). */
export default async function PortalensSaljmaterial({ searchParams }: { searchParams: Promise<{ klubb?: string }> }) {
  const [s, p, inne] = await Promise.all([saljare("/portal/saljmaterial"), searchParams, inloggad()]);
  return <Saljmaterialet s={s} bas="/portal/saljmaterial" oga={inne?.company?.name} forval={p.klubb} />;
}
