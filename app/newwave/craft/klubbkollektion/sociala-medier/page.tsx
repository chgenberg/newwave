import type { Metadata } from "next";
import { aktivtBolag } from "@/lib/konto/bolag";
import Link from "next/link";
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
    <div className="nw-page">
      <h1 className="nw-club-heading text-[26px] leading-tight text-[var(--club)] sm:text-[30px]">Klubbkollektion</h1>
      <SocialaStegrad design={data?.designs.map((d) => d.name).join(", ")} klubbar={data?.clubs} className="mt-4" />
      {data ? (
        <SocialaMedier initial={data} designIds={data.designs.map((d) => d.id)} stoppade={stoppade} utanInlagg={utan} />
      ) : (
        <div className="mt-6 rounded-[28px] bg-[var(--nw-soft)] p-6 sm:p-8">
          <p className="text-[15px] font-semibold text-[var(--nw-ink)]">{failed ? "Det som skapats gick inte att läsa just nu" : ids.length ? "Designen finns inte" : "Ingen kollektion är vald"}</p>
          <p className="mt-1 max-w-[56ch] text-[14px] text-[var(--nw-muted)]">
            {failed ? "Försök igen om en stund." : "Det här steget öppnas när en kollektion är godkänd. Gör en kollektion, eller öppna en design från Utskick."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/newwave/craft/klubbkollektion" className="nw-btn">
              Till klubbkollektionen
            </Link>
            <Link href="/newwave/craft/utskick" className="nw-btn nw-btn-ghost">
              Utskick
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
