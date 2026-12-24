import Link from "next/link";
import { HubFooterSlim, HubMarke } from "@/components/newwave/HubFooter";
import { SprakVal } from "@/components/oversatt/SprakVal";
import { shopPath } from "@/lib/newwave/clubShop";

const TABS = [
  { id: "dashboard", label: "Dashboard", href: (id: string) => `/newwave/klubbar/${id}/dashboard` },
  { id: "ordmarken", label: "Wordmarks", href: (id: string) => `/newwave/klubbar/${id}` },
] as const;

const YTA = { maxWidth: "calc(1280px + 2 * clamp(24px, 4vw, 56px))" };

/**
 * Klubbens egna sidor (mallen): dashboarden och förhandsvisningen av wordmarken. Klubben själv kommer via sin länk utan
 * demolösenordet; då leder märket inte in i demot.
 */
export function ClubPortal({ id, active, insider, action, children }: { id: string; active: (typeof TABS)[number]["id"]; insider: boolean; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--m-bg)] text-[var(--m-ink)] [font-family:var(--m-sans)]">
      <header style={YTA} className="mx-auto flex w-full flex-wrap items-center gap-x-4 gap-y-3 px-[18px] pt-4 min-[901px]:px-[clamp(24px,4vw,56px)] min-[901px]:pt-[22px]">
        <HubMarke hem={insider ? "/newwave/start" : null} />
        <nav aria-label="Klubbens sidor" className="m-filter order-last min-[700px]:order-none">
          {TABS.map((t) => (
            <Link key={t.id} href={t.href(id)} aria-current={t.id === active ? "page" : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Link href={shopPath(id)} className="m-knapp-tyst hidden min-[560px]:inline-flex">
            Butiken
          </Link>
          {action}
          <SprakVal />
        </div>
      </header>
      <main style={YTA} className="mx-auto w-full min-w-0 flex-1 px-[18px] pb-16 pt-6 min-[901px]:px-[clamp(24px,4vw,56px)] min-[901px]:pt-8">
        {children}
      </main>
      <HubFooterSlim bredd={1280} />
    </div>
  );
}
