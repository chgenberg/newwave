import type { Kategori } from "@/lib/oversikt/kategori";
import { egenGrupp, egenMedSku, kategoriAv } from "./lager";
import { type Teknik, TEKNIK_NAMN } from "./typer";

/** Orden för en egen produkt i order, kanaler och material: den är inte alltid ett plagg, och motivet inte alltid ett tryck. */

/** Tekniken i en order till ett annat system, på samma sätt som tryckmetoderna (lib/newwave/marking.ts). */
export const TEKNIKENS_ORD: Record<Teknik, string> = { dtf: "transfer", broderi: "brodyr", vavt: "vävt emblem", gravyr: "gravyr", tampong: "tampongtryck", stickat: "stickning" };

const MED: Record<Teknik, string> = { dtf: "tryck", broderi: "broderi", vavt: "vävt emblem", gravyr: "gravyr", tampong: "tryck", stickat: "stickat motiv" };
/** "Lagermössa med vävt emblem för Spånga IS FK." */
export const egenBeskrivning = (namn: string, teknik: Teknik, klubb: string) => `${namn} med ${MED[teknik]} för ${klubb}.`;

/** Artikelnumret hör till en egen produkt som inte stickas. */
export const arEgenSku = (sku: string) => {
  const p = egenMedSku(sku);
  return Boolean(p && !kategoriAv(p.companyId, p.data.kategori)?.tekniker.includes("stickat"));
};

export const teknikText = (teknik: Teknik) => TEKNIK_NAMN[teknik].toLocaleLowerCase("sv");

/**
 * Hur bildmodellen ska beskriva produkten (lib/poc/content.ts): ordet på engelska, hur den visas för sig och hur en
 * person har den. Null för textil, som beställs som New Waves plagg.
 */
export function egenIFoto(sku: string): { ord: string; ensam: string; bars: string } | null {
  const grupp: Kategori | undefined = egenGrupp(sku);
  if (!grupp || grupp === "textil") return null;
  const krok = (ord: string) => `the ${ord} hangs on a plain hook on the wall of a bright club changing room, above a wooden bench`;
  if (grupp === "mossor") return { ord: "beanie", ensam: krok("beanie"), bars: "wears the beanie from Image 1 on the head, with a plain dark jacket" };
  if (grupp === "kepsar") return { ord: "cap", ensam: krok("cap"), bars: "wears the cap from Image 1 on the head, with a plain dark jacket" };
  if (grupp === "halsdukar") return { ord: "scarf", ensam: krok("scarf"), bars: "wears the scarf from Image 1 around the neck over a plain dark jacket, with both ends hanging straight down in front so that the emblem is fully visible" };
  return { ord: "product", ensam: "the product stands on a wooden bench in a bright club changing room", bars: "holds the product from Image 1 in one hand in front of the chest, with its emblem facing the camera" };
}
