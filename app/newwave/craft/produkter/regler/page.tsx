import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { egnaFor, kategorierFor, laddaEgna, reglerFor } from "@/lib/egna/lager";
import { REGELFORSLAG, REGELTEKNIKER, TEKNIK_NAMN } from "@/lib/egna/typer";
import { behorig } from "@/lib/konto/atkomst";
import { KATEGORI_NAMN as GRUPPNAMN } from "@/lib/oversikt/kategori";
import { Kategorirad, NyKategori, Regelrad } from "./Delar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Kategorier och regler · Next Wave" };

/**
 * Teknikernas regler och bolagets kategorier (krav U2 5.2–5.3). Reglerna är våra förslag tills en administratör har
 * fått dem bekräftade av New Wave; de gäller bolagets egna produkter.
 */
export default async function Regler() {
  const v = await behorig("anvandare", "/newwave/craft/produkter/regler");
  await laddaEgna();
  const [kategorier, mina, produkter] = [kategorierFor(v.companyId), reglerFor(v.companyId), await egnaFor(v.companyId)];
  const namn = new Map(kategorier.map((k) => [k.id, k.namn]));
  const status = (r: (typeof mina)[number] | undefined) => (!r ? "forslag" : r.bekraftadAv ? "bekraftad" : "andrad") as "forslag" | "bekraftad" | "andrad";
  const rader = REGELTEKNIKER.flatMap((t) => {
    const allman = mina.find((r) => r.teknik === t && !r.kategori);
    return [{ teknik: t, kategori: "", regel: allman?.data ?? REGELFORSLAG[t], status: status(allman) }, ...mina.filter((r) => r.teknik === t && r.kategori && namn.has(r.kategori)).map((r) => ({ teknik: t, kategori: r.kategori, regel: r.data, status: status(r) }))];
  });
  return (
    <div className="m-sida">
      <Sidhuvud oga={<Link href="/newwave/craft/produkter">Produkter</Link>} titel="Kategorier och regler">
        <NyKategori grupper={Object.entries(GRUPPNAMN).map(([id, n]) => ({ id, namn: n }))} tekniker={REGELTEKNIKER.map((t) => ({ id: t, namn: TEKNIK_NAMN[t] }))} />
      </Sidhuvud>
      <Kort rubrik="Regler för tekniken">
        <ul>
          {rader.map((r) => (
            <Regelrad key={`${r.teknik}-${r.kategori}-${r.status}-${JSON.stringify(r.regel)}`} {...r} namn={TEKNIK_NAMN[r.teknik]} kategorinamn={namn.get(r.kategori) ?? ""} kategorier={kategorier.filter((k) => k.tekniker.includes(r.teknik)).map((k) => ({ id: k.id, namn: k.namn }))} />
          ))}
        </ul>
      </Kort>
      <Kort rubrik="Kategorier" slut={<span className="m-antal">{kategorier.length}</span>}>
        <ul>
          {kategorier.map((k) => (
            <Kategorirad key={k.id} id={k.id} namn={k.namn} rad={k.tekniker.map((t) => TEKNIK_NAMN[t]).join(" · ")} grupp={GRUPPNAMN[k.grupp]} antal={produkter.filter((p) => p.data.kategori === k.id).length} egen={k.egen} />
          ))}
        </ul>
      </Kort>
    </div>
  );
}
