import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Kundprislista } from "@/components/b2b/Kundprislista";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { productOptions } from "@/components/poc/craft/catalogOptions";
import { kundprislistor } from "@/lib/b2b/kundpris";
import { allaPriser, prisFor, villkor } from "@/lib/b2b/order";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { klubbarnasNamn } from "@/lib/konto/klubbsok";
import { kunder, KUNDTYP_NAMN } from "@/lib/konto/kund";
import { catalogProduct } from "@/lib/poc/catalog";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Kundpriser · Next Wave" };

const SIDA = "/newwave/craft/bestallningar/priser/kunder";

/** En kundprislista: vem den gäller, rabatten på bolagets priser och egna priser per artikel. */
export default async function KundprisSida({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await behorigPersonal("anvandare", `${SIDA}/${encodeURIComponent(id)}`);
  const [listor, alla, produkter, priser, vill] = await Promise.all([kundprislistor(v.companyId), kunder(v.companyId), productOptions({ bara: "nwg", egna: v.companyId }), allaPriser(v.companyId), villkor(v.companyId)]);
  const lista = listor.find((l) => l.id === id);
  if (!lista && id !== "ny") notFound();
  const egna = new Map(Object.entries(priser));
  // En mottagare har högst en lista: den som står i en annan visas med listans namn, och flyttas hit när man väljer den.
  const annan = new Map(listor.filter((l) => l.id !== id).flatMap((l) => l.mottagare.filter((m) => m.typ === "kund").map((m) => [m.id, l.namn])));
  const klubbIds = (lista?.mottagare ?? []).filter((m) => m.typ === "klubb").map((m) => m.id);
  const namn = await klubbarnasNamn(v.companyId, klubbIds);
  return (
    <div className="m-sida">
      <Sidhuvud
        oga={
          <Link href={SIDA} className="hover:text-[var(--m-ink)]">
            Kundpriser
          </Link>
        }
        titel={lista?.namn ?? "Ny prislista"}
      />
      <Kundprislista
        lista={lista ?? null}
        kunder={alla.map((k) => ({ id: k.id, namn: k.namn, typ: KUNDTYP_NAMN[k.typ], annan: annan.get(k.id) }))}
        klubbar={klubbIds.map((k) => namn.get(k) ?? { id: k, namn: k, ort: "" })}
        rader={produkter.map((p) => {
          const bas = prisFor(p.sku, catalogProduct(p.sku)?.priceSek ?? 0, egna, vill);
          return { sku: p.sku, namn: p.name, foto: p.photo, bas: bas.pris, basMin: bas.minQty, egen: p.egen || p.kind === "halsduk" };
        })}
      />
    </div>
  );
}
