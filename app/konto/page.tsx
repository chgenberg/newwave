import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KontoKort, knappLjus, ledtext, rubrik } from "@/components/konto/KontoKort";
import { kan, ROLL_NAMN } from "@/lib/konto/roller";
import { HEM, inloggad, loginSida } from "@/lib/konto/session";
import { loggaUt, valjBolag } from "./actions";

export const metadata: Metadata = { title: "Ditt konto · Next Wave", robots: { index: false } };

/** Kontot: vem man är, bolagen och rollerna, byte av bolag och utloggning. */
export default async function Konto() {
  const inne = await inloggad();
  if (!inne) redirect(loginSida("/konto"));
  const admin = kan(inne.role, "anvandare");
  return (
    <KontoKort>
      <h1 className={rubrik}>{inne.user.name || inne.user.email}</h1>
      {inne.user.name ? <p className={ledtext}>{inne.user.email}</p> : null}

      <h2 className="mt-7 text-[13px] font-semibold text-[#6F6B63]">Bolag</h2>
      <ul className="mt-2 space-y-2">
        {inne.memberships.map((m) => {
          const aktivt = m.companyId === inne.company?.id;
          return (
            <li key={m.companyId} className="flex h-16 items-center justify-between rounded-2xl bg-[#F4F4F2] px-5">
              <span>
                <span className="block text-[15px] font-semibold">{m.companyName}</span>
                <span className="block text-[13px] text-[#6F6B63]">
                  {ROLL_NAMN[m.role]}
                  {m.source === "entra" ? " · från Microsoft" : ""}
                </span>
              </span>
              {aktivt ? (
                <span className="text-[13px] font-semibold">Aktivt</span>
              ) : (
                <form action={valjBolag}>
                  <input type="hidden" name="bolag" value={m.companyId} />
                  <input type="hidden" name="till" value="/konto" />
                  <button type="submit" className="h-9 rounded-full bg-white px-4 text-[13.5px] font-semibold shadow-[inset_0_0_0_1px_rgba(17,17,17,0.16)] transition hover:shadow-[inset_0_0_0_1px_rgba(17,17,17,0.45)]">
                    Byt hit
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-7 space-y-2.5">
        {inne.company ? (
          <Link href={HEM} className={knappLjus}>
            Till {inne.company.name}
          </Link>
        ) : null}
        {admin ? (
          <Link href="/newwave/craft/anvandare" className={knappLjus}>
            Användare i {inne.company?.name}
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
