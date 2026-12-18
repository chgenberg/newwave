import Link from "next/link";
import { LogoMark } from "@/components/newwave/Logo";

/**
 * Kortet mitt på mallens grå botten som inloggningens sidor delar (mallen, som inloggningen i Merchins dashboard):
 * märket överst, den lilla raden, rubriken och formuläret. `under` står under kortet (en länk bort från sidan).
 * `hem={null}` när märket inte ska vara en länk.
 */
export function KontoKort({ children, under, hem = "/konto" }: { children: React.ReactNode; under?: React.ReactNode; hem?: string | null }) {
  const marke = (
    <>
      <LogoMark size={28} />
      <span>Next Wave</span>
    </>
  );
  return (
    <main className="grid min-h-[100svh] place-items-center bg-[var(--m-bg)] px-3.5 py-7 text-[var(--m-ink)] [font-family:var(--m-sans)] sm:px-5 sm:py-12">
      <div className="grid w-full max-w-[440px] justify-items-center gap-[18px]">
        <section className="m-kort m-upp grid w-full gap-3.5 px-5 pb-6 pt-[22px] sm:px-[30px] sm:pb-[30px] sm:pt-7">
          <div className="mb-2 flex min-h-[38px] items-center">
            {hem ? (
              <Link href={hem} className="m-ram-marke" aria-label="Next Wave">
                {marke}
              </Link>
            ) : (
              <span className="m-ram-marke">{marke}</span>
            )}
          </div>
          {children}
        </section>
        {under}
      </div>
    </main>
  );
}

/** Den lilla raden över rubriken. */
export const oga = "m-oga";
export const rubrik = "m-rubrik m-0 mb-1 text-[clamp(30px,3vw,38px)]";
export const ledtext = "m-dam m-0 wrap-anywhere";
export const knapp = "m-knapp m-bred";
export const knappLjus = "m-knapp-tyst m-bred";
/** Länken under kortet. */
export const lank = "text-[13.5px] font-medium text-[var(--m-muted)] underline decoration-[var(--m-line-2)] underline-offset-[3px] hover:text-[var(--m-ink)]";

/** Microsofts märke i fyra rutor, för knappen "Logga in med Microsoft". */
export function MicrosoftMark() {
  return (
    <svg viewBox="0 0 21 21" className="h-[18px] w-[18px]" aria-hidden>
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}
