import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Forslagen } from "@/components/forslag/Lista";
import { inloggad } from "@/lib/konto/session";
import { saljare } from "@/lib/salj/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Förslag · Next Wave" };

/** Förslagen till kunderna (krav 14.3) och kundernas svar. `?klubb=` börjar ett nytt till klubben. */
export default async function PortalensForslag({ searchParams }: { searchParams: Promise<{ klubb?: string }> }) {
  const [s, p, inne] = await Promise.all([saljare("/portal/forslag"), searchParams, inloggad()]);
  if (typeof p.klubb === "string" && p.klubb) redirect(`/portal/forslag/ny?klubb=${encodeURIComponent(p.klubb)}`);
  return <Forslagen s={s} bas="/portal/forslag" oga={inne?.company?.name} />;
}
