import { rattUr, RATT_SAKNAS } from "@/lib/ratt";
import { normalizeArt } from "./build";
import type { Design } from "./types";

/**
 * En uppladdad designfil: samma regler när en design skapas och när den får en ny version. Rätten att använda filen
 * prövas innan filen läses, och sparas med designen (leverantörssvaret 5.4.3).
 */
export const MAX_DESIGNFIL = 10_000_000;
const BILD = /^image\/(png|jpeg|webp|svg\+xml)$/;

type Filsvar = { source: Extract<Design["source"], { type: "fil" }> } | { fel: string; status: number };

export async function designfilUr(form: FormData | null | undefined): Promise<Filsvar> {
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size) return { fel: "Välj en fil.", status: 400 };
  if (file.size > MAX_DESIGNFIL) return { fel: "Filen är för stor – max 10 MB.", status: 413 };
  if (!BILD.test(file.type) && !/\.(png|jpe?g|webp|svg)$/i.test(file.name)) return { fel: "Välj en PNG-, JPG-, WEBP- eller SVG-fil.", status: 400 };
  const rights = rattUr(form?.get("ratt"));
  if (!rights) return { fel: RATT_SAKNAS, status: 400 };
  const png = await normalizeArt(Buffer.from(await file.arrayBuffer())).catch(() => null);
  if (!png) return { fel: "Kunde inte läsa bilden.", status: 400 };
  return { source: { type: "fil", artUrl: `data:image/png;base64,${png.toString("base64")}`, rights } };
}
