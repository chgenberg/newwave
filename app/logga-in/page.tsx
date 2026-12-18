import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KontoKort } from "@/components/konto/KontoKort";
import { currentRoles, internalPath, isRole, ROLE_NAME, ROLES } from "@/lib/poc/auth";
import { logoutAction } from "./actions";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Logga in · POC-flödet", robots: { index: false } };

const LABEL = { craft: "Craft", stickeri: "Stickeriet", tryckeri: "Tryckeriet" } as const;

/** Inloggningen per roll: `?roll=craft|stickeri|tryckeri&next=<sida>`. Är rollen redan inloggad går man direkt vidare. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ roll?: string; next?: string }> }) {
  const sp = await searchParams;
  const role = isRole(sp.roll) ? sp.roll : "craft";
  const next = internalPath(sp.next) ?? "";
  const roles = await currentRoles();
  if (next && isRole(sp.roll) && roles.includes(role)) redirect(next);

  return (
    <KontoKort hem={null}>
      <LoginForm roles={ROLES.map((id) => ({ id, name: ROLE_NAME[id], label: LABEL[id] }))} initial={role} next={next} />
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
