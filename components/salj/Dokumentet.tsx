import Link from "next/link";
import { notFound } from "next/navigation";
import { sortiment } from "@/lib/b2b/order";
import { far } from "@/lib/konto/atkomst";
import { mittDokument, type Saljare } from "@/lib/salj/atkomst";
import { korttid, lankar, visning } from "@/lib/salj/delning";
import { innehallet } from "@/lib/salj/dokument";
import { medText, SLAG_NAMN, sidnamn } from "@/lib/salj/sidor";
import { Redigera } from "./Redigera";
import { sidhtml } from "./Ytan";

/** Ett säljblad, en katalog eller en presentation att titta på, ändra, ladda ner och dela. */
export async function Dokumentet({ s, id, bas }: { s: Saljare; id: string; bas: string }) {
  const d = await mittDokument(s, id);
  if (!d) notFound();
  const kalla = "klubbar" in d.kalla ? d.kalla.klubbar : [];
  const token = visning(d.id);
  const [i, delade, produkter] = await Promise.all([innehallet(d), lankar(d.id, d.companyId), Promise.all(kalla.map((k) => sortiment(d.companyId, k.id)))]);
  const namn = new Map(i.underlag.klubbar.map((k) => [k.id, k.namn]));
  return (
    <Redigera
      key={d.updatedAt}
      bas={bas}
      oga={
        <Link href={bas} className="hover:text-[var(--m-ink)]">
          {SLAG_NAMN[d.slag]}
        </Link>
      }
      dokument={{ id: d.id, titel: d.titel, slag: d.slag, pris: d.pris, forslag: "forslag" in d.kalla }}
      sidor={i.sidor.map((x) => {
        // Beställningens steg står i fältet, så att de går att skriva om.
        const steg = x.slag === "bestall" ? x.steg.join("\n") : "";
        return { id: x.id, namn: sidnamn(x), klubb: x.klubb, med: x.med, rubrik: x.rubrik, text: x.text || steg, medText: medText(x), forslag: { rubrik: x.forslag.rubrik, text: x.forslag.text || steg } };
      })}
      ytor={sidhtml(i.ytor, { token, dokument: d.id, utgar: korttid(), land: i.underlag.klubbar[0]?.land })}
      klubbar={kalla.map((k, n) => {
        // De valda först, i materialets ordning.
        const med = new Map(k.produkter.map((p, o) => [p, o]));
        const rader = [...produkter[n]].sort((a, b) => (med.get(a.clubProductId) ?? 1e6) - (med.get(b.clubProductId) ?? 1e6));
        return { id: k.id, namn: namn.get(k.id) ?? k.id, produkter: rader.map((r) => ({ id: r.clubProductId, titel: r.title, kollektion: r.designName, bild: (r.mockupUrl ?? "").replace("&s=800", "&s=480"), med: med.has(r.clubProductId) })) };
      })}
      lankar={delade}
      filer={`/api/v1/salj/${token}`}
      priser={far(s.v, "priser")}
    />
  );
}
