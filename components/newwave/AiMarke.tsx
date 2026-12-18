import type { Markning } from "@/lib/ai/lage";

/** Ikonen i AI-märkningen: en gnista och bokstäverna AI. */
export function AiIkon({ className = "h-[13px] w-[13px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden>
      <path d="M8 1.5 9.3 5.2 13 6.5 9.3 7.8 8 11.5 6.7 7.8 3 6.5 6.7 5.2zM12.5 10.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z" />
    </svg>
  );
}

/**
 * AI-märkningen av en bild (lib/ai/markning.ts, leverantörssvaret 5.2.2 och 5.2.5) med inställningarna på sidan
 * Användare. `plats` "i" ligger nere till vänster i bilden (föräldern är position: relative, som m-bild); "under"
 * står under bilden. Var och en visas bara när inställningen säger den platsen.
 */
export function AiMarke({ m, plats = "i", text }: { m: Markning; plats?: "i" | "under"; text?: string }) {
  if (m.placering !== plats) return null;
  const innehall = (
    <>
      {m.ikon ? <AiIkon /> : null}
      {text ?? m.text}
    </>
  );
  return plats === "i" ? (
    <span className="m-ai inline-flex items-center gap-1">{innehall}</span>
  ) : (
    <span className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-bold text-[var(--m-muted)]">{innehall}</span>
  );
}
