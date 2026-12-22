import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Halsdukar } from "@/components/newwave/halsduk/Halsdukar";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { SER_HALSDUKAR } from "@/lib/halsduk/atkomst";
import { flodeslage } from "@/lib/halsduk/lage";
import { halsdukar } from "@/lib/halsduk/lager";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { nwgMiljo } from "@/lib/miljo";
import { SCARF_SKU } from "@/lib/poc/catalog";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Halsdukar · Next Wave" };

/** Bolagets sparade halsdukar (krav U1 2.4). Finns när en administratör slagit på halsduken för bolaget. */
export default async function Sida() {
  const v = await behorigPersonal(SER_HALSDUKAR, "/newwave/craft/halsdukar");
  if (!(await flodeslage(v.companyId)).halsduk) notFound();
  return (
    <div className="m-sida">
      <Sidhuvud oga="Skapa" titel="Halsdukar" />
      <Halsdukar lista={await halsdukar(v.companyId)} sku={SCARF_SKU} generator="/newwave/craft/halsdukar/generator" {...(nwgMiljo() ? {} : { agent: "/halsduk/agent" })} />
    </div>
  );
}
