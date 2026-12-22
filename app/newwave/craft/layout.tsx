import { antalPerLage } from "@/lib/b2b/order";
import { olastaSvar } from "@/lib/forslag/svar";
import { SALJER } from "@/lib/salj/atkomst";
import { ShopadressGivare } from "@/components/koppling/Shoplank";
import { BehorighetGivare } from "@/components/newwave/Behorighet";
import { DashShell } from "@/components/newwave/DashShell";
import { type MenyDel, type MenyVal, sallaMeny } from "@/components/newwave/mall/meny";
import { KANAL_AV, type Kanal, kanalerPa } from "@/lib/bolag/publicering";
import { CRAFT } from "@/lib/konto/bolag";
import { redirect } from "next/navigation";
import { arKlubbsparr } from "@/lib/konto/roller";
import { har, inloggad, OVERSIKT, personal, PORTAL } from "@/lib/konto/session";
import { shopadresser } from "@/lib/koppling/shoplank";
import { iNwgMiljo, nwgMiljo } from "@/lib/miljo";
import { craftOverview } from "@/lib/newwave/craft";
import { demoKollektionUrl } from "@/lib/poc/demolage";
import { flodeslage } from "@/lib/halsduk/lage";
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
  const admin = har(inne, "anvandare");
  const shoppar = await shopadresser(inne?.company?.id ?? CRAFT);
  // New Waves miljö har inte alla sidor (lib/miljo.ts): menyn visar bara dem som finns.
  const synlig = (meny: MenyDel[]) => (nwgMiljo() ? sallaMeny(meny, (m) => iNwgMiljo(m.href) === "ja") : meny);
  // Knapparna som når shopparna, New Wave och klubbarnas mejl visas bara för den som får publicera.
  const publicera = !inne || har(inne, "publicera");
  const redigera = !inne || har(inne, "design");
  const pa = await kanalerPa(inne?.company?.id ?? CRAFT).catch(() => null);
  const hinder = (k: Kanal) => (!publicera ? (k === "mejl" ? "En granskare eller administratör skickar mejlen." : "En granskare eller administratör publicerar.") : pa && !pa[k] ? KANAL_AV[k] : null);
  const innehall = <BehorighetGivare far={{ redigera, publicera, godkanna: !inne || har(inne, "godkanna"), register: !inne || har(inne, "register"), hinder: { shoppar: hinder("shoppar"), newwave: hinder("newwave"), mejl: hinder("mejl") } }}><ShopadressGivare adress={shoppar}>{children}</ShopadressGivare></BehorighetGivare>;
  // Läsaren ser översikten; klubbflödet är för personalen (rollerna med behörighet att skapa, godkänna eller publicera).
  const flodet = !inne || personal(inne);
  // Bulk- och B2B-beställningarna, för den som får beställa, godkänna eller hantera order (och för Crafts lösenord).
  // Ordrarna som väntar på godkännande står som ett antal, för den som får godkänna dem.
  const attGodkanna = !inne || har(inne, "godkanna") ? await antalPerLage(inne?.company?.id ?? CRAFT).then((a) => a.att_godkanna || undefined, () => undefined) : undefined;
  const bestallningar: MenyVal[] = !inne || har(inne, ["bestalla", "godkanna", "order"]) ? [{ ...v("bestallningar", "Beställningar", "truck"), antal: attGodkanna }] : [];
  // Klubbregistret: för den som ändrar det (designern) och den som godkänner (granskaren), och för Crafts lösenord.
  const register: MenyDel[] = !inne || har(inne, ["register", "godkanna"]) ? [v("register", "Klubbregistret", "doc")] : [];
  // De sparade halsdukarna, när en administratör slagit på halsduken för bolaget (lib/halsduk/lage.ts).
  const halsdukar: MenyVal[] = flodet && (await flodeslage(inne?.company?.id ?? CRAFT)).halsduk ? [v("halsdukar", "Halsdukar", "scarf")] : [];
  // Bildmallarna (produktbilder utan AI), för den som skapar designer.
  const bildmallar: MenyDel[] = !inne || har(inne, "design") ? [v("bildmallar", "Bildmallar", "image")] : [];
  // Förslagen till kunderna och säljmaterialet, för den som får sälja eller skapa. Kundernas olästa svar står som ett antal.
  const saljer = !inne || har(inne, SALJER);
  const svar = saljer ? await olastaSvar(inne?.company?.id ?? CRAFT, undefined).catch(() => 0) : 0;
  const forslagen: MenyVal[] = saljer ? [{ ...v("forslag", "Förslag", "doc"), antal: svar || undefined }, v("saljmaterial", "Säljmaterial", "image")] : [];
  // Produkterna (ytor och hinder per plagg): administratören, och Crafts gemensamma inloggning som når allt.
  const produkter: MenyDel[] = !inne || admin ? [v("produkter", "Produkter", "cube")] : [];

  // Bolagets klubbar och produkter: administratören, och Crafts gemensamma inloggning som når allt.
  const bolaget: MenyVal[] = !inne || admin ? [v("bolag", "Bolaget", "rules")] : [];

  // AI:n (omkopplarna och märkningen) och historiken (händelserna, AI-användningen, revisionsunderlaget): som Bolaget.
  const kontroll: MenyVal[] = !inne || admin ? [v("ai", "AI", "spark"), v("historik", "Historik", "doc")] : [];

  const cta = flodet && redigera ? { href: FLODET, label: "Ny klubbkollektion" } : undefined;

  // Bara klubbflödet (lib/poc/urval.ts): menyn visar flödet, Crafts egna verktyg och användarna. Sidorna som flödet
  // själv leder till (ordrarna, shopparna, utskicket) nås därifrån.
  if (BARA_KLUBBFLODET) {
    const meny: MenyDel[] = [v("oversikt", "Översikt", "grid"), ...(flodet ? [v("klubbkollektion", "Klubbkollektion", "layers")] : []), ...halsdukar, ...bildmallar, ...forslagen, ...bestallningar, ...register, ...(flodet ? bevakning : []), ...produkter, ...bolaget, ...kontroll, ...(admin ? [v("anvandare", "Användare", "users")] : [])];
    return (
      <div className="nw-club nw-club--plain" style={STIL}>
        <DashShell portal="craft" base={BASE} home={flodet ? FLODET : OVERSIKT} items={[]} meny={synlig(meny)} label={`${bolag}s dashboard`} title={bolag} overview={["klubbkollektion/"]} cta={cta} demo={craft && flodet && !nwgMiljo() ? { href: demoKollektionUrl(FLODET), label: "Demo" } : undefined} konto={konto} width={980} enkel>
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
    { label: "Skapa", icon: "spark", barn: [v("klubbkollektion", "Klubbkollektion"), ...halsdukar.map((h) => ({ ...h, icon: undefined })), ...(!inne || har(inne, "design") ? [v("bildmallar", "Bildmallar")] : []), v("grasrot", "Gräsrot 360"), v("designa", "Designa"), { ...v("material", "Material"), antal: queue || undefined }, v("skapa", "Kampanj")] },
    { label: "Försäljning", icon: "store", barn: [v("shoppar", "Shoppar"), v("kanaler", "Kanaler"), v("sasonger", "Säsonger"), v("utskick", "Utskick"), v("ordrar", "Ordrar"), ...[...forslagen, ...bestallningar].map((b) => ({ ...b, icon: undefined }))] },
    { label: "Insikter", icon: "chart", barn: [v("insikter", "Insikter"), ...(craft ? [v("prisbevakning", "Prisbevakning"), v("omvarldsbevakning", "Omvärldsbevakning")] : [])] },
    { label: "Inställningar", icon: "rules", barn: [v("regler", "Regler"), v("integration", "Integration"), v("export", "Export"), ...(!inne || admin ? [v("produkter", "Produkter"), v("bolag", "Bolaget")] : []), ...kontroll.map((k) => ({ ...k, icon: undefined })), ...(admin ? [v("anvandare", "Användare")] : [])] },
  ];
  return (
    <div className="nw-club nw-club--plain" style={STIL}>
      <DashShell portal="craft" base={BASE} items={[]} meny={synlig(meny)} label={`${bolag}s dashboard`} title={bolag} overview={["klubb/"]} cta={cta} konto={konto} width={980}>
        {innehall}
      </DashShell>
    </div>
  );
}
