import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KontoKort, lank } from "@/components/konto/KontoKort";
import { finnsKonton } from "@/lib/konto/repo";
import { kontonKravs, loginSida } from "@/lib/konto/session";
import { currentRoles, internalPath, isRole, ROLE_NAME, ROLES } from "@/lib/poc/auth";
import { logoutAction } from "./actions";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Logga in · POC-flödet", robots: { index: false } };

const LABEL = { craft: "Craft", stickeri: "Stickeriet", tryckeri: "Tryckeriet" } as const;

/** Inloggningen per roll: `?roll=craft|stickeri|tryckeri&next=<sida>`. Är rollen redan inloggad går man direkt vidare. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ roll?: string; next?: string }> }) {
  const sp = await searchParams;
  // Med KONTON=pa gäller inte Crafts lösenord: personalen loggar in med konto, och här finns bara producenterna.
  const valbara = ROLES.filter((id) => id !== "craft" || !kontonKravs());
  const role = isRole(sp.roll) && valbara.includes(sp.roll) ? sp.roll : valbara[0];
  const next = internalPath(sp.next) ?? "";
  const roles = await currentRoles();
  if (next && sp.roll === role && roles.includes(role)) redirect(next);

  return (
    <KontoKort
      hem={null}
      under={
        kontonKravs() || (await finnsKonton()) ? (
          <Link href={loginSida(next)} className={lank}>
            Logga in med ditt konto
          </Link>
        ) : null
      }
    >
      <LoginForm roles={valbara.map((id) => ({ id, name: ROLE_NAME[id], label: LABEL[id] }))} initial={role} next={next} />
      {roles.length ? (
        <div className="-mx-5 -mb-6 mt-3 sm:-mx-[30px] sm:-mb-[30px]">
          <p className="m-oga-utan px-5 pb-2.5 sm:px-[30px]">Inloggad som</p>
          <ul>
            {roles.map((r) => (
              <li key={r} className="m-rad min-h-[56px] grid-cols-[minmax(0,1fr)_auto] px-5 sm:px-[30px]">
                <span className="font-semibold">{LABEL[r]}</span>
                <form action={logoutAction}>
                  <input type="hidden" name="roll" value={r} />
                  <input type="hidden" name="next" value={`/logga-in?roll=${r}`} />
                  <button type="submit" className="m-knapp-tyst m-liten">
                    Logga ut
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </KontoKort>
  );
}
