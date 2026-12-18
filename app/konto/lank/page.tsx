import type { Metadata } from "next";
import Link from "next/link";
import { KontoKort, knapp, lank, ledtext, oga, rubrik } from "@/components/konto/KontoKort";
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
        <p className={oga}>Konto</p>
        <h1 className={rubrik}>Länken gäller inte längre</h1>
        <p className={ledtext}>Den har använts eller är äldre än 20 minuter.</p>
        <Link href={LOGIN_SIDA} className={`mt-1.5 ${knapp}`}>
          Be om en ny länk
        </Link>
      </KontoKort>
    );
  return (
    <KontoKort
      under={
        <Link href={LOGIN_SIDA} className={lank}>
          Inte du? Logga in med en annan adress
        </Link>
      }
    >
      <p className={oga}>Konto</p>
      <h1 className={rubrik}>Logga in</h1>
      <p className="m-0 text-[15px] font-semibold wrap-anywhere">{user.email}</p>
      <form action={loggaInMedLank} className="mt-1.5">
        <input type="hidden" name="nyckel" value={sp.nyckel} />
        <button type="submit" className={knapp}>
          Logga in
        </button>
      </form>
    </KontoKort>
  );
}
