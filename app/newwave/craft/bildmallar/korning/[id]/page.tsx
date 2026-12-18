import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hamtaKorning } from "@/lib/bildmallar/korning";
import { hamtaMall } from "@/lib/bildmallar/mallar";
import { FORMAT, FORMATEN } from "@/lib/bildmallar/motor";
import { behorig } from "@/lib/konto/atkomst";
import { kan } from "@/lib/konto/roller";
import { TEMPLATES } from "@/lib/newwave/wordmark/templates";
import { Korning } from "./Korning";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Körning · Bildmallar · Next Wave" };

/** En körning (krav 16.8–16.9): bilden per klubb med undantagen, godkännandet och exporten i formaten. */
export default async function KorningSida({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const vem = await behorig("design", `/newwave/craft/bildmallar/korning/${id}`);
  const k = await hamtaKorning(id, vem.companyId);
  if (!k) notFound();
  const mall = await hamtaMall(k.templateId, vem.companyId);
  const wm = k.design.wordmark ? (TEMPLATES.find((t) => t.id === k.design.wordmark)?.name ?? k.design.wordmark) : null;
  return (
    <Korning
      k={k}
      oga={<Link href={mall ? `/newwave/craft/bildmallar/${mall.id}` : "/newwave/craft/bildmallar"}>{mall?.namn ?? "Bildmallar"}</Link>}
      design={wm ?? "Märket"}
      format={FORMATEN.map((f) => ({ id: f, namn: FORMAT[f].namn, matt: `${FORMAT[f].bredd} × ${FORMAT[f].hojd}` }))}
      kanGodkanna={vem.roll === null || kan(vem.roll, "godkanna")}
    />
  );
}
