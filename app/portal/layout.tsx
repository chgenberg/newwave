import { Upplysning } from "@/components/newwave/ai/Upplysning";
import { DashShell } from "@/components/newwave/DashShell";
import type { MenyDel } from "@/components/newwave/mall/meny";
import { insynFor, iPortalen } from "@/lib/b2b/insyn";
import { antalPerLage } from "@/lib/b2b/order";
import { olastaSvar } from "@/lib/forslag/svar";
import { far } from "@/lib/konto/atkomst";
import { inloggad } from "@/lib/konto/session";
import { serForsaljning } from "@/lib/oversikt/portal";

const BASE = "/portal";
const STIL = { "--club": "#111111" } as React.CSSProperties;

/**
 * Portalen (krav 11, 14): säljare, partner och klubbanvändare arbetar här med sina klubbar – beställer ur klubbens
 * godkända sortiment, följer sina ordrar och hämtar godkänt material. Personalen kan också gå hit; den ser bolagets klubbar.
 */
export default async function PortalLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const v = await iPortalen(BASE);
  const inne = (await inloggad())!;
  // Ordrar som skickats tillbaka för rättning står som ett antal i menyn.
  const insyn = await insynFor(v);
  const attRatta = (await antalPerLage(v.companyId, insyn)).nekad;
  // Kundernas svar på förslagen, tills någon har läst dem.
  const svar = far(v, "salj") ? await olastaSvar(v.companyId, insyn) : 0;
  const meny: MenyDel[] = [
    { href: BASE, label: "Klubbar", icon: "shield" },
    { href: `${BASE}/ordrar`, label: "Ordrar", icon: "truck", antal: attRatta || undefined },
    ...(far(v, "salj")
      ? [
          { href: `${BASE}/forslag`, label: "Förslag", icon: "doc", antal: svar || undefined },
          { href: `${BASE}/saljmaterial`, label: "Säljmaterial", icon: "image" },
        ]
      : []),
    ...(serForsaljning(v) ? [{ href: `${BASE}/forsaljning`, label: "Försäljning", icon: "chart" }] : []),
    { href: `${BASE}/material`, label: "Material", icon: "layers" },
  ];
  const konto = { namn: inne.user.name || inne.user.email, epost: inne.user.email, bolag: inne.company?.name, flera: inne.memberships.length > 1 };
  return (
    <div className="nw-club" style={STIL}>
      <DashShell portal="craft" base={BASE} items={[]} meny={meny} label="Portalen" title={inne.company?.name ?? ""} cta={far(v, "bestalla") ? { href: `${BASE}/bestall`, label: "Ny beställning" } : undefined} konto={konto} enkel>
        {children}
        <Upplysning sida="portal" bolag={v.companyId} epost={inne.user.email} />
      </DashShell>
    </div>
  );
}
