import Link from "next/link";

/** Sökfältet på Översiktens listor: ett vanligt formulär, så att sökningen hamnar i adressen med resten av filtret. */
export function SokFalt({ sida, dolda, q, placeholder }: { sida: string; dolda: URLSearchParams; q?: string; placeholder: string }) {
  return (
    <form action={sida} className="m-sok" role="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4 4" />
      </svg>
      {[...dolda].filter(([k]) => k !== "q" && k !== "visa").map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input name="q" defaultValue={q} placeholder={placeholder} aria-label="Sök" />
    </form>
  );
}

/** Ordningen på listan, som länkar. */
export function Ordning({ val, valt, href }: { val: [string, string][]; valt: string; href: (v: string) => string }) {
  return (
    <nav className="m-filter max-w-full justify-self-start max-md:flex-nowrap max-md:overflow-x-auto max-md:[&>a]:shrink-0 [scrollbar-width:none]" aria-label="Ordning">
      {val.map(([v, namn]) => (
        <Link key={v} href={href(v)} scroll={false} aria-current={v === valt ? "page" : undefined}>
          {namn}
        </Link>
      ))}
    </nav>
  );
}

export const PER_SIDA = 50;
/** Hur många rader som visas: 50 till för varje klick på Visa fler, högst 5 000. */
export const antalRader = (v: string | undefined) => Math.min(5000, Math.max(PER_SIDA, Math.floor(Number(v)) || PER_SIDA));

export const VisaFler = ({ href, kvar }: { href: string; kvar: number }) =>
  kvar > 0 ? (
    <Link href={href} scroll={false} className="m-knapp-tyst justify-self-center">
      Visa fler ({kvar.toLocaleString("sv-SE")})
    </Link>
  ) : null;
