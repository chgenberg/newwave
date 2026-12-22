import type { Metadata } from "next";
import { HubRam } from "@/components/newwave/HubFooter";
import { FilmDialogButton } from "@/components/newwave/landing/FilmDialog";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { DemoFlow } from "@/components/poc/demo/DemoFlow";
import { FLOW_VIDEO } from "@/lib/newwave/hub";
import { hasRole } from "@/lib/poc/auth";
import { catalogProduct } from "@/lib/poc/catalog";
import { DEMO_TEMPLATES, demoClubs, demoName, demolage, demoSkus } from "@/lib/poc/demo";

export const metadata: Metadata = { title: "Guidad demo · Next Wave" };
export const dynamic = "force-dynamic";

/** Den guidade demon: tre klubbar och tre designer, från Crafts design till kunden – på en sida. */
export default async function DemoPage() {
  const [loggedIn, clubs, lage] = await Promise.all([hasRole("craft"), demoClubs(), demolage()]);
  // New Waves blankplagg, och halsduken när stickat är med i flödet (lib/halsduk/lage.ts).
  const skus = demoSkus(lage).map((sku) => ({ sku, name: demoName(sku), kind: catalogProduct(sku)?.kind ?? ("plagg" as const) }));
  const [scarf, garments] = [skus.some((s) => s.kind === "halsduk"), skus.some((s) => s.kind === "plagg")];
  const made = scarf && garments ? "Tryckt och stickad" : scarf ? "Stickad" : "Tryckt";
  return (
    <HubRam
      bredd={1100}
      knappar={
        <FilmDialogButton film={FLOW_VIDEO} className="m-knapp-tyst">
          <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M10 8.5v7l5.5-3.5L10 8.5Z" fill="currentColor" />
          </svg>
          Se filmen · 3 min
        </FilmDialogButton>
      }
    >
      <div className="m-sida">
        <Sidhuvud
          oga="Next Wave × Craft · guidad demo"
          titel={
            <>
              En design. Varje klubbs egen. <em>{made} på beställning.</em>
            </>
          }
        />
        <DemoFlow loggedIn={loggedIn} clubs={clubs} templates={DEMO_TEMPLATES.map((t) => ({ id: t.id, name: t.name }))} skus={skus} />
        <p className="m-dam m-0 mt-4 max-w-[700px] text-[12.5px]">Shoppen är en demo av Intersports klubbshop: inga pengar dras och inget mejl går till kunden. Affärssystemet är simulerat. Demons ordrar märks &quot;Guidad demo&quot;.</p>
      </div>
    </HubRam>
  );
}
