import type { Behorighet } from "@/lib/konto/roller";
import type { Mojlighet } from "./mojligheter";

/**
 * Det man gör åt en möjlighet: en väg som redan finns, efter vad personen får göra. En lucka eller en färg leder till
 * klubbkollektionen med klubbarna och plagget valda, en klubb utan ordrar eller som tappar till ett förslag. Den som
 * inte får någotdera kommer till klubbens sida.
 */
export type Atgard = { namn: string; href: string };

export const kollektionen = (klubbar: string[], sku?: string) => `/newwave/craft/klubbkollektion?klubbar=${klubbar.slice(0, 300).join(",")}${sku ? `&produkter=${encodeURIComponent(sku)}` : ""}`;
export const forslaget = (klubb: string) => `/portal/forslag?klubb=${klubb}`;

export function atgard(m: Mojlighet, far: readonly Behorighet[]): Atgard | null {
  const klubbar = m.slag === "farg" ? m.klubbar.map((k) => k.id) : [m.clubId];
  const sku = m.slag === "lucka" || m.slag === "farg" ? m.sku : undefined;
  const kollektion = far.includes("design") ? { namn: "Skapa kollektion", href: kollektionen(klubbar, sku) } : null;
  // Ett förslag gäller en klubb, ur det den redan har i shoppen: det täpper inte till en lucka.
  const forslag = m.slag !== "farg" && m.slag !== "lucka" && far.includes("salj") && far.includes("bestalla") ? { namn: "Gör ett förslag", href: forslaget(m.clubId) } : null;
  return m.slag === "lucka" || m.slag === "farg" ? kollektion : (forslag ?? kollektion);
}
