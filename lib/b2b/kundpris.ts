import { type Db, newId, query, tx } from "@/lib/poc/db";

/**
 * Kundernas prislistor (krav 11.2, 14.4): en lista för en kund, en klubb eller en grupp av dem, ovanpå bolagets
 * prislista. Listan har egna priser för vissa artiklar och en rabatt på bolagets pris för resten. En mottagare har högst
 * en lista. Vilken som gäller för en order: först listan för kunden (företaget) bakom ordern, annars klubbens – men en
 * partner får aldrig klubbens pris – annars bolagets egna priser.
 */
export type MottagarTyp = "kund" | "klubb";
export type Mottagare = { typ: MottagarTyp; id: string };
export type ListPris = { pris: number; minQty: number };
export type Kundprislista = { id: string; namn: string; rabatt: number; priser: Record<string, ListPris>; mottagare: Mottagare[] };
/** Det `prisFor` behöver. */
export type Kundpris = { id: string; namn: string; rabatt: number; priser: Map<string, ListPris> };

/** Vem ordern är till: företaget bakom den, och om beställaren är en partner (kanal "partner"). */
export type PrisFor = { kundId?: string | null; partner?: boolean };

const isTyp = (t: unknown): t is MottagarTyp => t === "kund" || t === "klubb";

/** Alla kundprislistor i bolaget, för administratören. */
export async function kundprislistor(companyId: string, db?: Db): Promise<Kundprislista[]> {
  const rader = await query<{ id: string; namn: string; rabatt: string; priser: Record<string, ListPris> | null; mottagare: Mottagare[] | null }>(
    `SELECT l.id, l.namn, l.rabatt,
       (SELECT jsonb_object_agg(p.sku, jsonb_build_object('pris', p.price, 'minQty', p.min_qty)) FROM b2b_price_list_prices p WHERE p.list_id = l.id) AS priser,
       (SELECT jsonb_agg(jsonb_build_object('typ', t.typ, 'id', t.mal_id) ORDER BY t.typ, t.mal_id) FROM b2b_price_list_targets t WHERE t.list_id = l.id) AS mottagare
     FROM b2b_price_lists l WHERE l.company_id = $1 ORDER BY lower(l.namn)`,
    [companyId],
    db,
  );
  return rader.map((r) => ({ id: r.id, namn: r.namn, rabatt: Number(r.rabatt), priser: r.priser ?? {}, mottagare: (r.mottagare ?? []).filter((m) => isTyp(m.typ)) }));
}

export class PrislistaFel extends Error {}

/** Skapar eller ändrar en lista med sina priser och mottagare. En mottagare flyttas hit från en annan lista i bolaget. */
export async function sparaKundprislista(p: { id?: string | null; companyId: string; namn: string; rabatt: number; priser: ({ sku: string } & ListPris)[]; mottagare: Mottagare[]; av: string }): Promise<string> {
  const namn = p.namn.trim().slice(0, 120);
  if (!namn) throw new PrislistaFel("Skriv ett namn på prislistan.");
  if (!(p.rabatt >= 0 && p.rabatt < 1)) throw new PrislistaFel("Rabatten ska vara 0–99 %.");
  if (p.priser.some((x) => !(x.pris > 0 && x.pris <= 100_000) || !(Number.isInteger(x.minQty) && x.minQty >= 1 && x.minQty <= 10_000))) throw new PrislistaFel("Kontrollera priserna och minsta antal.");
  return tx(async (d) => {
    const id = p.id ?? newId("pl");
    if (p.id) {
      const rader = await query("UPDATE b2b_price_lists SET namn = $3, rabatt = $4, updated_at = now() WHERE id = $1 AND company_id = $2 RETURNING id", [id, p.companyId, namn, p.rabatt], d);
      if (!rader.length) throw new PrislistaFel("Prislistan finns inte.");
    } else await query("INSERT INTO b2b_price_lists (id, company_id, namn, rabatt, created_by) VALUES ($1, $2, $3, $4, $5)", [id, p.companyId, namn, p.rabatt, p.av], d);
    await query("DELETE FROM b2b_price_list_prices WHERE list_id = $1", [id], d);
    for (const x of p.priser) await query("INSERT INTO b2b_price_list_prices (list_id, sku, price, min_qty) VALUES ($1, $2, $3, $4) ON CONFLICT (list_id, sku) DO UPDATE SET price = EXCLUDED.price, min_qty = EXCLUDED.min_qty", [id, x.sku, x.pris, x.minQty], d);
    await query("DELETE FROM b2b_price_list_targets WHERE list_id = $1", [id], d);
    // Kunder i ett annat bolag tas inte med.
    const kunder = new Set((await query<{ id: string }>("SELECT id FROM kunder WHERE company_id = $1", [p.companyId], d)).map((k) => k.id));
    for (const m of p.mottagare) {
      if (!isTyp(m.typ) || (m.typ === "kund" && !kunder.has(m.id))) continue;
      await query("INSERT INTO b2b_price_list_targets (company_id, typ, mal_id, list_id) VALUES ($1, $2, $3, $4) ON CONFLICT (company_id, typ, mal_id) DO UPDATE SET list_id = EXCLUDED.list_id", [p.companyId, m.typ, m.id, id], d);
    }
    return id;
  });
}

export async function taBortKundprislista(id: string, companyId: string) {
  await query("DELETE FROM b2b_price_lists WHERE id = $1 AND company_id = $2", [id, companyId]);
}

/** Prislistan som gäller för ordern, eller null: då gäller bolagets egna priser. */
export async function gallandeLista(companyId: string, clubId: string, f: PrisFor, db?: Db): Promise<Kundpris | null> {
  const [l] = await query<{ id: string; namn: string; rabatt: string }>(
    `SELECT l.id, l.namn, l.rabatt FROM b2b_price_list_targets t JOIN b2b_price_lists l ON l.id = t.list_id AND l.company_id = t.company_id
     WHERE t.company_id = $1 AND ((t.typ = 'kund' AND t.mal_id = $2) OR (t.typ = 'klubb' AND t.mal_id = $3 AND NOT $4::boolean AND NOT EXISTS (SELECT 1 FROM kunder k WHERE k.id = $2 AND k.typ = 'partner')))
     ORDER BY (t.typ = 'kund') DESC LIMIT 1`,
    [companyId, f.kundId ?? "", clubId, Boolean(f.partner)],
    db,
  );
  if (!l) return null;
  const priser = await query<{ sku: string; price: string; min_qty: number }>("SELECT sku, price, min_qty FROM b2b_price_list_prices WHERE list_id = $1", [l.id], db);
  return { id: l.id, namn: l.namn, rabatt: Number(l.rabatt), priser: new Map(priser.map((r) => [r.sku, { pris: Number(r.price), minQty: r.min_qty }])) };
}
