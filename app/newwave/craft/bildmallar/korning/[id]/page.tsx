import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatFor } from "@/lib/bildmallar/detalj";
import { hamtaKorning } from "@/lib/bildmallar/korning";
import { hamtaMall, utgangen } from "@/lib/bildmallar/mallar";
import { FORMAT, FORMATEN } from "@/lib/bildmallar/motor";
import { mallensMotiv, tarKorningensVal } from "@/lib/bildmallar/val";
import { valetsNamn } from "@/lib/bildmallar/valen";
import { behorig, far } from "@/lib/konto/atkomst";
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
  const val = mall && !tarKorningensVal(mall.ytor) ? null : await valetsNamn(k.design, vem.companyId);
  return (
    <Korning
      k={k}
      oga={<Link href={mall ? `/newwave/craft/bildmallar/${mall.id}` : "/newwave/craft/bildmallar"}>{mall?.namn ?? "Bildmallar"}</Link>}
      design={val ?? mallensMotiv(mall?.ytor ?? [])}
      format={(mall ? formatFor(mall, FORMATEN) : FORMATEN).map((f) => ({ id: f, namn: FORMAT[f].namn, matt: `${FORMAT[f].bredd} × ${FORMAT[f].hojd}` }))}
      kanGodkanna={far(vem, "godkanna")}
      utgangen={Boolean(mall && utgangen(mall))}
    />
  );
}
