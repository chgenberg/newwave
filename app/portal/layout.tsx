import { Upplysning } from "@/components/newwave/ai/Upplysning";
import { DashShell } from "@/components/newwave/DashShell";
import type { MenyDel } from "@/components/newwave/mall/meny";
import { kan } from "@/lib/konto/roller";
import { kravBehorighet } from "@/lib/konto/session";

const BASE = "/portal";
const STIL = { "--club": "#111111" } as React.CSSProperties;

/**
 * Portalen (krav 11, 14): säljare, partner och klubbanvändare arbetar här med sina klubbar – beställer ur klubbens
 * godkända sortiment, följer sina ordrar och hämtar godkänt material. Personalen kan också gå hit; den ser bolagets klubbar.
 */
export default async function PortalLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const inne = await kravBehorighet("bestalla", BASE);
  const meny: MenyDel[] = [
    { href: BASE, label: "Klubbar", icon: "shield" },
    { href: `${BASE}/ordrar`, label: "Ordrar", icon: "truck" },
    ...(kan(inne.role, "salj") ? [{ href: `${BASE}/forslag`, label: "Förslag", icon: "doc" }] : []),
    { href: `${BASE}/material`, label: "Material", icon: "layers" },
  ];
  const konto = { namn: inne.user.name || inne.user.email, epost: inne.user.email, bolag: inne.company.name, flera: inne.memberships.length > 1 };
  return (
    <div className="nw-club" style={STIL}>
      <DashShell portal="craft" base={BASE} items={[]} meny={meny} label="Portalen" title={inne.company.name} cta={{ href: `${BASE}/bestall`, label: "Ny beställning" }} konto={konto} enkel>
        {children}
        <Upplysning sida="portal" bolag={inne.company.id} epost={inne.user.email} />
      </DashShell>
    </div>
  );
}
