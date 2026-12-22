import type { Metadata } from "next";
import { PrisHuvud } from "@/components/b2b/PrisHuvud";
import { Prislista } from "@/components/b2b/Prislista";
import { productOptions } from "@/components/poc/craft/catalogOptions";
import { allaPriser, prisFor, villkor } from "@/lib/b2b/order";
import { behorigPersonal } from "@/lib/konto/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Prislista · Next Wave" };

const SIDA = "/newwave/craft/bestallningar";

/** Bolagets prislista för beställningarna (krav 11.2): à-priset och minsta antal per artikel, exklusive moms. */
export default async function Priser() {
  const v = await behorigPersonal("anvandare", `${SIDA}/priser`);
  const [produkter, priser, vill] = await Promise.all([productOptions({ bara: "nwg", egna: v.companyId }), allaPriser(v.companyId), villkor(v.companyId)]);
  // En egen produkt (lib/egna) och stickeriets halsduk har utan pris i listan klubbshoppens pris med rabatten; New Wave
  // sätter inget på dem.
  const eget = (p: (typeof produkter)[number]) => {
    const { pris } = prisFor(p.sku, p.priceSek, new Map(), vill);
    return pris === null ? "Saknas" : String(pris);
  };
  return (
    <div className="m-sida">
      <PrisHuvud flik="" />
      <Prislista sida={SIDA} standardMin={vill.minQty} rader={produkter.map((p) => ({ sku: p.sku, namn: p.name, foto: p.photo, pris: priser[p.sku]?.pris ?? null, minQty: priser[p.sku]?.minQty ?? vill.minQty, ...(p.egen || p.kind === "halsduk" ? { tomt: eget(p) } : {}) }))} />
    </div>
  );
}
