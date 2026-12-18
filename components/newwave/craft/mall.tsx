import type { ApprovalStatus } from "@/lib/newwave/store";

/**
 * Små delar i mallens form för Crafts sidor (klubbarna, material, insikter, kampanj, regler, wordmarks). Märkenas färger
 * står här i stället för i parts.tsx, som också används av sidorna som inte gjorts om.
 */

/** Klubbens svar på ett material, som mallens märke. */
export const STATUS_MARKE: Record<ApprovalStatus, { label: string; cls: string }> = {
  väntar: { label: "Väntar", cls: "m-marke m-gul" },
  godkänd: { label: "Godkänd", cls: "m-marke m-gron" },
  ändring: { label: "Ändras", cls: "m-marke m-rosa" },
};

/** Klubbens aktivitet, som mallens märke. */
export const KLUBB_MARKE = {
  aktiv: { label: "Aktiv", cls: "m-marke m-gron" },
  lugn: { label: "Lugn", cls: "m-marke m-gul" },
  inaktiv: { label: "Inaktiv", cls: "m-marke m-gra" },
} as const;

/** Ett nyckeltal: den lilla raden och siffran, och en rad under om det behövs. */
export function Tal({ oga, children, under, i = 0 }: { oga: string; children: React.ReactNode; under?: React.ReactNode; i?: number }) {
  return (
    <div className="m-kort m-upp min-w-0 px-6 py-5" style={{ "--i": i } as React.CSSProperties}>
      {/* div och inte p: newwave.css ger p text-wrap: pretty utanför lagren, och då bryts raderna trots truncate. */}
      <div className="m-oga max-w-full">
        <span className="min-w-0 truncate">{oga}</span>
      </div>
      <div className="m-tal mt-4 truncate">{children}</div>
      {under ? <div className="m-dam mt-2 truncate">{under}</div> : null}
    </div>
  );
}

/** Pilen längst till höger på en rad man kan klicka på. */
export const Pil = () => (
  <span className="m-rund" aria-hidden>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  </span>
);
