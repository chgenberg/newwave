import type { Metadata } from "next";
import Link from "next/link";
import { Fargpaket, Garnval, Nivaer } from "@/components/newwave/halsduk/Garner";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { bolagetsNivaer, bolagetsPaket, bolagetsVal } from "@/lib/halsduk/paket";
import { behorigPersonal } from "@/lib/konto/atkomst";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Garner och nivåer · Next Wave" };

/** Stickeriets garner för halsduken i klubbflödet (krav U1 2): färgpaketen, nivåerna, och vilka som gäller för nya halsdukar. */
export default async function Garner() {
  const v = await behorigPersonal("anvandare", "/newwave/craft/bolag/garn");
  const [paket, nivaer, val] = await Promise.all([bolagetsPaket(v.companyId), bolagetsNivaer(v.companyId), bolagetsVal(v.companyId)]);
  return (
    <div className="m-sida">
      <Sidhuvud oga="Inställningar" titel="Garner och nivåer">
        <Link href="/newwave/craft/bolag" className="m-knapp-tyst">
          Bolaget
        </Link>
      </Sidhuvud>
      <Garnval key={JSON.stringify([val, paket.map((p) => p.id), nivaer])} paket={paket} nivaer={nivaer} val={val} />
      <Fargpaket paket={paket} />
      <Nivaer nivaer={nivaer} paket={paket} />
    </div>
  );
}
