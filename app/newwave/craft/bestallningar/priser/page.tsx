import type { Metadata } from "next";
import Link from "next/link";
import { Prislista } from "@/components/b2b/Prislista";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { productOptions } from "@/components/poc/craft/catalogOptions";
import { allaPriser, villkor } from "@/lib/b2b/order";
import { behorig } from "@/lib/konto/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Prislista · Next Wave" };

const SIDA = "/newwave/craft/bestallningar";

/** Bolagets prislista för beställningarna (krav 11.2): à-priset och minsta antal per artikel, exklusive moms. */
export default async function Priser() {
  const v = await behorig("anvandare", `${SIDA}/priser`);
  const [produkter, priser, vill] = await Promise.all([productOptions({ bara: "nwg" }), allaPriser(v.companyId), villkor(v.companyId)]);
  return (
    <div className="m-sida">
      <Sidhuvud
        oga={
          <Link href={SIDA} className="hover:text-[var(--m-ink)]">
            Beställningar
          </Link>
        }
        titel="Prislista"
      />
      <Prislista sida={SIDA} standardMin={vill.minQty} rader={produkter.map((p) => ({ sku: p.sku, namn: p.name, foto: p.photo, pris: priser[p.sku]?.pris ?? null, minQty: priser[p.sku]?.minQty ?? vill.minQty }))} />
    </div>
  );
}
