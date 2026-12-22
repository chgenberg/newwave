import { rapportFran } from "@/lib/oversikt/atkomst";
import { klubbnamn } from "@/lib/oversikt/dashboard";
import { isFil, oversiktExcel } from "@/lib/oversikt/excel";
import { isShopLage, LAGE_NAMN, type ShopLage } from "@/lib/oversikt/shoppar";
import { filterText, filterUr, filtretsPeriod } from "@/lib/oversikt/filter";

export const maxDuration = 300;

/**
 * Översikten som Excel (krav U2 13.5), med samma filter i adressen som sidan: `vad` = oversikt, klubbar, artiklar,
 * mojligheter eller produkter. Kräver behörigheten att se rapporter. Filen gäller hela bolagets försäljning, så den är
 * spärrad för den som bara når sina egna klubbar (säljarens fil ligger i portalen). Ett annat bolag än det man arbetar
 * i går bara för den som får se dess rapporter.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const vad = q.get("vad") ?? "oversikt";
  if (!isFil(vad)) return new Response("Okänd fil.", { status: 400 });
  const f = filterUr(q);
  const r = await rapportFran(req, f.bolag);
  if (r instanceof Response) return r;
  if (f.bolag && f.bolag !== r.bolag.id) return new Response("Du får inte se det bolagets siffror.", { status: 403 });
  // Rubriken säger bara det filter som gäller filen: produkterna är läget nu, och möjligheterna räknas på alla källor.
  const galler = vad === "produkter" ? { ...f, kalla: undefined } : vad === "mojligheter" ? { ...f, kalla: undefined, artikel: undefined } : f;
  const lage = isShopLage(q.get("lage")) ? (q.get("lage") as ShopLage) : undefined;
  const sok = q.get("q")?.trim().slice(0, 80) || undefined;
  const rubrik = [filterText(galler, { klubbar: await klubbnamn(f.klubbar, r.bolag.id), bolag: r.bolag.namn, nu: vad === "produkter" }), vad === "produkter" && lage ? LAGE_NAMN[lage] : "", sok ? `”${sok}”` : ""].filter(Boolean).join(" · ");
  return oversiktExcel(vad, { bolag: r.bolag.id, period: filtretsPeriod(f), klubbar: f.klubbar.length ? f.klubbar : undefined, kategori: f.kategori, sku: f.artikel, kalla: f.kalla, belopp: r.bolag.belopp }, rubrik, { lage, q: sok });
}
