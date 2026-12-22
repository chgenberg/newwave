import Link from "next/link";
import { notFound } from "next/navigation";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { sortiment } from "@/lib/b2b/order";
import { sokMottagare } from "@/lib/forslag/mottagare";
import { farNyKund, hamtaNyKund, MAX_MOCKUPER, nyaKunder } from "@/lib/forslag/nykund";
import { far } from "@/lib/konto/atkomst";
import { query } from "@/lib/poc/db";
import { minaKlubbar, type Saljare } from "@/lib/salj/atkomst";
import { klubbenFor } from "@/lib/salj/bild";
import { saljTexter } from "@/lib/salj/texter";
import { sprakFor, valutaFor } from "@/lib/sprak";
import { Mockuper } from "./Mockuper";
import { Mottagare, NyKund } from "./Mottagare";
import { NyttForslag } from "./NyttForslag";
import { forslagsvalen } from "./val";

/**
 * Ett nytt förslag: först vem det är till, sedan innehållet. En klubb med publicerade produkter får ett urval ur dem;
 * andra klubbar och nya kunder får mockuper av valda designer och plagg.
 */
export async function Nytt({ s, bas, klubb, kund, mockuper }: { s: Saljare; bas: string; klubb?: string; kund?: string; mockuper: boolean }) {
  const farSe = far(s.v, "priser");
  // Prislistan är i kronor: till en tysk klubb visas inga priser ur den, och då finns inget att välja.
  const priserFor = (land?: string | null) => farSe && valutaFor(land) === "SEK";
  const oga = (
    <Link href={klubb || kund ? `${bas}/ny` : bas} className="hover:text-[var(--m-ink)]">
      {klubb || kund ? "Nytt förslag" : "Förslag"}
    </Link>
  );
  if (kund) {
    const k = await hamtaNyKund(kund, s.v.companyId);
    if (!k || !farNyKund(k, s.insyn)) notFound();
    return (
      <div className="m-sida">
        <Sidhuvud oga={oga} titel={k.namn} />
        <Mockuper bas={bas} till={{ kund: k.id }} {...await forslagsvalen(s.v.companyId, { kund: k.id, profil: k.profil })} priser={priserFor(k.land)} max={MAX_MOCKUPER} />
      </div>
    );
  }
  if (klubb) {
    if (!(await minaKlubbar(s, [klubb])).length) notFound();
    const [rader, [reg]] = await Promise.all([
      // Bolagets prislista, som kunden ser den; inte partnerns egna priser.
      sortiment(s.v.companyId, klubb),
      query<{ namn: string }>("SELECT coalesce((SELECT coalesce(name, reg_name) FROM club_registry WHERE club_id = $1), (SELECT spec->'club'->>'name' FROM club_products WHERE club_id = $1 LIMIT 1), $1) AS namn", [klubb]),
    ]);
    const egna = rader.length > 0 && !mockuper;
    const land = (await klubbenFor(klubb))?.land;
    const priser = priserFor(land);
    return (
      <div className="m-sida">
        <Sidhuvud oga={oga} titel={reg.namn}>
          {rader.length ? (
            <nav className="m-val" aria-label="Innehåll">
              <Link href={`${bas}/ny?klubb=${klubb}`} aria-current={egna ? "page" : undefined}>
                Klubbens produkter
              </Link>
              <Link href={`${bas}/ny?klubb=${klubb}&mockuper=1`} aria-current={egna ? undefined : "page"}>
                Nya mockuper
              </Link>
            </nav>
          ) : null}
        </Sidhuvud>
        {egna ? <NyttForslag bas={bas} klubb={{ id: klubb, rubrik: saljTexter(sprakFor(land)).kollektionTill(reg.namn) }} sortiment={priser ? rader : rader.map((r) => ({ ...r, pris: null }))} priser={priser} /> : <Mockuper bas={bas} till={{ klubb }} {...await forslagsvalen(s.v.companyId, { klubb })} priser={priser} max={MAX_MOCKUPER} />}
      </div>
    );
  }
  const [start, kunder] = await Promise.all([sokMottagare(s, ""), nyaKunder(s.v.companyId, s.insyn)]);
  return (
    <div className="m-sida">
      <Sidhuvud oga={oga} titel="Nytt förslag">
        <NyKund bas={bas} />
      </Sidhuvud>
      <Mottagare bas={bas} start={start} kunder={kunder.filter((k) => !k.klubbId).map((k) => ({ id: k.id, namn: k.namn, typ: k.typ, forslag: k.forslag }))} sok={!s.insyn} />
    </div>
  );
}
