import type { Metadata } from "next";
import { aktivtBolag } from "@/lib/konto/bolag";
import { catalogNote, productOptions } from "@/components/poc/craft/catalogOptions";
import type { SavedDesign } from "@/components/poc/craft/CollectionBuilder";
import { Info } from "@/components/poc/craft/Info";
import { ShopEditor } from "@/components/poc/craft/ShopEditor";
import { requireRole } from "@/lib/poc/auth";
import { listDesigns } from "@/lib/poc/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Shoppar" };

/** Klubbens id som i klubbregistret. */
const CLUB = /^[a-z0-9-]{1,80}$/;

export default async function CraftShops({ searchParams }: { searchParams: Promise<{ klubb?: string | string[] }> }) {
  const raw = (await searchParams).klubb;
  const klubb = typeof raw === "string" && CLUB.test(raw) ? raw : "";
  await requireRole("craft", `/newwave/craft/shoppar${klubb ? `?klubb=${klubb}` : ""}`);
  const bolag = await aktivtBolag("/newwave/craft/shoppar");
  // Katalogen och lagret från New Waves hubb när hubben skickat dem, annars Crafts produktdata eller platshållarna.
  const [designs, products] = await Promise.all([listDesigns(bolag).catch(() => []), productOptions()]);
  const saved: SavedDesign[] = designs.map((d) => ({
    id: d.id,
    name: d.name,
    type: d.source.type,
    template: d.source.type === "ordmall" ? d.source.template : undefined,
    art: d.source.type === "fil" ? `/api/v1/craft/designs/${d.id}/art` : undefined,
    createdAt: d.createdAt,
  }));
  return (
    <div className="nw-page">
      <div className="flex items-center gap-2.5">
        <h1 className="nw-club-heading text-[26px] leading-tight text-[var(--club)] sm:text-[30px]">Shoppar</h1>
        <Info label="Om shoppar">
          Här ser ni det som ligger i en klubbs Intersport-shop. Ni kan ta bort en produkt, lägga tillbaka den, lägga till en ny eller ändra priset. En borttagen produkt försvinner ur shoppen men finns kvar i ordrarna som redan gjorts.
        </Info>
      </div>
      <ShopEditor initialClub={klubb} designs={saved} products={products} catalogNote={catalogNote()} />
    </div>
  );
}
