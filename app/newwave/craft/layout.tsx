import { ShopadressGivare } from "@/components/koppling/Shoplank";
import { BehorighetGivare } from "@/components/newwave/Behorighet";
import { DashShell } from "@/components/newwave/DashShell";
import { type MenyDel, type MenyVal, sallaMeny } from "@/components/newwave/mall/meny";
import { redirect } from "next/navigation";
import { arKlubbsparr, kan } from "@/lib/konto/roller";
import { inloggad, PORTAL } from "@/lib/konto/session";
import { shopadresser } from "@/lib/koppling/shoplank";
import { iNwgMiljo, nwgMiljo } from "@/lib/miljo";
import { craftOverview } from "@/lib/newwave/craft";
import { demoKollektionUrl } from "@/lib/poc/demolage";
import { BARA_KLUBBFLODET } from "@/lib/poc/urval";

const BASE = "/newwave/craft";
const FLODET = `${BASE}/klubbkollektion`;
const STIL = { "--club": "#111111", "--club-accent": "#FFFFFF", "--club-on-accent": "#111111", "--club-soft": "#F2F2F0" } as React.CSSProperties;

const v = (sida: string, label: string, icon?: string): MenyVal => ({ href: sida ? `${BASE}/${sida}` : BASE, label, icon });

export default async function CraftLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Med ett personligt konto visas bolaget man arbetar i och kontot nederst i menyn; administratören når användarna.
  const inne = await inloggad();
  // Säljare, partner och klubbanvändare når bara sina klubbar: de arbetar i portalen, inte i bolagets dashboard.
  if (arKlubbsparr(inne?.role)) redirect(PORTAL);
  const bolag = inne?.company?.name ?? "Craft";
  const konto = inne ? { namn: inne.user.name || inne.user.email, epost: inne.user.email, bolag: inne.company?.name, flera: inne.memberships.length > 1 } : undefined;
  // Prisbevakningen, omvärldsbevakningen och den guidade demon (med Crafts demoklubbar) är Crafts egna.
  const craft = !inne?.company || inne.company.id === "craft";
  const bevakning: MenyDel[] = craft ? [{ label: "Bevakning", icon: "chart", barn: [v("prisbevakning", "Prisbevakning"), v("omvarldsbevakning", "Omvärldsbevakning")] }] : [];
  const admin = kan(inne?.role, "anvandare");
  const shoppar = await shopadresser(inne?.company?.id ?? "craft");
  // New Waves miljö har inte alla sidor (lib/miljo.ts): menyn visar bara dem som finns.
  const synlig = (meny: MenyDel[]) => (nwgMiljo() ? sallaMeny(meny, (m) => iNwgMiljo(m.href) === "ja") : meny);
  // Knapparna som når shopparna, New Wave och klubbarnas mejl visas bara för den som får publicera.
  const innehall = <BehorighetGivare far={{ publicera: !inne || kan(inne.role, "publicera"), godkanna: !inne || kan(inne.role, "godkanna") }}><ShopadressGivare adress={shoppar}>{children}</ShopadressGivare></BehorighetGivare>;
  // Klubbregistret: med konton för den som får granska det, annars (Crafts lösenord) för Craft.
  // Bulk- och B2B-beställningarna, för den som får beställa (och för Crafts lösenord).
  const bestallningar: MenyDel[] = !inne || kan(inne.role, "bestalla") ? [v("bestallningar", "Beställningar", "truck")] : [];
  const register: MenyDel[] = !inne || kan(inne.role, "register") ? [v("register", "Klubbregistret", "doc")] : [];
  // Bildmallarna (produktbilder utan AI), för den som skapar designer.
  const bildmallar: MenyDel[] = !inne || kan(inne.role, "design") ? [v("bildmallar", "Bildmallar", "image")] : [];
  // Produkterna (ytor och hinder per plagg): administratören, och Crafts gemensamma inloggning som når allt.
  const produkter: MenyDel[] = !inne || admin ? [v("produkter", "Produkter", "cube")] : [];

  // Bara klubbflödet (lib/poc/urval.ts): menyn visar flödet, Crafts egna verktyg och användarna. Sidorna som flödet
  // själv leder till (ordrarna, shopparna, utskicket) nås därifrån.
  if (BARA_KLUBBFLODET) {
    const meny: MenyDel[] = [v("oversikt", "Översikt", "grid"), v("klubbkollektion", "Klubbkollektion", "layers"), ...bildmallar, ...bestallningar, ...register, ...bevakning, ...produkter, ...(admin ? [v("anvandare", "Användare", "users")] : [])];
    return (
      <div className="nw-club nw-club--plain" style={STIL}>
        <DashShell portal="craft" base={BASE} home={FLODET} items={[]} meny={synlig(meny)} label={`${bolag}s dashboard`} title={bolag} overview={["klubbkollektion/"]} cta={{ href: FLODET, label: "Ny klubbkollektion" }} demo={craft && !nwgMiljo() ? { href: demoKollektionUrl(FLODET), label: "Demo" } : undefined} konto={konto} width={980} enkel>
          {innehall}
        </DashShell>
      </div>
    );
  }
  const queue = (await craftOverview()).reduce((n, r) => n + r.stats.queue, 0);
  const meny: MenyDel[] = [
    v("oversikt", "Översikt", "grid"),
    v("", "Klubbar", "shield"),
    ...register,
    { label: "Skapa", icon: "spark", barn: [v("klubbkollektion", "Klubbkollektion"), ...(!inne || kan(inne.role, "design") ? [v("bildmallar", "Bildmallar")] : []), v("grasrot", "Gräsrot 360"), v("designa", "Designa"), { ...v("material", "Material"), antal: queue || undefined }, v("skapa", "Kampanj")] },
    { label: "Försäljning", icon: "store", barn: [v("shoppar", "Shoppar"), v("kanaler", "Kanaler"), v("sasonger", "Säsonger"), v("utskick", "Utskick"), v("ordrar", "Ordrar"), ...(!inne || kan(inne.role, "bestalla") ? [v("bestallningar", "Beställningar")] : [])] },
    { label: "Insikter", icon: "chart", barn: [v("insikter", "Insikter"), ...(craft ? [v("prisbevakning", "Prisbevakning"), v("omvarldsbevakning", "Omvärldsbevakning")] : [])] },
    { label: "Inställningar", icon: "rules", barn: [v("regler", "Regler"), v("integration", "Integration"), v("export", "Export"), ...(!inne || admin ? [v("produkter", "Produkter")] : []), ...(admin ? [v("anvandare", "Användare")] : [])] },
  ];
  return (
    <div className="nw-club nw-club--plain" style={STIL}>
      <DashShell portal="craft" base={BASE} items={[]} meny={synlig(meny)} label={`${bolag}s dashboard`} title={bolag} overview={["klubb/"]} cta={{ href: FLODET, label: "Ny klubbkollektion" }} konto={konto} width={980}>
        {innehall}
      </DashShell>
    </div>
  );
}
