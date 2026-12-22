import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Bestall } from "@/components/b2b/Bestall";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { farAndra, hamtaOrder, utanPriser, villkor } from "@/lib/b2b/order";
import { far } from "@/lib/konto/atkomst";
import { kunder } from "@/lib/konto/kund";
import { kravBehorighet } from "@/lib/konto/session";
import { portalen, sortimentFor } from "../klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ny beställning · Next Wave" };

/** Beställningen i portalen: bara klubbar man når, och bara egna (eller företagets) utkast och ordrar att rätta. */
export default async function PortalBestall({ searchParams }: { searchParams: Promise<{ klubb?: string; order?: string; kund?: string }> }) {
  const p = await searchParams;
  await kravBehorighet("bestalla", "/portal/bestall");
  const { v, insyn, klubbar } = await portalen("/portal/bestall");
  const utkast = p.order ? await hamtaOrder(p.order, v.companyId, insyn) : null;
  if (p.order && (!utkast || !farAndra(utkast, insyn))) notFound();
  const klubb = klubbar.find((k) => k.id === (utkast?.clubId ?? p.klubb)) ?? (klubbar.length === 1 ? klubbar[0] : undefined);
  if (!klubb) redirect("/portal");
  // Säljaren kan lägga ordern för ett företag med klubben; en partner och en klubb beställer alltid för sitt eget.
  const valbara = insyn && insyn.roll !== "saljare" ? [] : (await kunder(v.companyId)).filter((k) => k.klubbar.includes(klubb.id));
  const vald = p.kund === undefined ? utkast?.kundId : valbara.find((k) => k.id === p.kund)?.id;
  const kundId = insyn && insyn.roll !== "saljare" ? (utkast ? (utkast.kundId ?? null) : insyn.kundId) : (vald ?? null);
  const [s, vill] = await Promise.all([sortimentFor(v, klubb.id, kundId), villkor(v.companyId)]);
  const priser = far(v, "priser");
  return (
    <div className="m-sida">
      <Sidhuvud
        oga={
          klubbar.length > 1 ? (
            <Link href="/portal" className="hover:text-[var(--m-ink)]">
              Byt klubb
            </Link>
          ) : (
            "Ny beställning"
          )
        }
        titel={utkast ? `Ändra ${utkast.number}` : klubb.namn}
      />
      <Bestall klubb={{ id: klubb.id, namn: klubb.namn }} sortiment={s} villkor={vill.villkor} utkast={utkast ? (priser ? utkast : utanPriser(utkast)) : undefined} sida="/portal/ordrar" ordrarBas="/portal/ordrar" priser={priser} kunder={valbara.map((k) => ({ id: k.id, namn: k.namn }))} kundId={kundId} />
    </div>
  );
}
