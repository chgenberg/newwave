import { query } from "@/lib/poc/db";
import { insertDesign, upsertClubProducts } from "@/lib/poc/store";

/** Produkter, ordrar och beställningar för testerna av försäljningen. Importera ./hjalp före den här filen. */

let n = 0;
export type Prod = { id: string; sku: string; title: string; kind: string };

export async function tomForsaljning() {
  await query("TRUNCATE designs, club_products, orders, order_lines, b2b_orders, b2b_order_lines, production_jobs, order_events, hub_outbox, salj_rader, salj_inlasningar, salj_kallor, salj_par CASCADE");
}

export async function produkt(klubb: string, sku: string, namn: string, o: { bolag?: string; status?: string; farg?: string; /** Ett plagg ur New Waves katalog som inte är uppladdat än. */ vantar?: boolean } = {}): Promise<Prod> {
  const d = await insertDesign({ name: `D${++n}`, source: { type: "ordmall", template: "kapsel" }, companyId: o.bolag ?? "craft" });
  const [p] = await upsertClubProducts([{ designId: d.id, clubId: klubb, sku, kind: "plagg", title: namn, priceSek: 299, mockupUrl: "", spec: { club: { id: klubb, name: klubb.toUpperCase() }, product: { name: namn, ...(o.vantar ? { baseId: "nwg-1234" } : {}) }, ...(o.farg ? { color: { name: o.farg } } : {}) } as never, status: (o.status ?? "publicerad") as "publicerad" }]);
  return p;
}

/** En order i shoppen. Priset är med moms. */
export async function shoporder(klubb: string, nar: string, rader: { p: Prod; qty: number; pris: number }[], o: { bolag?: string; status?: string; nummer?: string } = {}) {
  const id = `s${++n}`;
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id, created_at) VALUES ($1, $2, $3, '{}', 0, $4, 't', $5, $6)", [id, o.nummer ?? `N${n}`, klubb, o.status ?? "mottagen", o.bolag ?? "craft", new Date(`${nar}T12:00:00Z`)]);
  for (const [i, r] of rader.entries())
    await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, qty, unit_sek) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)", [`${id}-${i}`, id, i, r.p.id, r.p.sku, r.p.kind, r.p.title, r.qty, r.pris]);
  return id;
}

/** En beställning ur portalen. Priset är utan moms, eller null när New Wave sätter det. */
export async function bestallning(klubb: string, nar: string, rader: { p: Prod; qty: number; pris: number | null }[], o: { bolag?: string; status?: string; kanal?: string; av?: string; kund?: string | null; bekraftad?: string | null; nummer?: string } = {}) {
  const id = `b${++n}`;
  const status = o.status ?? "bekraftad";
  const bekraftad = o.bekraftad === undefined ? (status === "utkast" ? null : nar) : o.bekraftad;
  await query("INSERT INTO b2b_orders (id, number, company_id, club_id, club_name, kanal, skapad_av, status, netto, bekraftad_at, created_at, kund_id) VALUES ($1, $2, $3, $4, $4, $5, $6, $7, 0, $8, $9, $10)", [
    id,
    o.nummer ?? `B-${n}`,
    o.bolag ?? "craft",
    klubb,
    o.kanal ?? "personal",
    o.av ?? "usr-personal",
    status,
    bekraftad ? new Date(`${bekraftad}T12:00:00Z`) : null,
    new Date(`${nar}T12:00:00Z`),
    o.kund ?? null,
  ]);
  for (const [i, r] of rader.entries())
    await query("INSERT INTO b2b_order_lines (id, order_id, pos, club_product_id, sku, title, qty, unit_price) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", [`${id}-${i}`, id, i, r.p.id, r.p.sku, r.p.title, r.qty, r.pris]);
  return id;
}
