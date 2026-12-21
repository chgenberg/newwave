import Link from "next/link";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";

const SIDA = "/newwave/craft/bestallningar";
const FLIKAR = [
  ["", "Prislista"],
  ["/kunder", "Kundpriser"],
  ["/villkor", "Villkor"],
] as const;

/** Rubriken och flikarna för priserna och villkoren. */
export function PrisHuvud({ flik, children }: { flik: (typeof FLIKAR)[number][0]; children?: React.ReactNode }) {
  return (
    <>
      <Sidhuvud
        oga={
          <Link href={SIDA} className="hover:text-[var(--m-ink)]">
            Beställningar
          </Link>
        }
        titel="Priser och villkor"
      >
        {children}
      </Sidhuvud>
      <nav className="m-filter justify-self-start" aria-label="Priser och villkor">
        {FLIKAR.map(([vag, namn]) => (
          <Link key={vag} href={`${SIDA}/priser${vag}`} aria-current={flik === vag ? "page" : undefined}>
            {namn}
          </Link>
        ))}
      </nav>
    </>
  );
}
