import type { Metadata } from "next";
import Link from "next/link";
import { KontoKort, knapp, knappLjus, ledtext, oga, rubrik } from "@/components/konto/KontoKort";
import { isBehorighet } from "@/lib/konto/roller";
import { hemFor, inloggad } from "@/lib/konto/session";
import { loggaUt } from "../actions";

export const metadata: Metadata = { title: "Ingen behörighet · Next Wave", robots: { index: false } };

const VAD: Record<string, string> = {
  anvandare: "ändra användare och inställningar",
  design: "skapa och ändra designer",
  register: "ändra klubbregistret",
  godkanna: "godkänna",
  publicera: "publicera",
  order: "se order",
  bestalla: "beställa",
  salj: "arbeta som säljare",
  rapporter: "se rapporter",
  priser: "se priser",
};

export default async function IngenBehorighet({ searchParams }: { searchParams: Promise<{ behov?: string }> }) {
  const behov = (await searchParams).behov;
  const inne = await inloggad();
  const text = !inne?.memberships.length
    ? "Ditt konto har ingen roll i något bolag ännu. Be en administratör i ditt bolag om åtkomst."
    : isBehorighet(behov)
      ? `Du får inte ${VAD[behov]} i ${inne.company?.name ?? "bolaget"}. Be en administratör om behörigheten.`
      : "Din roll ger inte åtkomst till sidan.";
  return (
    <KontoKort>
      <p className={oga}>Konto</p>
      <h1 className={rubrik}>Ingen behörighet</h1>
      <p className={ledtext}>{text}</p>
      <div className="mt-2 grid gap-2.5">
        {inne?.company ? (
          <Link href={hemFor(inne.role, inne.behorigheter)} className={knapp}>
            Till {inne.company.name}
          </Link>
        ) : null}
        {inne?.memberships.length ? (
          <Link href="/konto" className={inne.company ? knappLjus : knapp}>
            Ditt konto
          </Link>
        ) : null}
        <form action={loggaUt}>
          <button type="submit" className={knappLjus}>
            Logga ut
          </button>
        </form>
      </div>
    </KontoKort>
  );
}
