import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KontoKort, knapp, knappLjus, ledtext, oga, rubrik } from "@/components/konto/KontoKort";
import { ROLL_NAMN } from "@/lib/konto/roller";
import { har, hemFor, inloggad, loginSida } from "@/lib/konto/session";
import { loggaUt, valjBolag } from "./actions";

export const metadata: Metadata = { title: "Ditt konto · Next Wave", robots: { index: false } };

/** Kontot: vem man är, bolagen och rollerna, byte av bolag och utloggning. */
export default async function Konto() {
  const inne = await inloggad();
  if (!inne) redirect(loginSida("/konto"));
  const admin = har(inne, "anvandare");
  return (
    <KontoKort>
      <p className={oga}>Konto</p>
      <h1 className={`${rubrik} wrap-anywhere`}>{inne.user.name || inne.user.email}</h1>
      {inne.user.name ? <p className={ledtext}>{inne.user.email}</p> : null}

      <div className="-mx-5 mt-2 sm:-mx-[30px]">
        <p className="m-oga-utan px-5 pb-2.5 sm:px-[30px]">Bolag</p>
        <ul className="border-b border-[var(--m-line)]">
          {inne.memberships.map((m) => {
            const aktivt = m.companyId === inne.company?.id;
            return (
              <li key={m.companyId} aria-current={aktivt ? "true" : undefined} className="m-rad grid-cols-[minmax(0,1fr)_auto] px-5 sm:px-[30px]">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{m.companyName}</span>
                  <span className="m-dam block">
                    {ROLL_NAMN[m.role]}
                    {m.source === "entra" ? " · från Microsoft" : ""}
                  </span>
                </span>
                {aktivt ? (
                  <span className="m-marke m-gron">Aktivt</span>
                ) : (
                  <form action={valjBolag}>
                    <input type="hidden" name="bolag" value={m.companyId} />
                    <input type="hidden" name="till" value="/konto" />
                    <button type="submit" className="m-knapp-tyst m-liten">
                      Byt hit
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="mt-2 grid gap-2.5">
        {inne.company ? (
          <Link href={hemFor(inne.role, inne.behorigheter)} className={knapp}>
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
