import type { NavItem } from "@/components/newwave/DashNav";
import { DashShell } from "@/components/newwave/DashShell";
import { kan } from "@/lib/konto/roller";
import { inloggad } from "@/lib/konto/session";
import { craftOverview } from "@/lib/newwave/craft";
import { demoKollektionUrl } from "@/lib/poc/demolage";
import { BARA_KLUBBFLODET } from "@/lib/poc/urval";

const BASE = "/newwave/craft";
const ITEMS: NavItem[] = [
  { href: BASE, label: "Klubbar", icon: "shield" },
  { href: `${BASE}/grasrot`, label: "Gräsrot 360", icon: "spark" },
  { href: `${BASE}/designa`, label: "Designa", icon: "cube" },
  { href: `${BASE}/material`, label: "Material", icon: "grid" },
  { href: `${BASE}/skapa`, label: "Skapa", icon: "send" },
  { href: `${BASE}/klubbkollektion`, label: "Klubbkollektion", icon: "layers" },
  { href: `${BASE}/shoppar`, label: "Shoppar", icon: "store" },
  { href: `${BASE}/sasonger`, label: "Säsonger", icon: "drop" },
  { href: `${BASE}/utskick`, label: "Utskick", icon: "doc" },
  { href: `${BASE}/ordrar`, label: "Ordrar", icon: "truck" },
  { href: `${BASE}/integration`, label: "Integration", icon: "plug" },
  { href: `${BASE}/insikter`, label: "Insikter", icon: "chart" },
  { href: `${BASE}/prisbevakning`, label: "Prisbevakning", icon: "chart" },
  { href: `${BASE}/omvarldsbevakning`, label: "Omvärldsbevakning", icon: "spark" },
  { href: `${BASE}/regler`, label: "Regler", icon: "rules" },
];

const FLODET = `${BASE}/klubbkollektion`;
const STIL = { "--club": "#111111", "--club-accent": "#FFFFFF", "--club-on-accent": "#111111", "--club-soft": "#F2F2F0" } as React.CSSProperties;

export default async function CraftLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Med ett personligt konto visas bolaget man arbetar i och en knapp till kontot; administratören når användarna.
  const inne = await inloggad();
  const bolag = inne?.company?.name ?? "Craft";
  const konto = inne ? { href: "/konto", namn: inne.user.name || inne.user.email } : undefined;
  const admin = kan(inne?.role, "anvandare") ? [{ href: `${BASE}/anvandare`, label: "Användare" }] : [];
  // Prisbevakningen, omvärldsbevakningen och den guidade demon (med Crafts demoklubbar) är Crafts egna.
  const craft = !inne?.company || inne.company.id === "craft";
  const egna = craft ? [{ href: `${BASE}/prisbevakning`, label: "Prisbevakning" }, { href: `${BASE}/omvarldsbevakning`, label: "Omvärldsbevakning" }] : [];
  const meny = ITEMS.filter((i) => craft || !["/prisbevakning", "/omvarldsbevakning"].some((s) => i.href.endsWith(s)));
  // Bara klubbflödet (lib/poc/urval.ts): inga menyer, och allt som leder "hem" leder till klubbkollektionen. Menyvalen
  // finns kvar som namn på sidorna i toppraden, för sidorna flödet själv leder till.
  if (BARA_KLUBBFLODET)
    return (
      <div className="nw-club nw-club--plain" style={STIL}>
        <DashShell portal="craft" base={BASE} home={FLODET} items={meny.filter((i) => i.href !== BASE)} label={`${bolag}s dashboard`} title={bolag} subtitle="Klubbkollektion" overview={["klubbkollektion/"]} cta={{ href: FLODET, label: "Ny klubbkollektion" }} demo={craft ? { href: demoKollektionUrl(FLODET), label: "Demo" } : undefined} lankar={[...egna, ...admin]} etikett={bolag} konto={konto} width={980} enkel>
          {children}
        </DashShell>
      </div>
    );
  const queue = (await craftOverview()).reduce((n, r) => n + r.stats.queue, 0);
  const badges = { [`${BASE}/material`]: queue };
  return (
    <div className="nw-club nw-club--plain" style={STIL}>
      <DashShell portal="craft" base={BASE} items={[...meny, ...admin.map((a) => ({ ...a, icon: "shield" }))]} label={`${bolag}s dashboard`} title={bolag} subtitle="Klubbmerch centralt" overview={["klubb/"]} badges={badges} cta={{ href: `${BASE}/skapa`, label: "Skapa och tilldela" }} etikett={bolag} konto={konto} width={980}>
        {children}
      </DashShell>
    </div>
  );
}
