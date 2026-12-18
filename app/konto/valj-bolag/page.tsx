import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KontoKort, oga, rubrik } from "@/components/konto/KontoKort";
import { ROLL_NAMN } from "@/lib/konto/roller";
import { INGEN_BEHORIGHET, inloggad, intern, loginSida } from "@/lib/konto/session";
import { valjBolag } from "../actions";

export const metadata: Metadata = { title: "Välj bolag · Next Wave", robots: { index: false } };

const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Den som arbetar i flera bolag väljer bolag efter inloggningen. Bolagens data visas aldrig samtidigt. */
export default async function ValjBolag({ searchParams }: { searchParams: Promise<{ till?: string }> }) {
  const till = intern((await searchParams).till) ?? "";
  const inne = await inloggad();
  if (!inne) redirect(loginSida(till));
  if (!inne.memberships.length) redirect(INGEN_BEHORIGHET);
  return (
    <KontoKort>
      <p className={oga}>Konto</p>
      <h1 className={rubrik}>Välj bolag</h1>
      <ul className="-mx-5 -mb-6 mt-1.5 sm:-mx-[30px] sm:-mb-[30px]">
        {inne.memberships.map((m) => {
          const aktivt = m.companyId === inne.company?.id;
          return (
            <li key={m.companyId} className="last:[&_button]:rounded-b-[var(--m-r)]">
              <form action={valjBolag}>
                <input type="hidden" name="bolag" value={m.companyId} />
                <input type="hidden" name="till" value={till} />
                <button type="submit" aria-current={aktivt ? "true" : undefined} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px] px-5 sm:px-[30px]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{m.companyName}</span>
                    <span className="m-dam block">{ROLL_NAMN[m.role]}</span>
                  </span>
                  <span className="m-rund">
                    <Pil />
                  </span>
                </button>
              </form>
            </li>
          );
        })}
      </ul>
    </KontoKort>
  );
}
