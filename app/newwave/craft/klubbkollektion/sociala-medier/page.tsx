import type { Metadata } from "next";
import { aktivtBolag } from "@/lib/konto/bolag";
import Link from "next/link";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { SocialaMedier, SocialaStegrad } from "@/components/poc/craft/SocialaMedier";
import { designIdsOf, OVERSIKT_SIDA, oversikt } from "@/components/poc/craft/socialaOversikt";
import { requireRole } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Klubbkollektion · Sociala medier" };

const HAR = "/newwave/craft/klubbkollektion/sociala-medier";

/**
 * Steg 6 i klubbkollektionen, sidan som öppnas när en kollektion är godkänd: `?design=<id>[,<id>…]` (högst tolv),
 * från guiden också `&stoppade=<antal>` (produkter som bildgranskaren stoppade) och `&utan=1` (inga inlägg valdes).
 * Visar det som skapats klubb för klubb – fotografierna, produkterna i 3D, storyn, affischen och texterna – och vägen
 * vidare till Utskick. Går att ladda om och länka till.
 */
export default async function SocialaMedierSida({ searchParams }: { searchParams: Promise<{ design?: string | string[]; stoppade?: string | string[]; utan?: string | string[] }> }) {
  const p = await searchParams;
  const en = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const ids = designIdsOf(p.design);
  // Från guiden: hur många produkter bildgranskaren stoppade (de skapades inte), och att Craft valde bort inläggen.
  const stoppade = /^\d{1,6}$/.test(en(p.stoppade)) ? Number(en(p.stoppade)) : 0;
  const utan = en(p.utan) === "1";
  const har = new URLSearchParams([...(ids.length ? [["design", ids.join(",")]] : []), ...(stoppade ? [["stoppade", String(stoppade)]] : []), ...(utan ? [["utan", "1"]] : [])]);
  await requireRole("craft", `${HAR}${har.size ? `?${har}` : ""}`);
  let data: Awaited<ReturnType<typeof oversikt>> = null;
  let failed = false;
  if (ids.length) {
    try {
      data = await oversikt(ids, { limit: OVERSIKT_SIDA, bolag: await aktivtBolag(`${HAR}${har.size ? `?${har}` : ""}`) });
    } catch (e) {
      console.error("craft/klubbkollektion/sociala-medier", ids.join(","), e instanceof Error ? e.message : e);
      failed = true;
    }
  }
  return (
    <div className="m-sida">
      <Sidhuvud oga="Skapa" titel="Klubbkollektion" />
      <div className="m-verktyg">
        <SocialaStegrad design={data?.designs.map((d) => d.name).join(", ")} klubbar={data?.clubs} />
      </div>
      {data ? (
        <SocialaMedier initial={data} designIds={data.designs.map((d) => d.id)} stoppade={stoppade} utanInlagg={utan} />
      ) : (
        <section className="m-kort m-upp flex flex-col gap-4 px-6 py-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className={failed ? "m-fel text-[15px]" : "text-[15px] font-bold"} role={failed ? "alert" : undefined}>
              {failed ? "Det som skapats gick inte att läsa just nu" : ids.length ? "Designen finns inte" : "Ingen kollektion är vald"}
            </p>
            {failed ? <p className="m-dam mt-1">Försök igen om en stund.</p> : null}
          </div>
          <Link href="/newwave/craft/utskick" className="m-knapp-tyst shrink-0 self-start sm:self-auto">
            Utskick
          </Link>
        </section>
      )}
    </div>
  );
}
