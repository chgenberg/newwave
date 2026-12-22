import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { klubbarMedProdukter } from "@/lib/bildmallar/korning";
import { hamtaMall, listaMallar, mallFoto, plaggfarg, TYP_NAMN, TYPER, utgangen } from "@/lib/bildmallar/mallar";
import { listaGrafik } from "@/lib/bildmallar/motiv";
import { bildvalen, typsnittsvalen } from "@/lib/bildmallar/valen";
import { behorig, far } from "@/lib/konto/atkomst";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { pocClub, registryClubs } from "@/lib/poc/build";
import { Verktyg } from "./Verktyg";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Bildmall · Next Wave" };

/** Verktyget för en bildmall: ytorna, motiven, maskerna och klippytan på fotot, förhandsbilden för en klubb och körningen. */
export default async function Bildmall({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const vem = await behorig("design", `/newwave/craft/bildmallar/${id}`);
  const mall = await hamtaMall(id, vem.companyId);
  if (!mall) notFound();
  const [medProdukter, val, typsnitt, grafik, mallar] = await Promise.all([klubbarMedProdukter(vem.companyId), bildvalen(vem.companyId), typsnittsvalen(vem.companyId), listaGrafik(vem.companyId), listaMallar(vem.companyId)]);
  // Bilden att arbeta mot: en klubb med produkter, annars bolagets första.
  const klubb = medProdukter[0] ?? (await tillatnaKlubbar(vem.companyId, (await registryClubs(vem.companyId)).map((r) => r[0])))[0];
  const [forsta, foto] = await Promise.all([klubb ? pocClub(klubb) : null, mallFoto(mall.id, vem.companyId)]);
  const plagg = foto ? Object.fromEntries(await Promise.all(mall.ytor.map(async (y) => [y.id, await plaggfarg(y, foto.data, mall.bredd, mall.hojd).catch(() => "")]))) : {};
  return (
    <Verktyg
      mall={mall}
      oga={<Link href="/newwave/craft/bildmallar">Bildmallar</Link>}
      typer={TYPER.map((t) => ({ id: t, namn: TYP_NAMN[t] }))}
      wordmarks={val}
      typsnitt={typsnitt}
      grafik={grafik}
      andraMallar={mallar.filter((m) => m.id !== mall.id && !m.grupp).map((m) => ({ id: m.id, namn: m.namn }))}
      plagg={plagg}
      medProdukter={medProdukter.length}
      klubb={forsta ? { id: forsta.id, namn: forsta.name, farger: forsta.colors } : null}
      utgangen={utgangen(mall)}
      kanGodkanna={far(vem, "godkanna")}
    />
  );
}
