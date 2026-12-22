import { AI_FUNKTIONSLISTA } from "@/lib/ai/funktioner";
import { isNwgBase, nwgFarg, nwgNr, nwgZon } from "@/lib/nwg/bas";
import { granskningsnyckel } from "@/lib/nwg/granska";
import { query } from "@/lib/poc/db";
import { getDesign } from "@/lib/poc/store";
import { aiForDesign, type AiRad } from "./rader";

/**
 * Översikten "AI använt" för en design (leverantörssvaret 5.6.2, AI-riktlinjerna §12): ja eller nej, till vad, med vilka
 * modeller och hur många av resultaten en människa godkänt. Läser AI-loggen och det som går att härleda ur sparade
 * uppgifter; inget skrivs.
 */

/** Hur funktionen sägs i översikten. */
const TILL: Partial<Record<string, string>> = { lasning: "Designfilen läst", wordmark: "Wordmark föreslaget", granskning: "Tryckets plats granskad", bilder: "AI-bilder", texter: "Texterna omskrivna" };

export type DesignAi = {
  anvand: boolean;
  till: { funktion: string; text: string; antal: number; godkanda: number; modeller: string[]; senast: string; harledd: boolean }[];
  rader: AiRad[];
};

/** Bildgranskarens nycklar för designens produkter på New Waves plagg. */
async function granskningar(ids: string[]): Promise<string[]> {
  const rader = await query<{ bas: string; farg: string; zon: string | null }>(
    `SELECT DISTINCT spec->'product'->>'baseId' AS bas, spec->'product'->>'garment' AS farg, spec->'print'->>'zone' AS zon
       FROM club_products WHERE design_id = ANY($1) AND kind = 'plagg' AND spec->'product'->>'baseId' LIKE 'nwg-%'`,
    [ids],
  );
  return rader.flatMap((r) => {
    if (!isNwgBase({ id: r.bas })) return [];
    const nr = nwgNr(r.bas);
    const [farg, zon] = [nwgFarg(nr, r.farg), nwgZon(nr, r.zon ?? undefined)];
    return farg && zon ? [granskningsnyckel(nr, farg.kod, zon)] : [];
  });
}

export async function designAi(designId: string, bolag: string): Promise<DesignAi | null> {
  const design = await getDesign(designId, bolag);
  if (!design) return null;
  const versioner = await query<{ id: string; mall: string | null }>("SELECT id, source->>'template' AS mall FROM designs WHERE (id = $1 OR parent_id = $1) AND company_id = $2", [designId, bolag]);
  const ids = versioner.map((v) => v.id);
  const rader = await aiForDesign(bolag, { ids, wordmarks: versioner.flatMap((v) => v.mall ?? []), granskningar: await granskningar(ids) });
  const till = AI_FUNKTIONSLISTA.flatMap((f) => {
    // En skiss står för sig: den är inspiration, wordmarket ritas inte ur den.
    const mina = rader.filter((r) => r.funktion === f && r.utfall !== "fel");
    const delar = f === "wordmark" ? [mina.filter((r) => r.detalj.slag !== "skiss"), mina.filter((r) => r.detalj.slag === "skiss")] : [mina];
    return delar.flatMap((d, i) =>
      d.length
        ? [{ funktion: f, text: i ? "Wordmark skissat" : (TILL[f] ?? d[0].namn), antal: d.reduce((n, r) => n + r.antal, 0), godkanda: d.filter((r) => r.godkandAt).reduce((n, r) => n + r.antal, 0), modeller: [...new Set(d.map((r) => r.modell).filter(Boolean))], senast: d[0].at, harledd: d.every((r) => r.harledd) }]
        : [],
    );
  });
  return { anvand: till.length > 0, till, rader };
}
