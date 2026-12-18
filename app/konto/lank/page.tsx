import type { Metadata } from "next";
import Link from "next/link";
import { KontoKort, knapp, lank, ledtext, rubrik } from "@/components/konto/KontoKort";
import { lankensAnvandare } from "@/lib/konto/repo";
import { LOGIN_SIDA } from "@/lib/konto/session";
import { loggaInMedLank } from "../actions";

export const metadata: Metadata = { title: "Logga in · Next Wave", robots: { index: false } };

/**
 * Sidan bakom länken i mejlet. Den visar vem länken gäller och loggar in först när knappen trycks: e-postfilter
 * öppnar länkar automatiskt, och då ska länken inte vara förbrukad när användaren själv klickar.
 */
export default async function Lank({ searchParams }: { searchParams: Promise<{ nyckel?: string; ogiltig?: string }> }) {
  const sp = await searchParams;
  const user = sp.nyckel && !sp.ogiltig ? await lankensAnvandare(sp.nyckel).catch(() => null) : null;
  if (!user)
    return (
      <KontoKort>
        <h1 className={rubrik}>Länken gäller inte längre</h1>
        <p className={ledtext}>Den har redan använts eller är äldre än 20 minuter. Be om en ny.</p>
        <Link href={LOGIN_SIDA} className={`mt-6 ${knapp}`}>
          Till inloggningen
        </Link>
      </KontoKort>
    );
  return (
    <KontoKort>
      <h1 className={rubrik}>Logga in</h1>
      <p className={ledtext}>
        Som <span className="font-semibold text-[#111]">{user.email}</span>
      </p>
      <form action={loggaInMedLank} className="mt-6">
        <input type="hidden" name="nyckel" value={sp.nyckel} />
        <button type="submit" className={knapp}>
          Logga in
        </button>
      </form>
      <p className="mt-5 text-center">
        <Link href={LOGIN_SIDA} className={lank}>
          Inte du? Logga in med en annan adress
        </Link>
      </p>
    </KontoKort>
  );
}
