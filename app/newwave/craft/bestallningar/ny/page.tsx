import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bestall } from "@/components/b2b/Bestall";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { farAndra, hamtaOrder, klubbarMedSortiment, sortiment, utanPriser, villkor } from "@/lib/b2b/order";
import { behorigPersonal, far } from "@/lib/konto/atkomst";
import { kunder } from "@/lib/konto/kund";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ny beställning · Next Wave" };

const SIDA = "/newwave/craft/bestallningar";
const CLUB = /^[a-z0-9-]{1,80}$/;

/** En ny beställning, eller ett utkast som ändras (`?order=`): först klubben, sedan sortimentet och sammanställningen. */
export default async function NyBestallning({ searchParams }: { searchParams: Promise<{ klubb?: string; order?: string; kund?: string }> }) {
  const p = await searchParams;
  const v = await behorigPersonal("bestalla", `${SIDA}/ny`);
  const utkast = p.order ? await hamtaOrder(p.order, v.companyId) : null;
  if (p.order && (!utkast || !farAndra(utkast))) notFound();
  const klubbId = utkast?.clubId ?? (CLUB.test(p.klubb ?? "") ? p.klubb : undefined);
  const klubbar = await klubbarMedSortiment(v.companyId);
  const klubb = klubbar.find((k) => k.id === klubbId);
  if (!klubb)
    return (
      <div className="m-sida">
        <Sidhuvud oga="Beställningar" titel="Ny beställning" />
        <section className="m-kort m-lista">
          <div className="m-list-huvud">
            <h2 className="m-rubrik2">Klubb</h2>
            <span className="m-dam">{klubbar.length} med sortiment</span>
          </div>
          {klubbar.length ? (
            <ul>
              {klubbar.map((k) => (
                <li key={k.id}>
                  <Link href={`${SIDA}/ny?klubb=${k.id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                    <span className="truncate font-semibold">{k.namn}</span>
                    <span className="m-dam">{k.produkter} produkter</span>
                    <span className="m-rund" aria-hidden>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-tomt">Ingen klubb har publicerade produkter än.</p>
          )}
        </section>
      </div>
    );
  // Ordern kan läggas för ett företag som har klubben: då gäller företagets priser, och de ser ordern i sin portal.
  const valbara = (await kunder(v.companyId)).filter((k) => k.klubbar.includes(klubb.id));
  const kundId = (p.kund === undefined ? utkast?.kundId : valbara.find((k) => k.id === p.kund)?.id) ?? null;
  const priser = far(v, "priser");
  const [rader, vill] = await Promise.all([sortiment(v.companyId, klubb.id, { kundId, partner: utkast?.kanal === "partner" }), villkor(v.companyId)]);
  const s = priser ? rader : rader.map((r) => ({ ...r, pris: null }));
  return (
    <div className="m-sida">
      <Sidhuvud
        oga={
          <Link href={`${SIDA}/ny`} className="hover:text-[var(--m-ink)]">
            Byt klubb
          </Link>
        }
        titel={utkast ? `Ändra ${utkast.number}` : klubb.namn}
      />
      <Bestall klubb={{ id: klubb.id, namn: klubb.namn }} sortiment={s} villkor={vill.villkor} utkast={utkast ? (priser ? utkast : utanPriser(utkast)) : undefined} sida={SIDA} ordrarBas={SIDA} priser={priser} kunder={valbara.map((k) => ({ id: k.id, namn: k.namn }))} kundId={kundId} />
    </div>
  );
}
