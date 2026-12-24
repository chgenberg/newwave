import Link from "next/link";
import { LogoMark } from "@/components/newwave/Logo";
import { SprakVal } from "@/components/oversatt/SprakVal";

/** Raden längst ned på sidorna utanför dashboardsen (mallen): bara vägen tillbaka till filmen. */
export function HubFooterSlim({ bredd = 1440 }: { bredd?: number }) {
  return (
    <footer style={{ maxWidth: `calc(${bredd}px + 2 * clamp(24px, 4vw, 56px))` }} className="mx-auto w-full px-[18px] py-6 min-[901px]:px-[clamp(24px,4vw,56px)]">
      <Link href="/newwave" className="m-oga-utan hover:text-[var(--m-ink)]">
        Next Wave Production
      </Link>
    </footer>
  );
}

/** Next Waves märke: vågen och namnet, som märket överst i dashboardsens meny. */
export function HubMarke({ hem = "/newwave/start", namn = "Next Wave" }: { hem?: string | null; namn?: string }) {
  const innehall = (
    <>
      <LogoMark size={28} />
      <span className="truncate">{namn}</span>
    </>
  );
  return hem ? (
    <Link href={hem} className="m-ram-marke" aria-label={`${namn} – välj ingång`}>
      {innehall}
    </Link>
  ) : (
    <span className="m-ram-marke">{innehall}</span>
  );
}

/**
 * Ramen för sidorna utanför dashboardsen (mallen): mallens grå botten, märket och sidans knappar på raden överst,
 * sidan under och raden längst ned. `hem={null}` när märket inte ska leda in i demot (klubbens egen länk), och
 * `fot={false}` utan raden längst ned (producenternas köer, som inte hör till demot).
 */
export function HubRam({ hem, knappar, bredd = 1200, fot = true, children }: { hem?: string | null; knappar?: React.ReactNode; bredd?: number; fot?: boolean; children: React.ReactNode }) {
  const yta = { maxWidth: `calc(${bredd}px + 2 * clamp(24px, 4vw, 56px))` };
  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--m-bg)] text-[var(--m-ink)] [font-family:var(--m-sans)]">
      <header style={yta} className="mx-auto flex min-h-[44px] w-full items-center gap-3 px-[18px] pt-4 min-[901px]:px-[clamp(24px,4vw,56px)] min-[901px]:pt-[22px]">
        <HubMarke hem={hem} />
        <div className="ml-auto flex min-w-0 items-center justify-end gap-2">
          {knappar}
          <SprakVal />
        </div>
      </header>
      <main style={yta} className="mx-auto w-full min-w-0 flex-1 px-[18px] pb-16 pt-6 min-[901px]:px-[clamp(24px,4vw,56px)] min-[901px]:pt-8">
        {children}
      </main>
      {fot ? <HubFooterSlim bredd={bredd} /> : null}
    </div>
  );
}
