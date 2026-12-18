import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KontoKort, knappLjus, lank, ledtext, MicrosoftMark, rubrik } from "@/components/konto/KontoKort";
import { entraFinns } from "@/lib/konto/entra";
import { efterInloggning, inloggad, intern, kontonKravs } from "@/lib/konto/session";
import { LankForm } from "./LankForm";

export const metadata: Metadata = { title: "Logga in · Next Wave", robots: { index: false } };

const FEL: Record<string, string> = {
  "ingen-roll": "Ditt konto har ingen roll i Next Wave ännu. Be en administratör i ditt bolag om åtkomst.",
  epost: "Microsoft skickade ingen e-postadress för kontot. Be IT-avdelningen kontrollera kontot.",
  svar: "Inloggningen hos Microsoft gick inte igenom. Försök igen.",
  tillstand: "Inloggningen tog för lång tid eller startades i en annan flik. Försök igen.",
};

/** Inloggningen med personligt konto: Microsoft (när det är inställt) eller en länk till e-posten. */
export default async function LoggaIn({ searchParams }: { searchParams: Promise<{ till?: string; fel?: string }> }) {
  const sp = await searchParams;
  const till = intern(sp.till);
  const inne = await inloggad();
  if (inne?.company) redirect(efterInloggning(inne, till));
  const microsoft = entraFinns();
  const fel = sp.fel ? (FEL[sp.fel] ?? FEL.svar) : null;

  return (
    <KontoKort>
      <h1 className={rubrik}>Logga in</h1>
      <p className={ledtext}>{microsoft ? "Med ditt Microsoft-konto, eller med en länk till din e-post." : "Vi skickar en länk till din e-post."}</p>
      {fel ? (
        <p role="alert" className="mt-5 rounded-2xl bg-[#FDF1F0] px-4 py-3 text-[14px] leading-[1.45] text-[#B42318]">
          {fel}
        </p>
      ) : null}
      {microsoft ? (
        <>
          <a href={`/konto/entra${till ? `?${new URLSearchParams({ till })}` : ""}`} className={`mt-6 ${knappLjus}`}>
            <MicrosoftMark />
            Logga in med Microsoft
          </a>
          <div className="my-6 flex items-center gap-3 text-[12.5px] text-[#9A968D]">
            <span className="h-px flex-1 bg-[#EDECE8]" />
            eller med e-post
            <span className="h-px flex-1 bg-[#EDECE8]" />
          </div>
        </>
      ) : (
        <div className="mt-6" />
      )}
      <LankForm till={till ?? ""} />
      {!kontonKravs() ? (
        <p className="mt-6 border-t border-[#EDECE8] pt-5 text-center">
          <Link href={`/logga-in?${new URLSearchParams({ roll: "craft", ...(till ? { next: till } : {}) })}`} className={lank}>
            Logga in med Crafts gemensamma lösenord
          </Link>
        </p>
      ) : null}
    </KontoKort>
  );
}
