import Link from "next/link";
import { LogoMark } from "@/components/newwave/Logo";

/** Kortet mitt på grå botten som inloggningens sidor delar, som /logga-in. */
export function KontoKort({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-[100svh] place-items-center bg-[#F4F4F2] px-4 py-10 text-[#111]">
      <div className="w-full max-w-[420px]">
        <Link href="/konto" className="mb-5 flex items-center justify-center gap-2.5" aria-label="Next Wave">
          <LogoMark size={28} />
          <span className="text-[13px] font-semibold tracking-[0.18em]">NEXT WAVE</span>
        </Link>
        <section className="rounded-[30px] bg-white p-7 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.35)] sm:p-9">{children}</section>
      </div>
    </main>
  );
}

export const rubrik = "text-[28px] font-semibold leading-[1.1] tracking-[-0.03em]";
export const ledtext = "mt-2 text-[15px] leading-[1.5] text-[#6F6B63]";
export const etikett = "block text-[13px] font-semibold text-[#6F6B63]";
export const falt = "mt-1.5 h-14 w-full rounded-2xl bg-[#F4F4F2] px-4 text-[17px] outline-none transition focus:bg-white focus:shadow-[inset_0_0_0_2px_#111]";
export const knapp = "flex h-14 w-full items-center justify-center rounded-full bg-[#111] text-[16px] font-semibold text-white transition hover:bg-[#2B2D31] disabled:opacity-70";
export const knappLjus = "flex h-14 w-full items-center justify-center gap-2.5 rounded-full bg-white text-[16px] font-semibold text-[#111] shadow-[inset_0_0_0_1px_rgba(17,17,17,0.16)] transition hover:shadow-[inset_0_0_0_1px_rgba(17,17,17,0.45)]";
export const lank = "text-[13.5px] font-medium text-[#6F6B63] underline-offset-2 hover:text-[#111] hover:underline";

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
