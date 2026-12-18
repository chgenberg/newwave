import Link from "next/link";
import { notFound } from "next/navigation";
import { Pil } from "@/app/newwave/klubb/(dashboard)/mall";
import { KpiTiles, RecentOrders } from "@/components/newwave/clubs/DashboardParts";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { CopyLink } from "@/components/newwave/shop/QuoteActions";
import { clubLink } from "@/lib/newwave/clubLink";
import { loadClubShop } from "@/lib/newwave/clubShop";
import { clubShopStats } from "@/lib/newwave/clubShopStats";

export const dynamic = "force-dynamic";

/** Startsidan i klubbens dashboard: länken att dela, läget i korthet och vad som återstår att göra. */
export default async function ClubDashboard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const shop = await loadClubShop(id);
  if (!shop) notFound();
  const { club, content, prefs } = shop;
  const [stats, link] = await Promise.all([clubShopStats(id), clubLink(id, "shop")]);
  const base = `/newwave/klubbar/${id}/dashboard`;
  const steps = [
    { done: Boolean(content.headline || content.intro), label: "Skriv butikens rubrik och ingress", href: `${base}/webshop#texter` },
    { done: Boolean(content.email || content.phone), label: "Lägg till kontaktuppgifter", href: `${base}/webshop#kontakt` },
    { done: Boolean(content.photo), label: "Ladda upp ett eget lagfoto", href: `${base}/webshop#foto` },
    { done: Boolean(prefs.approved), label: "Godkänn wordmarken för tryck", href: `/newwave/klubbar/${id}#godkann` },
  ];
  const left = steps.filter((s) => !s.done).length;

  const adress = new URL(link);

  return (
    <div className="m-sida">
      <Sidhuvud oga="Översikt" titel={club.name} />

      <div className="m-kort m-upp flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <p className="m-oga">Länken till butiken</p>
          <div className="mt-4 truncate text-[22px] font-extrabold tracking-[-0.03em]" title={link}>
            {adress.host}
          </div>
          <div className="m-dam mt-1 truncate font-[family-name:var(--m-mono)] text-[12px]">{adress.pathname}</div>
        </div>
        <CopyLink url={link} label="Kopiera länken" />
      </div>

      <section aria-labelledby="lage-rubrik" className="mt-4 grid gap-[14px]">
        <div className="flex items-center justify-between gap-3">
          <h2 id="lage-rubrik" className="m-oga">
            De senaste 30 dagarna
          </h2>
          <Link href={`${base}/statistik`} className="m-lank">
            All statistik →
          </Link>
        </div>
        <KpiTiles stats={stats} keys={["visits", "orders", "sales"]} />
      </section>

      <div className="mt-4 grid items-start gap-[14px] min-[1000px]:grid-cols-2">
        <Kort rubrik="Kom igång" slut={<span className="m-dam">{left ? `${steps.length - left} av ${steps.length} klara` : "Allt klart"}</span>}>
          <ul>
            {steps.map((s) => (
              <li key={s.label}>
                <Link href={s.href} className="m-rad m-rad-klick grid-cols-[24px_minmax(0,1fr)_36px] min-h-[58px]">
                  <span aria-hidden className={`grid h-6 w-6 place-items-center rounded-full text-[12px] font-bold ${s.done ? "bg-[var(--m-gron-bg)] text-[var(--m-gron)]" : "shadow-[inset_0_0_0_1.5px_var(--m-line-2)]"}`}>
                    {s.done ? "✓" : ""}
                  </span>
                  <span className={`min-w-0 ${s.done ? "text-[var(--m-muted)] line-through" : "font-semibold"}`}>{s.label}</span>
                  <span className="sr-only">{s.done ? "(klart)" : "(att göra)"}</span>
                  <Pil />
                </Link>
              </li>
            ))}
          </ul>
        </Kort>
        <RecentOrders stats={stats} max={4} />
      </div>
    </div>
  );
}
