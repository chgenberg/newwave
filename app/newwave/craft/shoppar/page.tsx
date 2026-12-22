import type { Metadata } from "next";
import { aktivtBolag } from "@/lib/konto/bolag";
import { catalogNote, productOptions } from "@/components/poc/craft/catalogOptions";
import type { SavedDesign } from "@/components/poc/craft/CollectionBuilder";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { ShopEditor } from "@/components/poc/craft/ShopEditor";
import { requireRole } from "@/lib/poc/auth";
import { flodeslage } from "@/lib/halsduk/lage";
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
  const [designs, products, lage] = await Promise.all([listDesigns(bolag).catch(() => []), productOptions({ bolag }), flodeslage(bolag)]);
  // En sparad halsduk (lib/halsduk) är en färdig produkt, inte ett motiv att lägga på plagg.
  const saved: SavedDesign[] = designs.filter((d) => !(d.source.type === "fil" && d.source.halsduk)).map((d) => ({
    id: d.id,
    name: d.name,
    type: d.source.type,
    template: d.source.type === "ordmall" ? d.source.template : undefined,
    art: d.source.type === "fil" ? `/api/v1/craft/designs/${d.id}/art` : undefined,
    createdAt: d.createdAt,
  }));
  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Shoppar" />
      <ShopEditor initialClub={klubb} designs={saved} products={products} catalogNote={catalogNote()} halsduk={lage.halsduk} />
    </div>
  );
}
