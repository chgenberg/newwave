import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KontoKort, knappLjus, lank, MicrosoftMark, oga, rubrik } from "@/components/konto/KontoKort";
import { entraFinns } from "@/lib/konto/entra";
import { efterInloggning, inloggad, intern, kontonKravs, PORTAL } from "@/lib/konto/session";
import { nwgMiljo } from "@/lib/miljo";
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
    <KontoKort
      under={
        !kontonKravs() && !till?.startsWith(PORTAL) ? (
          <Link href={`/logga-in?${new URLSearchParams({ roll: "craft", ...(till ? { next: till } : {}) })}`} className={lank}>
            Logga in med Crafts gemensamma lösenord
          </Link>
        ) : nwgMiljo() ? (
          <Link href="/logga-in" className={lank}>
            Stickeriet och tryckeriet
          </Link>
        ) : null
      }
    >
      <p className={oga}>Konto</p>
      <h1 className={rubrik}>Logga in</h1>
      {fel ? (
        <p role="alert" className="m-fel rounded-[var(--m-r-sm)] bg-[var(--m-danger-bg)] px-3.5 py-2.5">
          {fel}
        </p>
      ) : null}
      {microsoft ? (
        <>
          <a href={`/konto/entra${till ? `?${new URLSearchParams({ till })}` : ""}`} className={`mt-1.5 ${knappLjus}`}>
            <MicrosoftMark />
            Logga in med Microsoft
          </a>
          <div className="m-oga-utan flex items-center gap-3">
            <span className="h-px flex-1 bg-[var(--m-line)]" />
            eller
            <span className="h-px flex-1 bg-[var(--m-line)]" />
          </div>
        </>
      ) : null}
      <LankForm till={till ?? ""} />
    </KontoKort>
  );
}
