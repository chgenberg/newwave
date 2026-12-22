import { csvHuvud, csvRad } from "@/lib/historik/csv";
import { query } from "@/lib/poc/db";

/**
 * Händelseloggen per design och kollektion (leverantörssvaret 3.8, 5.5.2, 5.6.1–5.6.3): vad som hände med en design
 * och dess klubbprodukter – skapad, ny version, publicerad, ändrad, AI-funktion och modell, granskning och hävt stopp,
 * godkänt material, utskick, begärd uppladdning till New Wave och New Waves svar – med tid och person. Loggningen får
 * aldrig stoppa det den loggar: ett fel skrivs i serverloggen och inget annat händer.
 */

export type Vem = { id: string | null; namn: string };
export const SYSTEMET: Vem = { id: null, namn: "Next Wave" };
export const NEW_WAVE: Vem = { id: null, namn: "New Wave" };

export const HANDELSER = {
  skapad: "Designen skapades",
  ny_version: "Ny version",
  publicerad: "Publicerad till klubbarna",
  stoppad: "Stoppad i bildgranskningen",
  stopp_havt: "Bildgranskningens stopp hävt",
  borttagen: "Tagen ur shopparna",
  tillbaka: "Tillbaka i shopparna",
  produkt_andrad: "Produkten ändrad",
  tryck_justerat: "Trycket justerat",
  tryckdelar: "Tryckets delar ändrade",
  namn_nummer: "Namn och nummer ändrat",
  ai_bild: "AI-bild gjord",
  ai_bild_beskuren: "AI-bild beskuren",
  ai_bild_borttagen: "AI-bild borttagen",
  ai_lasning: "Designen läst med AI",
  ai_text: "Texterna omskrivna med AI",
  ai_wordmark: "Wordmark föreslaget av AI",
  ai_skiss: "Wordmark skissat av AI",
  wordmark_sparat: "Wordmark sparat",
  material_godkant: "Material godkänt",
  material_delat: "Materialet delat med klubben",
  material_gjort_om: "Materialet gjort om",
  texter_andrade: "Texterna ändrade",
  markt_skickat: "Markerat som skickat",
  markt_utkast: "Tillbaka till utkast",
  bildmall_godkand: "Bildmallen godkänd",
  bildratt_andrad: "Rätten till fotot ändrad",
  bilder_begarda: "Bilder beställda",
  bilder_godkanda: "Bilderna godkända",
  mejl_skickat: "Mejlet till klubben skickat",
  nwg_begard: "Begäran till New Wave",
  nwg_mottagen: "New Wave tog emot produkten",
  nwg_nekad: "New Wave godkände inte produkten",
  nwg_fel: "Fel hos New Wave",
  nwg_aktiv: "Aktiv hos New Wave",
  nwg_avstangd: "Avstängd hos New Wave",
  saljmaterial_skapat: "Säljmaterial skapat",
  saljmaterial_delat: "Säljmaterial delat med en länk",
  saljmaterial_aterkallat: "Länken till säljmaterialet återkallad",
  saljmaterial_borttaget: "Säljmaterial borttaget",
  saljargument_andrat: "Säljargumenten ändrade",
  forslag_skapat: "Förslag skapat",
  forslag_skickat: "Förslaget klart att skicka",
  forslag_aterkallat: "Förslagets länk återkallad",
  forslag_borttaget: "Förslaget borttaget",
  forslag_svar: "Kunden svarade på förslaget",
  forslag_kollektion: "Förslaget gjort till klubbkollektion",
  forslag_kund_borttagen: "Ny kund borttagen",
  ai_bild_aterstalld: "AI-bildens beskärning ångrad",
  raderad: "Raderad",
} as const;
export type Handelse = keyof typeof HANDELSER;

export type NyHandelse = {
  handelse: Handelse;
  vem?: Vem;
  companyId?: string | null;
  designId?: string | null;
  clubId?: string | null;
  clubProductId?: string | null;
  /** AI-funktionen och modellen, när AI användes. */
  ai?: { funktion: string; modell: string } | null;
  detalj?: Record<string, unknown>;
};

/** Skriver en händelse. Saknas designen men produkten finns, hämtas designen, klubben och bolaget ur produkten. */
export async function logga(h: NyHandelse): Promise<void> {
  try {
    const vem = h.vem ?? SYSTEMET;
    await query(
      `INSERT INTO design_events (company_id, design_id, club_id, club_product_id, handelse, vem_id, vem, ai, detalj)
       SELECT coalesce($1, d.company_id), coalesce($2, c.design_id), coalesce($3, c.club_id), $4, $5, $6, $7, $8::jsonb, $9::jsonb
       FROM (SELECT 1) x
       LEFT JOIN club_products c ON c.id = $4
       LEFT JOIN designs d ON d.id = coalesce($2, c.design_id)`,
      [h.companyId ?? null, h.designId ?? null, h.clubId ?? null, h.clubProductId ?? null, h.handelse, vem.id, vem.namn, h.ai ? JSON.stringify(h.ai) : null, JSON.stringify(h.detalj ?? {})],
    );
  } catch (e) {
    console.error("handelser/logga", h.handelse, e instanceof Error ? e.message : e);
  }
}

export type HandelseRad = { id: string; at: string; handelse: Handelse; text: string; vem: string; designId: string | null; clubId: string | null; clubProductId: string | null; ai: { funktion: string; modell: string } | null; detalj: Record<string, unknown> };

const rad = (r: Record<string, unknown>): HandelseRad => ({
  id: String(r.id),
  at: new Date(r.at as string).toISOString(),
  handelse: r.handelse as Handelse,
  text: HANDELSER[r.handelse as Handelse] ?? String(r.handelse),
  vem: String(r.vem ?? ""),
  designId: (r.design_id as string) ?? null,
  clubId: (r.club_id as string) ?? null,
  clubProductId: (r.club_product_id as string) ?? null,
  ai: (r.ai as HandelseRad["ai"]) ?? null,
  detalj: (r.detalj as Record<string, unknown>) ?? {},
});

/** Designens händelser (också dess produkters och versioners), äldst först. `bolag` null = alla bolag (Crafts lösenord utan konto). */
export async function designHandelser(designId: string, bolag: string | null, limit = 2000): Promise<HandelseRad[]> {
  const rows = await query(
    `SELECT e.* FROM design_events e
     WHERE (e.design_id = $1 OR e.design_id IN (SELECT id FROM designs WHERE parent_id = $1) OR e.club_product_id IN (SELECT id FROM club_products WHERE design_id = $1))
       AND ($2::text IS NULL OR e.company_id IS NULL OR e.company_id = $2)
     ORDER BY e.at, e.id LIMIT $3`,
    [designId, bolag, limit],
  );
  return rows.map(rad);
}

/** Bolagets händelser i en period (för nedladdning av hela loggen), nyast först. */
export async function bolagetsHandelser(bolag: string | null, f: { fran?: Date; limit?: number } = {}): Promise<HandelseRad[]> {
  const rows = await query(
    "SELECT * FROM design_events WHERE ($1::text IS NULL OR company_id = $1) AND ($2::timestamptz IS NULL OR at >= $2) ORDER BY at DESC, id DESC LIMIT $3",
    [bolag, f.fran ?? null, f.limit ?? 20000],
  );
  return rows.map(rad);
}

/** Händelserna som CSV (semikolon, som Excel på svenska läser den), med en rad per händelse. */
export function somCsv(rader: HandelseRad[]): string {
  const huvud = ["tid", "handelse", "text", "vem", "design", "klubb", "produkt", "ai_funktion", "ai_modell", "detalj"];
  const rows = rader.map((r) => csvRad([r.at, r.handelse, r.text, r.vem, r.designId, r.clubId, r.clubProductId, r.ai?.funktion, r.ai?.modell, Object.keys(r.detalj).length ? r.detalj : ""]));
  return csvHuvud(huvud) + rows.join("");
}
