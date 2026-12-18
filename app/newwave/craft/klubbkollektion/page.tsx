import type { Metadata } from "next";
import { aktivtBolag } from "@/lib/konto/bolag";
import { catalogNote, productOptions } from "@/components/poc/craft/catalogOptions";
import { CollectionBuilder, type Preset, type SavedDesign } from "@/components/poc/craft/CollectionBuilder";
import { Info } from "@/components/poc/craft/Info";
import { allTemplates } from "@/lib/newwave/wordmark/store";
import { requireRole } from "@/lib/poc/auth";
import { DEMOLAGE_PARAM } from "@/lib/poc/demolage";
import { scarfPreviewUrl } from "@/lib/poc/build";
import { seasonById } from "@/lib/poc/seasons";
import { designUsage, listDesigns } from "@/lib/poc/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Klubbkollektion" };

/** Klubben som halsduken visas med i produktvalet. */
const SAMPLE = "storvreta-ibk";

/** Förvalen i adressen: kontraktet med säsongerna i docs/poc-flode.md. */
const PARAMS = ["mall", "design", "produkter", "namn", "klubbar", "sport", "lan", "kommun", "sasong", DEMOLAGE_PARAM] as const;
type Params = Partial<Record<(typeof PARAMS)[number], string | string[]>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 120) || undefined;
/** Klubbar som redan är valda (`klubbar=id,id`), högst 300: från ett eget märke som gjorts till en design för dem. */
const clubIds = (v: string | string[] | undefined) => [...new Set(((Array.isArray(v) ? v[0] : v) ?? "").slice(0, 16_000).split(",").filter((s) => /^[a-z0-9-]{1,80}$/.test(s)))].slice(0, 300);
const many = (v: string | string[] | undefined) =>
  [...new Set((one(v) ?? "").split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 12);

export default async function CraftCollection({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const here = new URLSearchParams(
    PARAMS.flatMap((k) => {
      const v = k === "klubbar" ? clubIds(p.klubbar).join(",") : one(p[k]);
      return v ? [[k, v] as [string, string]] : [];
    }),
  );
  await requireRole("craft", `/newwave/craft/klubbkollektion${here.size ? `?${here}` : ""}`);
  const bolag = await aktivtBolag(`/newwave/craft/klubbkollektion${here.size ? `?${here}` : ""}`);
  // New Waves blankplagg ur deras Merch API, och halsduken. Platshållarplaggen går inte att välja här: de har inga
  // tryckytor att följa och ingen bildgranskning.
  const [templates, designs, usage, products] = await Promise.all([allTemplates(), listDesigns(bolag).catch(() => []), designUsage(bolag).catch(() => ({}) as Awaited<ReturnType<typeof designUsage>>), productOptions({ scarfPhoto: scarfPreviewUrl(SAMPLE, 480), bara: "nwg" })]);
  const saved: SavedDesign[] = designs.map((d) => ({
    id: d.id,
    name: d.name,
    type: d.source.type,
    template: d.source.type === "ordmall" ? d.source.template : undefined,
    art: d.source.type === "fil" ? `/api/v1/craft/designs/${d.id}/art` : undefined,
    createdAt: d.createdAt,
    published: usage[d.id]?.published ?? 0,
    clubs: usage[d.id]?.clubs ?? 0,
  }));
  const sasong = one(p.sasong);
  const season = sasong ? await seasonById(sasong).catch(() => null) : null;
  // De egna wordmarken först, det senast sparade överst: det man just laddat upp ska synas utan att leta.
  const alla = templates.filter((t) => !t.hidden && t.style !== "Rygg").map((t) => ({ id: t.id, name: t.name, style: t.style, own: t.source !== "inbyggd" }));
  const shown = [...alla.filter((t) => t.own).reverse(), ...alla.filter((t) => !t.own)];
  const preset: Preset = {
    templates: many(p.mall).filter((id) => shown.some((t) => t.id === id)),
    designIds: many(p.design).filter((id) => saved.some((d) => d.id === id)),
    name: one(p.namn)?.slice(0, 60),
    skus: many(p.produkter),
    clubIds: clubIds(p.klubbar),
    sport: one(p.sport),
    county: one(p.lan),
    municipality: one(p.kommun),
    season: sasong ? { id: sasong, label: season?.name ?? season?.label, date: season?.date, hook: season?.hook } : undefined,
  };
  return (
    <div className="nw-page">
      <div className="flex items-center gap-3">
        <h1 className="nw-club-heading text-[26px] leading-tight text-[var(--club)] sm:text-[30px]">Klubbkollektion</h1>
        <Info label="Om klubbkollektionen">
          Gör en design en gång – ett wordmark eller ert eget märke – så blir den varje klubbs egen, med klubbens namn, färger och märke. När ni godkänner förbereds produkterna för New Wave, och inlägget till klubben skapas.
        </Info>
      </div>
      {/* Nyckeln gör att nya förval i adressen – som demoknappens – börjar om flödet med dem. */}
      <CollectionBuilder key={here.toString()} templates={shown} products={products} designs={saved} preset={preset} catalogNote={catalogNote({ bara: "nwg" })} demo={one(p[DEMOLAGE_PARAM]) === "1"} />
    </div>
  );
}
