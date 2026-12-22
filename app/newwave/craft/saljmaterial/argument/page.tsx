import type { Metadata } from "next";
import Link from "next/link";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { Argumenten, Uppgifterna } from "@/components/salj/Argumenten";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { argumentRader, MAX_ARGUMENT, MAX_ARGUMENT_TECKEN } from "@/lib/salj/argument";
import { SKRIVER } from "@/lib/salj/atkomst";
import { uppgifter } from "@/lib/salj/uppgifter";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Säljargument · Next Wave" };

/** Säljargumenten och uppgifterna som står i allt säljmaterial (krav 8.1). Administratören skriver dem. */
export default async function Saljargument() {
  const v = await behorigPersonal(SKRIVER, "/newwave/craft/saljmaterial/argument");
  const [rader, u] = await Promise.all([argumentRader(v.companyId), uppgifter(v.companyId)]);
  return (
    <div className="m-sida">
      <Sidhuvud
        oga={
          <Link href="/newwave/craft/saljmaterial" className="hover:text-[var(--m-ink)]">
            Säljmaterial
          </Link>
        }
        titel="Säljargument"
      >
        <Uppgifterna uppgifter={u} />
      </Sidhuvud>
      <Argumenten rader={rader} max={MAX_ARGUMENT} tecken={MAX_ARGUMENT_TECKEN} />
    </div>
  );
}
