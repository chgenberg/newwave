import Link from "next/link";
import type { ApprovalStatus } from "@/lib/newwave/store";

/**
 * Små delar i mallens form för klubbens dashboard (Åsa IF:s och varje klubbs egen under /newwave/klubbar/[id]/dashboard):
 * märket för ett godkännande, pilen på en rad och ett nyckeltal.
 */

/** Klubbens svar på ett material, som mallens märke. Veckans paket säger Nekad i stället för Ändras. */
export function statusMarke(status: ApprovalStatus, weekly?: boolean): { label: string; cls: string } {
  if (status === "godkänd") return { label: "Godkänd", cls: "m-marke m-gron" };
  if (status === "ändring") return { label: weekly ? "Nekad" : "Ändras", cls: "m-marke m-rosa" };
  return { label: "Väntar", cls: "m-marke m-gul" };
}

/** Pilen längst till höger på en rad man kan klicka på. */
export const Pil = ({ className = "" }: { className?: string }) => (
  <span className={`m-rund ${className}`} aria-hidden>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  </span>
);

/** Ett nyckeltal: den lilla raden, siffran och en rad under om det behövs. Med `href` är hela kortet en länk. */
export function Tal({ oga, children, under, href, i = 0 }: { oga: string; children: React.ReactNode; under?: React.ReactNode; href?: string; i?: number }) {
  const inne = (
    <>
      <div className="m-oga flex max-w-full">
        <span className="min-w-0 truncate">{oga}</span>
      </div>
      <div className="m-tal mt-4 truncate">{children}</div>
      {under ? <div className="m-dam mt-2 truncate">{under}</div> : null}
    </>
  );
  const cls = "m-kort m-upp block min-w-0 px-6 py-5";
  const stil = { "--i": i } as React.CSSProperties;
  return href ? (
    <Link href={href} className={`${cls} m-kort-lyft`} style={stil}>
      {inne}
    </Link>
  ) : (
    <div className={cls} style={stil}>
      {inne}
    </div>
  );
}
