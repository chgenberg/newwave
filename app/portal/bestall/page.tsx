import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Bestall } from "@/components/b2b/Bestall";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { hamtaOrder, sortiment, villkor } from "@/lib/b2b/order";
import { portalen } from "../klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ny beställning · Next Wave" };

/** Beställningen i portalen: bara klubbar man når, och bara egna utkast att ändra. */
export default async function PortalBestall({ searchParams }: { searchParams: Promise<{ klubb?: string; order?: string }> }) {
  const p = await searchParams;
  const { inne, sparr, klubbar } = await portalen("/portal/bestall");
  const utkast = p.order ? await hamtaOrder(p.order, inne.company.id, sparr) : null;
  if (p.order && (!utkast || utkast.status !== "utkast" || utkast.skapadAv !== inne.user.id)) notFound();
  const klubb = klubbar.find((k) => k.id === (utkast?.clubId ?? p.klubb)) ?? (klubbar.length === 1 ? klubbar[0] : undefined);
  if (!klubb) redirect("/portal");
  const [s, v] = await Promise.all([sortiment(inne.company.id, klubb.id), villkor(inne.company.id)]);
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
      <Bestall klubb={{ id: klubb.id, namn: klubb.namn }} sortiment={s} villkor={v.villkor} utkast={utkast ?? undefined} sida="/portal/ordrar" ordrarBas="/portal/ordrar" />
    </div>
  );
}
