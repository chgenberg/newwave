"use client";

import Link from "next/link";
import { createContext, useContext } from "react";
import { type Shopadress, shopadressFor } from "@/lib/koppling/shopadress";

const Adress = createContext<Shopadress>({ monster: "/intersport/{klubb}", egna: {} });

/** Ger dashboarden adressen till klubbarnas shop (lib/koppling/shoplank.ts). */
export const ShopadressGivare = ({ adress, children }: { adress: Shopadress; children: React.ReactNode }) => <Adress.Provider value={adress}>{children}</Adress.Provider>;

/** Länken till klubbens shop. Ingenting när ingen adress är inställd. */
export function Shoplank({ clubId, className, children }: { clubId: string; className?: string; children: React.ReactNode }) {
  const href = shopadressFor(useContext(Adress), clubId);
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  ) : null;
}

/** Länk till en av klubbarnas konceptsidor. De finns inte i New Waves miljö, och då visas ingen länk. */
export function Konceptlank({ href, flik = true, className, children }: { href: string; flik?: boolean; className?: string; children: React.ReactNode }) {
  if (useContext(Adress).utanKoncept) return null;
  return (
    <Link href={href} {...(flik ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={className}>
      {children}
    </Link>
  );
}

/** Adressen till klubbens shop för den som visar den på ett eget sätt. */
export const useShopadress = () => {
  const a = useContext(Adress);
  return (clubId: string) => shopadressFor(a, clubId);
};
