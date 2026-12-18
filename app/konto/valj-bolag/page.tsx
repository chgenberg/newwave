import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KontoKort, ledtext, rubrik } from "@/components/konto/KontoKort";
import { ROLL_NAMN } from "@/lib/konto/roller";
import { INGEN_BEHORIGHET, inloggad, intern, loginSida } from "@/lib/konto/session";
import { valjBolag } from "../actions";

export const metadata: Metadata = { title: "Välj bolag · Next Wave", robots: { index: false } };

/** Den som arbetar i flera bolag väljer bolag efter inloggningen. Bolagens data visas aldrig samtidigt. */
export default async function ValjBolag({ searchParams }: { searchParams: Promise<{ till?: string }> }) {
  const till = intern((await searchParams).till) ?? "";
  const inne = await inloggad();
  if (!inne) redirect(loginSida(till));
  if (!inne.memberships.length) redirect(INGEN_BEHORIGHET);
  return (
    <KontoKort>
      <h1 className={rubrik}>Välj bolag</h1>
      <p className={ledtext}>Du arbetar i ett bolag i taget. Du kan byta när som helst under ditt namn uppe till höger.</p>
      <ul className="mt-6 space-y-2">
        {inne.memberships.map((m) => (
          <li key={m.companyId}>
            <form action={valjBolag}>
              <input type="hidden" name="bolag" value={m.companyId} />
              <input type="hidden" name="till" value={till} />
              <button
                type="submit"
                className={`flex h-16 w-full items-center justify-between rounded-2xl px-5 text-left transition ${m.companyId === inne.company?.id ? "bg-[#111] text-white" : "bg-[#F4F4F2] hover:bg-[#ECEBE7]"}`}
              >
                <span className="text-[16px] font-semibold">{m.companyName}</span>
                <span className={`text-[13.5px] ${m.companyId === inne.company?.id ? "text-white/70" : "text-[#6F6B63]"}`}>{ROLL_NAMN[m.role]}</span>
              </button>
            </form>
          </li>
        ))}
      </ul>
    </KontoKort>
  );
}
