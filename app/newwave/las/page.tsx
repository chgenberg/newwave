import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { lank } from "@/components/konto/KontoKort";
import { LoginScreen } from "@/components/newwave/LoginScreen";
import { ACCESS_COOKIE, hasAccess, safeNext } from "@/lib/access";
import { finnsKonton } from "@/lib/konto/repo";
import { loginSida } from "@/lib/konto/session";

export const metadata: Metadata = { title: "Logga in · Next Wave Production", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ till?: string }> }) {
  const next = safeNext((await searchParams).till);
  if (await hasAccess((await cookies()).get(ACCESS_COOKIE)?.value)) redirect(next);

  // Klubbar, säljare och partner har inte demots lösenord: de loggar in med sitt konto.
  const konto = (await finnsKonton()) ? (
    <Link href={loginSida(next)} className={lank}>
      Logga in med ditt konto
    </Link>
  ) : null;
  return <LoginScreen title="Välkommen" next={next} under={konto} />;
}
