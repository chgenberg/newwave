import { createHash } from "node:crypto";
import { SYSTEMET, type Vem } from "@/lib/handelser/logg";
import { query } from "@/lib/poc/db";
import type { AiFunktion } from "./funktioner";
import { type AiSammanhang, aiSammanhang, type Lagrat, lager } from "./sammanhang";

/**
 * Loggen över varje AI-användning (AI-riktlinjerna §12, leverantörssvaret 5.6): funktionen, modellen, vem, bolaget,
 * det den gällde, tiden och utfallet, och vem som sedan godkände det. Raderna skrivs av anropet till modellen
 * (lib/openai.ts), så att inget anrop kan göras utan att loggas. Prompten, svaret och kostnaden står aldrig här. Att
 * loggen inte går att skriva stoppar inget: felet skrivs i serverloggen.
 */

/** `sparat`: ett resultat som AI gjort tidigare användes igen, utan nytt anrop. */
export type AiUtfall = "klart" | "fel" | "sparat";
export const UTFALL_NAMN: Record<AiUtfall, string> = { klart: "Klart", fel: "Fel", sparat: "Sparat resultat" };

/** Den som kommer utan konto och utan Crafts inloggning: demons besökare. */
const BESOKARE: Vem = { id: null, namn: "Besökare" };

/** Personen och bolaget bakom anropet som pågår, ur kakorna. Null utanför ett anrop (serverns köer). */
async function urAnropet(): Promise<{ vem: Vem; companyId: string | null } | null> {
  try {
    const { inloggad } = await import("@/lib/konto/session");
    const inne = await inloggad();
    if (inne) return { vem: { id: inne.user.id, namn: inne.user.name || inne.user.email }, companyId: inne.company?.id ?? null };
    const { hasRole } = await import("@/lib/poc/auth");
    return { vem: (await hasRole("craft")) ? { id: "craft", namn: "Craft (gemensam inloggning)" } : BESOKARE, companyId: null };
  } catch {
    return null;
  }
}

/** Vem och vilket bolag AI används för just nu: sammanhanget, annars inloggningen, annars systemet i Craft. */
export async function aiVem(): Promise<{ vem: Vem; companyId: string }> {
  const s = aiSammanhang();
  const fran = s?.vem && s.companyId ? null : await urAnropet();
  return { vem: s?.vem ?? fran?.vem ?? SYSTEMET, companyId: s?.companyId ?? fran?.companyId ?? "craft" };
}

type Ny = { funktion: AiFunktion; modell: string; utfall: AiUtfall; antal?: number; ms?: number; detalj?: Record<string, unknown> };

/** Skriver en rad i AI-loggen med det pågående sammanhanget. Saknas designen men produkten finns hämtas den ur produkten. */
export async function loggaAi(n: Ny, vilka?: { vem: Vem; companyId: string }): Promise<string | null> {
  try {
    const s = aiSammanhang();
    const { vem, companyId } = vilka ?? (await aiVem());
    const [r] = await query<{ id: string }>(
      `INSERT INTO ai_anvandning (company_id, funktion, modell, utfall, antal, ms, vem_id, vem, design_id, club_id, club_product_id, ref, detalj)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, coalesce($9, c.design_id), coalesce($10, c.club_id), $11, $12, $13::jsonb
       FROM (SELECT 1) x LEFT JOIN club_products c ON c.id = $11 RETURNING id`,
      [companyId, n.funktion, n.modell, n.utfall, n.antal ?? 1, n.ms ?? null, vem.id, vem.namn, s?.designId ?? null, s?.clubId ?? null, s?.clubProductId ?? null, s?.ref ?? null, JSON.stringify({ ...s?.detalj, ...n.detalj })],
    );
    const id = r ? String(r.id) : null;
    if (s) s.kvitto.id = id;
    return id;
  } catch (e) {
    console.error("ai/logg", n.funktion, n.utfall, e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Kör arbetet med ett sammanhang för AI-anropen i det (inuti ett annat: med det nya ovanpå). `kvitto` ger den senast
 * loggade radens id till den som vill knyta något till den. Sparade resultat som använts i det skrivs som en rad, utom
 * med `sparat: false` (en förhandsvisning, eller en kö som läser om det som redan räknats).
 */
export async function medAi<T>(sammanhang: AiSammanhang, arbete: (kvitto: { id: string | null }) => Promise<T>, opts: { sparat?: boolean } = {}): Promise<T> {
  const satta = Object.fromEntries(Object.entries(sammanhang).filter(([, v]) => v !== undefined)) as AiSammanhang;
  const lagrat: Lagrat = { ...aiSammanhang(), ...satta, sparade: new Map(), kvitto: { id: null } };
  return lager.run(lagrat, async () => {
    try {
      return await arbete(lagrat.kvitto);
    } finally {
      if (opts.sparat !== false) for (const r of lagrat.sparade.values()) await loggaAi({ ...r, utfall: "sparat" });
    }
  });
}

/** Bilden som AI fick, som en kort nyckel: skissen och förslaget som gjorts av samma bild hör ihop i loggen, utan att bilden sparas. */
export const underlagsnyckel = (bild: Buffer) => createHash("sha256").update(bild).digest("hex").slice(0, 16);

/**
 * En person godkände det AI gjort: raderna som hör till det får personen och tiden. Bara lyckade rader som ingen har
 * godkänt än. `design`, `klubb`, `produkt` och `ref` smalnar av; minst en av `design` och `ref` krävs.
 */
export async function godkannAiLogg(o: { bolag: string; funktioner: readonly AiFunktion[]; vem: Vem; design?: string; klubb?: string; produkt?: string; ref?: string }): Promise<number> {
  if (!o.design && !o.ref) return 0;
  try {
    const r = await query(
      `UPDATE ai_anvandning SET godkand_av = $3, godkand_namn = $4, godkand_at = now()
       WHERE company_id = $1 AND funktion = ANY($2) AND utfall <> 'fel' AND godkand_at IS NULL
         AND ($5::text IS NULL OR design_id = $5) AND ($6::text IS NULL OR club_id = $6) AND ($7::text IS NULL OR club_product_id = $7) AND ($8::text IS NULL OR ref = $8) RETURNING id`,
      [o.bolag, o.funktioner, o.vem.id ?? "okänd", o.vem.namn, o.design ?? null, o.klubb ?? null, o.produkt ?? null, o.ref ?? null],
    );
    return r.length;
  } catch (e) {
    console.error("ai/logg godkänn", e instanceof Error ? e.message : e);
    return 0;
  }
}
