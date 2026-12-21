import { kategori, type Kategori } from "@/lib/oversikt/kategori";
import { catalogProduct } from "@/lib/poc/catalog";
import { type Db, newId, query, tx } from "@/lib/poc/db";
import { stockMap } from "@/lib/poc/hub/stock";
import { type SizeStock, sizeStock } from "@/lib/poc/hub/stock-rules";
import { leveransFel } from "./leverans";

/**
 * Bulk- och B2B-beställningarna (New Waves krav 11 och 15): samma orderlogik för personalen, klubbarna och partnerna.
 * Sortimentet är klubbens publicerade produkter i bolaget. Priset räknas alltid här, på servern: bolagets prislista,
 * annars klubbshoppens pris med bolagets rabatt, annars inget pris (New Wave sätter det). Minsta antal gäller per
 * produkt över alla storlekar. Lagret visas storlek för storlek; det som är slut restnoteras och stoppar inte ordern.
 * Vem som får beställa för vilken klubb avgörs av anroparen (lib/konto: behörigheten "bestalla" och klubbspärren).
 */

export const KANALER = ["personal", "klubb", "partner"] as const;
export type Kanal = (typeof KANALER)[number];
export const B2B_STATUSAR = ["utkast", "att_godkanna", "bekraftad", "skickad", "avvikelse", "levererad", "avbruten"] as const;
export type B2bStatus = (typeof B2B_STATUSAR)[number];
export const B2B_STATUS_NAMN: Record<B2bStatus, string> = {
  utkast: "Utkast",
  att_godkanna: "Att godkänna",
  bekraftad: "Bekräftad",
  skickad: "Skickad",
  avvikelse: "Avvikelse",
  levererad: "Levererad",
  avbruten: "Avbruten",
};

export const MOMS = 0.25;

export type Leverans = { namn: string; foretag?: string; adress: string; postnr: string; ort: string; land?: string; kontakt?: string; telefon?: string; epost?: string };
export type Villkor = { rabatt: number; minQty: number; godkannOver: number; villkor: string };

export class B2bError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

// ── Villkor och priser ──────────────────────────────────────────────────────

export async function villkor(companyId: string, db?: Db): Promise<Villkor> {
  const [r] = await query<{ rabatt: string; min_qty: number; godkann_over: string; villkor: string }>("SELECT rabatt, min_qty, godkann_over, villkor FROM b2b_settings WHERE company_id = $1", [companyId], db);
  if (r) return { rabatt: Number(r.rabatt), minQty: r.min_qty, godkannOver: Number(r.godkann_over), villkor: r.villkor };
  const [standard] = await query<{ rabatt: string; min_qty: number; godkann_over: string; villkor: string }>(
    "INSERT INTO b2b_settings (company_id) VALUES ($1) ON CONFLICT (company_id) DO UPDATE SET company_id = EXCLUDED.company_id RETURNING rabatt, min_qty, godkann_over, villkor",
    [companyId],
    db,
  );
  return { rabatt: Number(standard.rabatt), minQty: standard.min_qty, godkannOver: Number(standard.godkann_over), villkor: standard.villkor };
}

export async function sparaVillkor(companyId: string, v: Partial<Villkor>) {
  const nu = await villkor(companyId);
  const ny = { ...nu, ...v };
  if (!(ny.rabatt >= 0 && ny.rabatt < 1) || !(ny.minQty >= 1 && ny.minQty <= 10_000) || !(ny.godkannOver >= 0)) throw new B2bError("Ogiltiga villkor.");
  await query("UPDATE b2b_settings SET rabatt = $2, min_qty = $3, godkann_over = $4, villkor = $5, updated_at = now() WHERE company_id = $1", [companyId, ny.rabatt, Math.round(ny.minQty), ny.godkannOver, ny.villkor.slice(0, 2000)]);
  return ny;
}

/** Ett pris i bolagets prislista (null tar bort det: rabatten gäller igen). */
export async function sattPris(companyId: string, sku: string, pris: number | null, minQty?: number) {
  if (pris === null) return void (await query("DELETE FROM b2b_prices WHERE company_id = $1 AND sku = $2", [companyId, sku]));
  if (!(pris >= 0) || (minQty !== undefined && !(minQty >= 1))) throw new B2bError("Ogiltigt pris.");
  await query(
    "INSERT INTO b2b_prices (company_id, sku, price, min_qty) VALUES ($1, $2, $3, $4) ON CONFLICT (company_id, sku) DO UPDATE SET price = $3, min_qty = $4, updated_at = now()",
    [companyId, sku, pris, Math.round(minQty ?? 1)],
  );
}

/** Bolagets egna priser, artikel för artikel (för prislistan i gränssnittet). */
export async function allaPriser(companyId: string): Promise<Record<string, { pris: number; minQty: number }>> {
  const rader = await query<{ sku: string; price: string; min_qty: number }>("SELECT sku, price, min_qty FROM b2b_prices WHERE company_id = $1", [companyId]);
  return Object.fromEntries(rader.map((r) => [r.sku, { pris: Number(r.price), minQty: r.min_qty }]));
}

type Prislista = Map<string, { pris: number; minQty: number }>;
async function prislista(companyId: string, skus: string[], db?: Db): Promise<Prislista> {
  if (!skus.length) return new Map();
  const rader = await query<{ sku: string; price: string; min_qty: number }>("SELECT sku, price, min_qty FROM b2b_prices WHERE company_id = $1 AND sku = ANY($2::text[])", [companyId, skus], db);
  return new Map(rader.map((r) => [r.sku, { pris: Number(r.price), minQty: r.min_qty }]));
}

export type Prisklla = "prislista" | "rabatt" | "saknas";
/** Priset för en artikel: prislistan, annars shoppens pris minus rabatten (hela kronor), annars inget. */
export function prisFor(sku: string, shopPris: number, lista: Prislista, v: Villkor): { pris: number | null; minQty: number; kalla: Prisklla } {
  const l = lista.get(sku);
  if (l) return { pris: l.pris, minQty: Math.max(l.minQty, 1), kalla: "prislista" };
  if (shopPris > 0) return { pris: Math.round(shopPris * (1 - v.rabatt)), minQty: v.minQty, kalla: "rabatt" };
  return { pris: null, minQty: v.minQty, kalla: "saknas" };
}

// ── Sortimentet ─────────────────────────────────────────────────────────────

export type SortimentRad = {
  clubProductId: string;
  sku: string;
  title: string;
  designId: string;
  designName: string;
  mockupUrl: string;
  kategori: Kategori;
  storlekar: SizeStock[];
  pris: number | null;
  minQty: number;
  kalla: Prisklla;
};

type ProduktRad = { id: string; sku: string; title: string; price_sek: string; mockup_url: string; kind: string; spec: Record<string, unknown>; design_id: string; design_name: string; club_name: string };

async function klubbensProdukter(companyId: string, clubId: string, db?: Db): Promise<ProduktRad[]> {
  return query<ProduktRad>(
    `SELECT cp.id, cp.sku, cp.title, cp.price_sek, cp.mockup_url, cp.kind, cp.spec, d.id AS design_id, d.name AS design_name, coalesce(cp.spec->'club'->>'name', cp.club_id) AS club_name
     FROM club_products cp JOIN designs d ON d.id = cp.design_id
     WHERE cp.club_id = $1 AND cp.status = 'publicerad' AND d.company_id = $2 ORDER BY d.created_at DESC, cp.title`,
    [clubId, companyId],
    db,
  );
}

const storlekarFor = (sku: string) => catalogProduct(sku)?.sizes ?? ["One size"];

/** Klubbens godkända sortiment med bolagets priser och lagret storlek för storlek. */
export async function sortiment(companyId: string, clubId: string): Promise<SortimentRad[]> {
  const produkter = await klubbensProdukter(companyId, clubId);
  const skus = [...new Set(produkter.map((p) => p.sku))];
  const [v, lista, lager] = await Promise.all([villkor(companyId), prislista(companyId, skus), stockMap(skus).catch(() => new Map())]);
  return produkter.map((p) => {
    const pr = prisFor(p.sku, Number(p.price_sek), lista, v);
    const namn = (p.spec?.product as { name?: string } | undefined)?.name ?? p.title;
    return {
      clubProductId: p.id,
      sku: p.sku,
      title: p.title,
      designId: p.design_id,
      designName: p.design_name,
      mockupUrl: p.mockup_url,
      kategori: kategori(p.kind, namn),
      storlekar: storlekarFor(p.sku).map((s) => sizeStock(lager.get(p.sku), s)),
      ...pr,
    };
  });
}

// ── Sammanställningen ───────────────────────────────────────────────────────

export type OrderRad = { clubProductId: string; size?: string; qty: number };
type Lager = Awaited<ReturnType<typeof stockMap>>;

/** Lagret för klubbens sortiment, före en transaktion (se `sammanstall`). */
export async function klubbensLager(companyId: string, clubId: string): Promise<Lager> {
  const skus = [...new Set((await klubbensProdukter(companyId, clubId)).map((p) => p.sku))];
  return stockMap(skus).catch(() => new Map());
}
export type SammanRad = OrderRad & { sku: string; title: string; pris: number | null; summa: number | null; lager: SizeStock };
export type Sammanstallning = {
  clubName: string;
  rader: SammanRad[];
  perProdukt: { clubProductId: string; title: string; antal: number; minQty: number; underMin: boolean }[];
  netto: number;
  moms: number;
  brutto: number;
  prisSaknas: boolean;
  /** Det som stoppar en bekräftelse: minsta antal, okända produkter eller storlekar. */
  fel: string[];
  /** Det som inte stoppar: restnoteringar och priser som New Wave sätter. */
  varningar: string[];
  villkor: string;
};

const MAX_RADER = 400;

/**
 * Räknar ordern på servern: varje rad mot klubbens sortiment, priset, summan, minsta antal per produkt och lagret.
 * Rader med samma produkt och storlek slås ihop.
 */
export async function sammanstall(companyId: string, clubId: string, in_: OrderRad[], db?: Db, lagret?: Lager): Promise<Sammanstallning> {
  if (in_.length > MAX_RADER) throw new B2bError(`Högst ${MAX_RADER} rader per order.`);
  const produkter = new Map((await klubbensProdukter(companyId, clubId, db)).map((p) => [p.id, p]));
  const skus = [...new Set([...produkter.values()].map((p) => p.sku))];
  // Inne i en transaktion hämtas lagret aldrig här: det går genom en annan anslutning ur poolen, och en transaktion
  // som väntar på poolen kan låsa allt (anroparen hämtar det före transaktionen, med `klubbensLager`).
  const [v, lista, lager] = await Promise.all([villkor(companyId, db), prislista(companyId, skus, db), lagret ?? (db ? new Map() : klubbensLager(companyId, clubId))]);
  const fel: string[] = [];
  const varningar: string[] = [];
  const ihop = new Map<string, OrderRad>();
  for (const r of in_) {
    const qty = Math.floor(Number(r.qty));
    if (!(qty > 0)) continue;
    const key = `${r.clubProductId}\n${r.size ?? ""}`;
    const fore = ihop.get(key);
    ihop.set(key, { clubProductId: r.clubProductId, size: r.size, qty: (fore?.qty ?? 0) + Math.min(qty, 100_000) });
  }
  const rader: SammanRad[] = [];
  for (const r of ihop.values()) {
    const p = produkter.get(r.clubProductId);
    if (!p) {
      fel.push("En produkt finns inte i klubbens sortiment.");
      continue;
    }
    const storlekar = storlekarFor(p.sku);
    const size = r.size ?? (storlekar.length === 1 ? storlekar[0] : undefined);
    if (!size || !storlekar.includes(size)) {
      fel.push(`${p.title}: välj en storlek (${storlekar.join(", ")}).`);
      continue;
    }
    const pr = prisFor(p.sku, Number(p.price_sek), lista, v);
    const l = sizeStock(lager.get(p.sku), size);
    if (l.state === "slut" || (l.available !== null && l.available < r.qty)) varningar.push(`${p.title} ${size}: ${l.available ? `${l.available} i lager, resten restnoteras` : "slut i lager, restnoteras"}.`);
    rader.push({ ...r, size, sku: p.sku, title: p.title, pris: pr.pris, summa: pr.pris === null ? null : pr.pris * r.qty, lager: l });
  }
  const perProdukt = [...new Set(rader.map((r) => r.clubProductId))].map((id) => {
    const p = produkter.get(id)!;
    const antal = rader.filter((r) => r.clubProductId === id).reduce((s, r) => s + r.qty, 0);
    const { minQty } = prisFor(p.sku, Number(p.price_sek), lista, v);
    return { clubProductId: id, title: p.title, antal, minQty, underMin: antal < minQty };
  });
  for (const p of perProdukt) if (p.underMin) fel.push(`${p.title}: minst ${p.minQty} st (nu ${p.antal}).`);
  const prisSaknas = rader.some((r) => r.pris === null);
  if (prisSaknas) varningar.push("Priset för en eller flera produkter sätts av New Wave och står i orderbekräftelsen.");
  const netto = rader.reduce((s, r) => s + (r.summa ?? 0), 0);
  const moms = Math.round(netto * MOMS * 100) / 100;
  return { clubName: produkter.values().next().value?.club_name ?? clubId, rader, perProdukt, netto, moms, brutto: netto + moms, prisSaknas, fel: [...new Set(fel)], varningar, villkor: v.villkor };
}

// ── Ordrarna ────────────────────────────────────────────────────────────────

export type B2bOrder = {
  id: string;
  number: string;
  companyId: string;
  clubId: string;
  clubName: string;
  kanal: Kanal;
  skapadAv: string;
  status: B2bStatus;
  leverans: Partial<Leverans>;
  referens?: string;
  notering?: string;
  netto: number;
  prisSaknas: boolean;
  rader: { clubProductId: string; sku: string; title: string; size: string | null; qty: number; pris: number | null; minQty: number }[];
  bekraftadAt?: string;
  godkandAt?: string;
  godkandAv?: string;
  skickadAt?: string;
  externRef?: string;
  avvikelse?: string;
  createdAt: string;
  updatedAt: string;
};

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : undefined);

async function laddaOrder(where: string, params: unknown[], db?: Db): Promise<B2bOrder[]> {
  const ordrar = await query(`SELECT * FROM b2b_orders WHERE ${where}`, params, db);
  if (!ordrar.length) return [];
  const rader = await query("SELECT * FROM b2b_order_lines WHERE order_id = ANY($1::text[]) ORDER BY order_id, pos", [ordrar.map((o) => o.id)], db);
  return ordrar.map((o) => ({
    id: String(o.id),
    number: String(o.number),
    companyId: String(o.company_id),
    clubId: String(o.club_id),
    clubName: String(o.club_name),
    kanal: o.kanal as Kanal,
    skapadAv: String(o.skapad_av),
    status: o.status as B2bStatus,
    leverans: (o.leverans as Partial<Leverans>) ?? {},
    ...(o.referens ? { referens: String(o.referens) } : {}),
    ...(o.notering ? { notering: String(o.notering) } : {}),
    netto: Number(o.netto),
    prisSaknas: Boolean(o.pris_saknas),
    rader: rader
      .filter((r) => r.order_id === o.id)
      .map((r) => ({ clubProductId: String(r.club_product_id), sku: String(r.sku), title: String(r.title), size: (r.size as string | null) ?? null, qty: Number(r.qty), pris: r.unit_price === null ? null : Number(r.unit_price), minQty: Number(r.min_qty) })),
    ...(o.bekraftad_at ? { bekraftadAt: iso(o.bekraftad_at) } : {}),
    ...(o.godkand_at ? { godkandAt: iso(o.godkand_at), godkandAv: String(o.godkand_av) } : {}),
    ...(o.skickad_at ? { skickadAt: iso(o.skickad_at) } : {}),
    ...(o.extern_ref ? { externRef: String(o.extern_ref) } : {}),
    ...(o.avvikelse ? { avvikelse: String(o.avvikelse) } : {}),
    createdAt: iso(o.created_at)!,
    updatedAt: iso(o.updated_at)!,
  }));
}

/** En order i bolaget, och (för den med klubbspärr) bara bland klubbarna i `klubbar`. */
export async function hamtaOrder(id: string, companyId: string, klubbar?: string[], db?: Db): Promise<B2bOrder | null> {
  const [o] = await laddaOrder("id = $1 AND company_id = $2 AND ($3::text[] IS NULL OR club_id = ANY($3))", [id, companyId, klubbar ?? null], db);
  return o ?? null;
}

export async function listaOrdrar(f: { companyId: string; klubbar?: string[]; status?: B2bStatus; limit?: number }): Promise<B2bOrder[]> {
  return laddaOrder(`company_id = $1 AND ($2::text[] IS NULL OR club_id = ANY($2)) AND ($3::text IS NULL OR status = $3) ORDER BY created_at DESC LIMIT ${Math.min(Math.max(f.limit ?? 100, 1), 1000)}`, [f.companyId, f.klubbar ?? null, f.status ?? null]);
}

const rensaLeverans = (l: Partial<Leverans> | undefined): Partial<Leverans> =>
  Object.fromEntries(
    (["namn", "foretag", "adress", "postnr", "ort", "land", "kontakt", "telefon", "epost"] as const).flatMap((k) => (typeof l?.[k] === "string" && l[k]!.trim() ? [[k, l[k]!.trim().slice(0, 200)]] : [])),
  );

/**
 * Sparar ordern som utkast: ny, eller med nya rader och uppgifter så länge den är ett utkast. Priserna sparas som de
 * räknades nu; de räknas om vid bekräftelsen.
 */
export async function sparaUtkast(o: { id?: string; companyId: string; clubId: string; kanal: Kanal; anvandare: string; rader: OrderRad[]; leverans?: Partial<Leverans>; referens?: string; notering?: string }): Promise<{ order: B2bOrder; sammanstallning: Sammanstallning }> {
  const lager = await klubbensLager(o.companyId, o.clubId);
  return tx(async (db) => {
    const s = await sammanstall(o.companyId, o.clubId, o.rader, db, lager);
    if (!s.rader.length) throw new B2bError(s.fel[0] ?? "Lägg till minst en produkt.");
    let id = o.id;
    if (id) {
      const [fore] = await query<{ status: string; club_id: string }>("SELECT status, club_id FROM b2b_orders WHERE id = $1 AND company_id = $2 FOR UPDATE", [id, o.companyId], db);
      if (!fore || fore.club_id !== o.clubId) throw new B2bError("Ordern finns inte.", 404);
      if (fore.status !== "utkast") throw new B2bError("Ordern är redan bekräftad.", 409);
      await query("UPDATE b2b_orders SET leverans = $2, referens = $3, notering = $4, netto = $5, pris_saknas = $6, updated_at = now() WHERE id = $1", [id, JSON.stringify(rensaLeverans(o.leverans)), o.referens?.trim() || null, o.notering?.trim() || null, s.netto, s.prisSaknas], db);
      await query("DELETE FROM b2b_order_lines WHERE order_id = $1", [id], db);
    } else {
      id = newId("b2b");
      const [{ n }] = await query<{ n: string }>("SELECT nextval('b2b_order_number') AS n", [], db);
      await query(
        `INSERT INTO b2b_orders (id, number, company_id, club_id, club_name, kanal, skapad_av, leverans, referens, notering, netto, pris_saknas)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [id, `B-${n}`, o.companyId, o.clubId, s.clubName, o.kanal, o.anvandare, JSON.stringify(rensaLeverans(o.leverans)), o.referens?.trim() || null, o.notering?.trim() || null, s.netto, s.prisSaknas],
        db,
      );
    }
    const minQty = new Map(s.perProdukt.map((p) => [p.clubProductId, p.minQty]));
    for (const [pos, r] of s.rader.entries())
      await query("INSERT INTO b2b_order_lines (id, order_id, pos, club_product_id, sku, title, size, qty, unit_price, min_qty) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)", [newId("b2r"), id, pos, r.clubProductId, r.sku, r.title, r.size ?? null, r.qty, r.pris, minQty.get(r.clubProductId) ?? 1], db);
    return { order: (await hamtaOrder(id, o.companyId, undefined, db))!, sammanstallning: s };
  });
}

/**
 * Bekräftar utkastet efter en ny sammanställning. Personalens order blir "bekraftad" direkt; en klubbs eller partners
 * blir "att_godkanna" när bolaget kräver godkännande över ett belopp (0 = alltid). Svarar med det nya läget.
 */
export async function bekrafta(id: string, companyId: string, anvandare: string): Promise<{ status: B2bStatus; sammanstallning: Sammanstallning }> {
  const fore = await hamtaOrder(id, companyId);
  const lager = fore ? await klubbensLager(companyId, fore.clubId) : new Map();
  return tx(async (db) => {
    const o = await hamtaOrder(id, companyId, undefined, db);
    if (!o) throw new B2bError("Ordern finns inte.", 404);
    if (o.status !== "utkast") throw new B2bError("Ordern är redan bekräftad.", 409);
    const s = await sammanstall(companyId, o.clubId, o.rader.map((r) => ({ clubProductId: r.clubProductId, size: r.size ?? undefined, qty: r.qty })), db, lager);
    if (s.fel.length) throw new B2bError(s.fel.join(" "));
    const lev = Object.entries(leveransFel(o.leverans));
    if (lev.length) throw new B2bError(`Rätta leveransadressen: ${lev.map(([, text]) => text).join(" ")}`);
    const v = await villkor(companyId, db);
    const status: B2bStatus = o.kanal === "personal" || (v.godkannOver > 0 && s.netto <= v.godkannOver) ? "bekraftad" : "att_godkanna";
    await query("UPDATE b2b_orders SET status = $2, netto = $3, pris_saknas = $4, bekraftad_av = $5, bekraftad_at = now(), updated_at = now() WHERE id = $1", [id, status, s.netto, s.prisSaknas, anvandare], db);
    return { status, sammanstallning: s };
  });
}

/** Personalen godkänner en klubbs eller partners order. */
export async function godkannOrder(id: string, companyId: string, anvandare: string): Promise<void> {
  const r = await query("UPDATE b2b_orders SET status = 'bekraftad', godkand_av = $3, godkand_at = now(), updated_at = now() WHERE id = $1 AND company_id = $2 AND status = 'att_godkanna' RETURNING id", [id, companyId, anvandare]);
  if (!r.length) throw new B2bError("Ordern väntar inte på godkännande.", 409);
}

/** Avbryter en order som inte har skickats. */
export async function avbrytOrder(id: string, companyId: string, skal?: string): Promise<void> {
  const r = await query("UPDATE b2b_orders SET status = 'avbruten', avvikelse = coalesce($3, avvikelse), updated_at = now() WHERE id = $1 AND company_id = $2 AND status IN ('utkast', 'att_godkanna', 'bekraftad', 'avvikelse') RETURNING id", [id, companyId, skal?.trim() || null]);
  if (!r.length) throw new B2bError("Ordern går inte att avbryta längre.", 409);
}

/** Klubbarna i bolaget som har ett sortiment att beställa ur (publicerade produkter), och (med klubbspärr) bara de egna. */
export async function klubbarMedSortiment(companyId: string, klubbar?: string[]): Promise<{ id: string; namn: string; produkter: number }[]> {
  const rader = await query<{ club_id: string; namn: string; n: string }>(
    `SELECT cp.club_id, max(coalesce(cp.spec->'club'->>'name', cp.club_id)) AS namn, count(*) AS n
     FROM club_products cp JOIN designs d ON d.id = cp.design_id
     WHERE cp.status = 'publicerad' AND d.company_id = $1 AND ($2::text[] IS NULL OR cp.club_id = ANY($2))
     GROUP BY cp.club_id ORDER BY lower(max(coalesce(cp.spec->'club'->>'name', cp.club_id)))`,
    [companyId, klubbar ?? null],
  );
  return rader.map((r) => ({ id: r.club_id, namn: r.namn, produkter: Number(r.n) }));
}
