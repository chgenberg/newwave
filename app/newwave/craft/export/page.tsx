import type { Metadata } from "next";
import { Exporter } from "@/components/koppling/Exporter";
import { aktivtBolag } from "@/lib/konto/bolag";
import { kan } from "@/lib/konto/roller";
import { inloggad } from "@/lib/konto/session";
import { exportDagar, exporter } from "@/lib/koppling/export";
import { requireRole } from "@/lib/poc/auth";
import { getDesign } from "@/lib/poc/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Export · Next Wave" };

const SIDA = "/newwave/craft/export";

/** Exporten av en design eller av allt i bolaget: startas här, går i bakgrunden och laddas ner i delar. */
export default async function Export({ searchParams }: { searchParams: Promise<{ design?: string | string[] }> }) {
  await requireRole("craft", SIDA);
  const bolag = await aktivtBolag(SIDA);
  const inne = await inloggad();
  const admin = !inne || kan(inne.role, "anvandare");
  const { design } = await searchParams;
  const vald = typeof design === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(design) ? await getDesign(design, bolag) : null;
  return <Exporter start={await exporter(bolag, admin)} admin={admin} design={vald ? { id: vald.id, namn: vald.name } : undefined} dagar={exportDagar()} />;
}
