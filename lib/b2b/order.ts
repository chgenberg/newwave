import { doldaEgna, egenGrupp, egenMedSku } from "@/lib/egna/lager";
import { flodeslage } from "@/lib/halsduk/lage";
import { type Namnfalt, namnfalten } from "@/lib/namn/installning";
import { personligText, type PersonligtTryck } from "@/lib/namn/regler";
import { kategori, type Kategori } from "@/lib/oversikt/kategori";
import { catalogProduct } from "@/lib/poc/catalog";
import { type Db, newId, query, tx } from "@/lib/poc/db";
import { kanPersonifieras } from "@/lib/poc/personlig";
import { stockMap } from "@/lib/poc/hub/stock";
import { type SizeStock, sizeKey, sizeStock, specColor } from "@/lib/poc/hub/stock-rules";
import { loggaOrder } from "./handelser";
import { type Insyn, insynParam, insynSql } from "./insyn";
import { gallandeLista, type Kundpris, type PrisFor } from "./kundpris";
import { raknaLagret } from "./lager";
import { leveransFel } from "./leverans";
import { harNamn, namnnyckel, type Namnprov, provaNamnen } from "./namn";
import { medStorlek, plaggFor, type RadPlagg } from "./plagg";

/**
 * Bulk- och B2B-beställningarna (New Waves krav 11 och 15): samma orderlogik för personalen, klubbarna och partnerna.
 * Sortimentet är klubbens publicerade produkter i bolaget. Priset räknas alltid här, på servern: kundens prislista
 * (lib/b2b/kundpris.ts), bolagets prislista, annars klubbshoppens pris utan moms med bolagets rabatt, annars inget pris
 * (New Wave sätter det). Minsta antal gäller per produkt över alla storlekar. Lagret räknas per färg och storlek; räcker
 * det inte ska den som beställer godta restnoteringen innan ordern bekräftas. Vem som får beställa för vilken klubb avgörs av anroparen (lib/konto: behörigheten "bestalla" och klubbspärren).
 */

export const KANALER = ["personal", "saljare", "klubb", "partner"] as const;
export type Kanal = (typeof KANALER)[number];
export const KANAL_NAMN: Record<Kanal, string> = { personal: "Personal", saljare: "Säljare", klubb: "Klubbportalen", partner: "Partner" };
export const B2B_STATUSAR = ["utkast", "att_godkanna", "nekad", "bekraftad", "skickad", "behandlas", "pa_vag", "avvikelse", "levererad", "avbruten"] as const;
export type B2bStatus = (typeof B2B_STATUSAR)[number];
export const B2B_STATUS_NAMN: Record<B2bStatus, string> = {
  utkast: "Utkast",
  att_godkanna: "Att godkänna",
  nekad: "Behöver rättas",
  bekraftad: "Bekräftad",
  skickad: "Skickad",
  behandlas: "Behandlas",
  pa_vag: "På väg",
  avvikelse: "Avvikelse",
  levererad: "Levererad",
  avbruten: "Avbruten",
};

export const MOMS = 0.25;

export type Leverans = { namn: string; foretag?: string; adress: string; postnr: string; ort: string; land?: string; kontakt?: string; telefon?: string; epost?: string };
/** `beskedEpost`: adresser som får ett mejl när en order väntar, utöver de som får godkänna. `mejlaKund`: mejl till beställaren när ordern godkänns, nekas eller skickas. */
export type Villkor = { rabatt: number; minQty: number; godkannOver: number; villkor: string; beskedEpost: string; mejlaKund: boolean };

export class B2bError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

// ── Villkor och priser ──────────────────────────────────────────────────────

type VillkorRad = { rabatt: string; min_qty: number; godkann_over: string; villkor: string; besked_epost: string; mejla_kund: boolean };
const VILLKOR = "rabatt, min_qty, godkann_over, villkor, besked_epost, mejla_kund";
const tillVillkor = (r: VillkorRad): Villkor => ({ rabatt: Number(r.rabatt), minQty: r.min_qty, godkannOver: Number(r.godkann_over), villkor: r.villkor, beskedEpost: r.besked_epost, mejlaKund: r.mejla_kund });

export async function villkor(companyId: string, db?: Db): Promise<Villkor> {
  const [r] = await query<VillkorRad>(`SELECT ${VILLKOR} FROM b2b_settings WHERE company_id = $1`, [companyId], db);
  if (r) return tillVillkor(r);
  const [standard] = await query<VillkorRad>(`INSERT INTO b2b_settings (company_id) VALUES ($1) ON CONFLICT (company_id) DO UPDATE SET company_id = EXCLUDED.company_id RETURNING ${VILLKOR}`, [companyId], db);
  return tillVillkor(standard);
}

export async function sparaVillkor(companyId: string, v: Partial<Villkor>) {
  const nu = await villkor(companyId);
  const ny = { ...nu, ...v };
  if (!(ny.rabatt >= 0 && ny.rabatt < 1) || !(ny.minQty >= 1 && ny.minQty <= 10_000) || !(ny.godkannOver >= 0 && ny.godkannOver <= 100_000_000)) throw new B2bError("Ogiltiga villkor.");
  await query("UPDATE b2b_settings SET rabatt = $2, min_qty = $3, godkann_over = $4, villkor = $5, besked_epost = $6, mejla_kund = $7, updated_at = now() WHERE company_id = $1", [companyId, ny.rabatt, Math.round(ny.minQty), ny.godkannOver, ny.villkor.slice(0, 4000), ny.beskedEpost.slice(0, 1000), ny.mejlaKund]);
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

export type Prisklla = "kundpris" | "prislista" | "rabatt" | "saknas";

/**
 * Bolagets pris för en artikel, exklusive moms: prislistan, annars klubbshoppens pris (som visas med moms) utan momsen
 * och med rabatten, i hela kronor; annars inget. Med en kundprislista (`kund`): listans pris, annars listans rabatt på
 * bolagets pris.
 */
export function prisFor(sku: string, shopPris: number, lista: Prislista, v: Pick<Villkor, "rabatt" | "minQty">, kund?: Kundpris | null): { pris: number | null; minQty: number; kalla: Prisklla } {
  const l = lista.get(sku);
  const bas: { pris: number | null; minQty: number; kalla: Prisklla } = l
    ? { pris: l.pris, minQty: Math.max(l.minQty, 1), kalla: "prislista" }
    : shopPris > 0
      ? { pris: Math.round((shopPris / (1 + MOMS)) * (1 - v.rabatt)), minQty: v.minQty, kalla: "rabatt" }
      : { pris: null, minQty: v.minQty, kalla: "saknas" };
  if (!kund) return bas;
  const eget = kund.priser.get(sku);
  if (eget) return { pris: eget.pris, minQty: Math.max(eget.minQty, 1), kalla: "kundpris" };
  return kund.rabatt > 0 && bas.pris !== null ? { ...bas, pris: Math.round(bas.pris * (1 - kund.rabatt) * 100) / 100, kalla: "kundpris" } : bas;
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
  /** Plaggets färg och New Waves artikelnummer, för den som beställer. */
  farg?: RadPlagg["farg"];
  nwNr?: string;
  /** Bolagets egen produkt (lib/egna). */
  egen?: true;
  /** Plagget går att beställa med namn, nummer eller båda. */
  personlig?: Namnfalt;
};

type ProduktRad = { id: string; sku: string; title: string; price_sek: string; mockup_url: string; kind: string; spec: Record<string, unknown>; design_id: string; design_name: string; club_name: string };

/** Klubbens publicerade produkter, utan bolagets egna som är dolda (lib/egna): de säljs inte längre. */
async function klubbensProdukter(companyId: string, clubId: string, db?: Db): Promise<ProduktRad[]> {
  return query<ProduktRad>(
    `SELECT cp.id, cp.sku, cp.title, cp.price_sek, cp.mockup_url, cp.kind, cp.spec, d.id AS design_id, d.name AS design_name, coalesce(cp.spec->'club'->>'name', cp.club_id) AS club_name
     FROM club_products cp JOIN designs d ON d.id = cp.design_id
     WHERE cp.club_id = $1 AND cp.status = 'publicerad' AND d.company_id = $2 AND NOT (cp.sku = ANY($3::text[])) ORDER BY d.created_at DESC, cp.title`,
    [clubId, companyId, doldaEgna(companyId)],
    db,
  );
}

/** Plaggets färg som lagret räknar den: hubbens saldon är per färg, och en svart tröja i lager hjälper inte den vita. */
const fargFor = (p: Pick<ProduktRad, "sku" | "spec">) => specColor(p.spec, catalogProduct(p.sku)?.colors);

const storlekarFor = (sku: string) => catalogProduct(sku)?.sizes ?? ["One size"];

/** Klubbens godkända sortiment med priserna för den som beställer (`f`) och lagret i plaggets färg, storlek för storlek. */
export async function sortiment(companyId: string, clubId: string, f: PrisFor = {}): Promise<SortimentRad[]> {
  const produkter = await klubbensProdukter(companyId, clubId);
  const skus = [...new Set(produkter.map((p) => p.sku))];
  const [v, lista, kund, lager, plagg] = await Promise.all([villkor(companyId), prislista(companyId, skus), gallandeLista(companyId, clubId, f), stockMap(skus).catch(() => new Map()), plaggFor(produkter.map((p) => p.id))]);
  const { halsduk } = await flodeslage(companyId);
  const medNamn = await namnfalten(produkter.map((p) => ({ id: p.id, designId: p.design_id, clubId, sku: p.sku, kind: p.kind as "plagg" | "halsduk", spec: p.spec })), () => companyId);
  return produkter.map((p) => {
    const pr = prisFor(p.sku, Number(p.price_sek), lista, v, kund);
    const pl = plagg.get(p.id);
    const farg = fargFor(p);
    const namn = (p.spec?.product as { name?: string } | undefined)?.name ?? p.title;
    return {
      clubProductId: p.id,
      sku: p.sku,
      title: p.title,
      designId: p.design_id,
      designName: p.design_name,
      mockupUrl: p.mockup_url,
      kategori: egenGrupp(p.sku) ?? kategori(p.kind, namn),
      storlekar: storlekarFor(p.sku).map((s) => sizeStock(lager.get(p.sku), s, farg)),
      ...pr,
      ...(pl?.farg ? { farg: pl.farg } : {}),
      ...(pl?.nw ? { nwNr: pl.nw.nr } : {}),
      ...(pl?.egen ? { egen: true as const } : {}),
      ...(medNamn.has(p.id) ? { personlig: medNamn.get(p.id) } : halsduk && kanPersonifieras({ kind: p.kind as "plagg" | "halsduk", spec: p.spec, status: "publicerad" }) ? { personlig: { namn: true, nummer: true, stickas: true as const } } : {}),
    };
  });
}

// ── Sammanställningen ───────────────────────────────────────────────────────

/** `namn` och `nummer`: det som trycks på plaggen på raden, som beställaren skrev det. `text`: den egna texten på halsduken i stället. */
export type OrderRad = { clubProductId: string; size?: string; qty: number; namn?: string; nummer?: string; text?: string };
type Lager = Awaited<ReturnType<typeof stockMap>>;

/** Lagret för klubbens sortiment, före en transaktion (se `sammanstall`). */
export async function klubbensLager(companyId: string, clubId: string): Promise<Lager> {
  const skus = [...new Set((await klubbensProdukter(companyId, clubId)).map((p) => p.sku))];
  return stockMap(skus).catch(() => new Map());
}
/** `saknas`: så många av raden som inte finns i lager, när hela ordern räknas ihop. */
export type SammanRad = OrderRad & { sku: string; title: string; pris: number | null; summa: number | null; lager: SizeStock; saknas: number; personlig?: PersonligtTryck };
/** En rad där lagret inte räcker, som den som beställer ska godta före bekräftelsen. */
export type Brist = { clubProductId: string; title: string; size: string; antal: number; finns: number; eta?: string };
export class BristFel extends B2bError {
  constructor(readonly brister: Brist[]) {
    super("Lagret räcker inte för hela ordern.", 409);
  }
}
export type Sammanstallning = {
  clubName: string;
  rader: SammanRad[];
  perProdukt: { clubProductId: string; title: string; antal: number; minQty: number; underMin: boolean }[];
  netto: number;
  moms: number;
  brutto: number;
  prisSaknas: boolean;
  /** Det som stoppar en bekräftelse: minsta antal, okända produkter eller storlekar, och namn som inte går att trycka. */
  fel: string[];
  /** Namnen som inte går att trycka. De stoppar också ett utkast: en rad ska aldrig sparas utan sitt namn. */
  namnfel: string[];
  /** Det som inte stoppar: restnoteringar och priser som New Wave sätter. */
  varningar: string[];
  brister: Brist[];
  villkor: string;
};

const MAX_RADER = 400;

/**
 * Räknar ordern på servern: varje rad mot klubbens sortiment, priset, summan, minsta antal per produkt och lagret.
 * Rader med samma produkt, storlek och namn slås ihop. `namnen`: namnen och numren, prövade före transaktionen
 * (`provaNamnen` i ./namn.ts).
 */
export async function sammanstall(companyId: string, clubId: string, in_: OrderRad[], db?: Db, lagret?: Lager, f: PrisFor = {}, namnen?: Namnprov): Promise<Sammanstallning> {
  if (in_.length > MAX_RADER) throw new B2bError(`Högst ${MAX_RADER} rader per order.`);
  const produkter = new Map((await klubbensProdukter(companyId, clubId, db)).map((p) => [p.id, p]));
  const skus = [...new Set([...produkter.values()].map((p) => p.sku))];
  // Inne i en transaktion hämtas lagret aldrig här: det går genom en annan anslutning ur poolen, och en transaktion
  // som väntar på poolen kan låsa allt (anroparen hämtar det före transaktionen, med `klubbensLager`).
  const [v, lista, kund, lager] = await Promise.all([villkor(companyId, db), prislista(companyId, skus, db), gallandeLista(companyId, clubId, f, db), lagret ?? (db ? new Map() : klubbensLager(companyId, clubId))]);
  const prov: Namnprov = namnen ?? (db ? new Map() : await provaNamnen(companyId, clubId, in_));
  const fel: string[] = [];
  const namnfel: string[] = [];
  const varningar: string[] = [];
  const brister: Brist[] = [];
  /** Det som är kvar per artikel, färg och storlek: två tryck på samma plagg delar på samma lager. */
  const kvar = new Map<string, number>();
  const ihop = new Map<string, OrderRad & { personlig?: PersonligtTryck }>();
  for (const r of in_) {
    const qty = Math.floor(Number(r.qty));
    if (!(qty > 0)) continue;
    let personlig: PersonligtTryck | undefined;
    if (harNamn(r) && produkter.has(r.clubProductId)) {
      const k = prov.get(namnnyckel(r));
      if (!k?.ok) {
        namnfel.push(`${personligText(r)}: ${k?.fel ?? "namnet gick inte att pröva."}`);
        continue;
      }
      personlig = k.personlig;
    }
    const key = `${r.clubProductId}\n${r.size ?? ""}${personlig ? `\n${personlig.namn}\n${personlig.nummer ?? ""}${personlig.text ? `\n${personlig.text}` : ""}` : ""}`;
    const fore = ihop.get(key);
    ihop.set(key, { clubProductId: r.clubProductId, size: r.size, qty: (fore?.qty ?? 0) + Math.min(qty, 100_000), ...(personlig ? { personlig } : {}) });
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
    const pr = prisFor(p.sku, Number(p.price_sek), lista, v, kund);
    const farg = fargFor(p);
    const l = sizeStock(lager.get(p.sku), size, farg);
    let saknas = 0;
    if (l.available !== null) {
      const key = `${p.sku}\n${farg?.hex ?? farg?.names[0] ?? ""}\n${sizeKey(size)}`;
      const finns = kvar.get(key) ?? l.available;
      saknas = Math.max(0, r.qty - finns);
      kvar.set(key, Math.max(0, finns - r.qty));
      if (saknas) {
        brister.push({ clubProductId: p.id, title: p.title, size, antal: r.qty, finns: r.qty - saknas, ...(l.eta ? { eta: l.eta } : {}) });
        varningar.push(`${p.title} ${size}: ${r.qty - saknas ? `${r.qty - saknas} i lager, resten restnoteras` : "slut i lager, restnoteras"}.`);
      }
    }
    rader.push({ ...r, size, sku: p.sku, title: p.title, pris: pr.pris, summa: pr.pris === null ? null : Math.round(pr.pris * r.qty * 100) / 100, lager: l, saknas });
  }
  const perProdukt = [...new Set(rader.map((r) => r.clubProductId))].map((id) => {
    const p = produkter.get(id)!;
    const antal = rader.filter((r) => r.clubProductId === id).reduce((s, r) => s + r.qty, 0);
    const { minQty } = prisFor(p.sku, Number(p.price_sek), lista, v, kund);
    return { clubProductId: id, title: p.title, antal, minQty, underMin: antal < minQty };
  });
  for (const p of perProdukt) if (p.underMin) fel.push(`${p.title}: minst ${p.minQty} st (nu ${p.antal}).`);
  const utanPris = rader.filter((r) => r.pris === null);
  const prisSaknas = utanPris.length > 0;
  if (utanPris.some((r) => !egenMedSku(r.sku))) varningar.push("Priset för en eller flera produkter sätts av New Wave och står i orderbekräftelsen.");
  else if (prisSaknas) varningar.push("Priset saknas för en eller flera egna produkter och står i orderbekräftelsen.");
  const netto = Math.round(rader.reduce((s, r) => s + (r.summa ?? 0), 0) * 100) / 100;
  const moms = Math.round(netto * MOMS * 100) / 100;
  return { clubName: produkter.values().next().value?.club_name ?? clubId, rader, perProdukt, netto, moms, brutto: netto + moms, prisSaknas, fel: [...new Set([...namnfel, ...fel])], namnfel: [...new Set(namnfel)], varningar, brister, villkor: v.villkor };
}

// ── Ordrarna ────────────────────────────────────────────────────────────────

export type Sparning = { transportor?: string; nummer?: string; lank?: string };
export type B2bOrderRad = { clubProductId: string; sku: string; title: string; size: string | null; qty: number; pris: number | null; minQty: number; plagg: RadPlagg; saknas: number; personlig?: PersonligtTryck };
export type B2bOrder = {
  id: string;
  number: string;
  companyId: string;
  clubId: string;
  clubName: string;
  kanal: Kanal;
  skapadAv: string;
  /** Företaget ordern hör till (lib/konto/kund.ts), och dess namn. */
  kundId?: string;
  kund?: string;
  status: B2bStatus;
  /** Räknas upp när en order som orderflödet nekat rättas och skickas igen. */
  revision: number;
  leverans: Partial<Leverans>;
  referens?: string;
  notering?: string;
  netto: number;
  prisSaknas: boolean;
  rader: B2bOrderRad[];
  bekraftadAt?: string;
  godkandAt?: string;
  godkandAv?: string;
  skickadAt?: string;
  externRef?: string;
  avvikelse?: string;
  sparning: Sparning;
  createdAt: string;
  updatedAt: string;
};

/** Ordern utan sina priser, för den som inte får se dem: det som lämnar servern ska inte bära dem heller. */
export const utanPriser = (o: B2bOrder): B2bOrder => ({ ...o, netto: 0, prisSaknas: true, rader: o.rader.map((r) => ({ ...r, pris: null })) });

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : undefined);

async function laddaOrder(where: string, params: unknown[], db?: Db): Promise<B2bOrder[]> {
  const ordrar = await query(`SELECT o.*, (SELECT k.namn FROM kunder k WHERE k.id = o.kund_id) AS kund_namn FROM b2b_orders o WHERE ${where}`, params, db);
  if (!ordrar.length) return [];
  const rader = await query("SELECT * FROM b2b_order_lines WHERE order_id = ANY($1::text[]) ORDER BY order_id, pos", [ordrar.map((o) => o.id)], db);
  const perOrder = new Map<unknown, typeof rader>();
  for (const r of rader) (perOrder.get(r.order_id) ?? perOrder.set(r.order_id, []).get(r.order_id)!).push(r);
  return ordrar.map((o) => ({
    id: String(o.id),
    number: String(o.number),
    companyId: String(o.company_id),
    clubId: String(o.club_id),
    clubName: String(o.club_name),
    kanal: o.kanal as Kanal,
    skapadAv: String(o.skapad_av),
    ...(o.kund_id ? { kundId: String(o.kund_id) } : {}),
    ...(o.kund_namn ? { kund: String(o.kund_namn) } : {}),
    status: o.status as B2bStatus,
    revision: Number(o.revision ?? 1),
    leverans: (o.leverans as Partial<Leverans>) ?? {},
    ...(o.referens ? { referens: String(o.referens) } : {}),
    ...(o.notering ? { notering: String(o.notering) } : {}),
    netto: Number(o.netto),
    prisSaknas: Boolean(o.pris_saknas),
    rader: (perOrder.get(o.id) ?? [])
      .map((r) => ({
        clubProductId: String(r.club_product_id),
        sku: String(r.sku),
        title: String(r.title),
        size: (r.size as string | null) ?? null,
        qty: Number(r.qty),
        pris: r.unit_price === null ? null : Number(r.unit_price),
        minQty: Number(r.min_qty),
        plagg: (r.plagg as RadPlagg) ?? {},
        saknas: Number(r.saknas ?? 0),
        ...(r.personlig ? { personlig: r.personlig as PersonligtTryck } : {}),
      })),
    ...(o.bekraftad_at ? { bekraftadAt: iso(o.bekraftad_at) } : {}),
    ...(o.godkand_at ? { godkandAt: iso(o.godkand_at), godkandAv: String(o.godkand_av) } : {}),
    ...(o.skickad_at ? { skickadAt: iso(o.skickad_at) } : {}),
    ...(o.extern_ref ? { externRef: String(o.extern_ref) } : {}),
    ...(o.avvikelse ? { avvikelse: String(o.avvikelse) } : {}),
    sparning: (o.sparning as Sparning) ?? {},
    createdAt: iso(o.created_at)!,
    updatedAt: iso(o.updated_at)!,
  }));
}

/**
 * En order i bolaget, och (för den med klubbspärr) bara den hen får se (lib/b2b/insyn.ts, eller bara en lista klubbar).
 * Rader från före tillägget av plagg och tryck får dem ur klubbprodukten.
 */
export async function hamtaOrder(id: string, companyId: string, insyn?: Insyn | string[], db?: Db): Promise<B2bOrder | null> {
  const [o] = await laddaOrder(`o.id = $1 AND company_id = $2 AND ${insynSql(3)}`, [id, companyId, ...insynParam(insyn)], db);
  if (!o) return null;
  if (!db && o.rader.some((r) => !r.plagg.tryck && !r.plagg.farg)) {
    const plagg = await plaggFor(o.rader.map((r) => r.clubProductId)).catch(() => new Map<string, RadPlagg>());
    o.rader = o.rader.map((r) => (r.plagg.tryck || r.plagg.farg ? r : { ...r, plagg: medStorlek(plagg.get(r.clubProductId) ?? {}, r.size) }));
  }
  return o;
}

export async function listaOrdrar(f: { companyId: string; klubbar?: Insyn | string[]; status?: B2bStatus; limit?: number }): Promise<B2bOrder[]> {
  return laddaOrder(`company_id = $1 AND ($2::text IS NULL OR status = $2) AND ${insynSql(3)} ORDER BY created_at DESC LIMIT ${Math.min(Math.max(f.limit ?? 100, 1), 5000)}`, [f.companyId, f.status ?? null, ...insynParam(f.klubbar)]);
}

/**
 * Alla ordrar som listan gäller, i delar och utan tak, för Excel. Numren läses en gång först, så att två genomgångar
 * (ett blad för ordrarna och ett för raderna) ger samma ordrar.
 */
export async function ordrarIDelar(f: { companyId: string; klubbar?: Insyn | string[]; status?: B2bStatus }, del = 1000): Promise<{ ordrar: () => AsyncGenerator<B2bOrder>; /** Någon rad har namn eller nummer, eller är bolagets egen produkt. */ namn: boolean; /** Någon halsduk har en egen text. */ text: boolean; egna: boolean }> {
  const ids = (await query<{ id: string }>(`SELECT id FROM b2b_orders WHERE company_id = $1 AND ($2::text IS NULL OR status = $2) AND ${insynSql(3)} ORDER BY created_at DESC, id`, [f.companyId, f.status ?? null, ...insynParam(f.klubbar)])).map((r) => r.id);
  const [med] = await query<{ namn: boolean | null; text: boolean | null; egna: boolean | null }>("SELECT bool_or(personlig IS NOT NULL) AS namn, bool_or(personlig ? 'text') AS text, bool_or(plagg ? 'egen') AS egna FROM b2b_order_lines WHERE order_id = ANY($1::text[])", [ids]);
  return {
    ordrar: async function* () {
      for (let i = 0; i < ids.length; i += del) yield* await laddaOrder("o.id = ANY($1::text[]) AND company_id = $2 ORDER BY created_at DESC, id", [ids.slice(i, i + del), f.companyId]);
    },
    namn: med?.namn ?? false,
    text: med?.text ?? false,
    egna: med?.egna ?? false,
  };
}

/** Antalet ordrar i varje läge, för filtren över listan. */
export async function antalPerLage(companyId: string, insyn?: Insyn): Promise<Partial<Record<B2bStatus, number>>> {
  const rader = await query<{ status: B2bStatus; n: string }>(`SELECT status, count(*) AS n FROM b2b_orders WHERE company_id = $1 AND ${insynSql(2)} GROUP BY status`, [companyId, ...insynParam(insyn)]);
  return Object.fromEntries(rader.map((r) => [r.status, Number(r.n)]));
}

const rensaLeverans = (l: Partial<Leverans> | undefined): Partial<Leverans> =>
  Object.fromEntries(
    (["namn", "foretag", "adress", "postnr", "ort", "land", "kontakt", "telefon", "epost"] as const).flatMap((k) => (typeof l?.[k] === "string" && l[k]!.trim() ? [[k, l[k]!.trim().slice(0, 200)]] : [])),
  );

/** Får den här ordern ändras? Beställaren (och företaget) ett utkast eller en order som ska rättas; personalen också en som orderflödet nekat. */
export function farAndra(o: Pick<B2bOrder, "status" | "skapadAv" | "kundId">, insyn?: Insyn): boolean {
  if (!insyn) return ["utkast", "nekad", "avvikelse"].includes(o.status);
  return ["utkast", "nekad"].includes(o.status) && (o.skapadAv === insyn.userId || Boolean(insyn.kundId && o.kundId === insyn.kundId));
}

/** Kunden på en order: ett företag i bolaget som har klubben. */
async function kundOk(companyId: string, clubId: string, kundId: string, db: Db) {
  return (await query("SELECT 1 FROM kunder k JOIN kund_klubbar c ON c.kund_id = k.id WHERE k.id = $1 AND k.company_id = $2 AND c.club_id = $3", [kundId, companyId, clubId], db)).length > 0;
}

/** Orderraden som den beställdes, för att räkna och pröva den igen. */
const medIfyllt = (r: B2bOrderRad): OrderRad => ({ clubProductId: r.clubProductId, size: r.size ?? undefined, qty: r.qty, ...(r.personlig ? { namn: r.personlig.namn, ...(r.personlig.nummer ? { nummer: r.personlig.nummer } : {}), ...(r.personlig.text ? { text: r.personlig.text } : {}) } : {}) });

async function skrivRader(orderId: string, s: Sammanstallning, plagg: Map<string, RadPlagg>, db: Db) {
  await query("DELETE FROM b2b_order_lines WHERE order_id = $1", [orderId], db);
  const minQty = new Map(s.perProdukt.map((p) => [p.clubProductId, p.minQty]));
  for (const [pos, r] of s.rader.entries())
    await query(
      "INSERT INTO b2b_order_lines (id, order_id, pos, club_product_id, sku, title, size, qty, unit_price, min_qty, plagg, saknas, personlig) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)",
      [newId("b2r"), orderId, pos, r.clubProductId, r.sku, r.title, r.size ?? null, r.qty, r.pris, minQty.get(r.clubProductId) ?? 1, JSON.stringify(medStorlek(plagg.get(r.clubProductId) ?? {}, r.size)), r.saknas, r.personlig ? JSON.stringify(r.personlig) : null],
      db,
    );
}

/**
 * Sparar ordern som utkast: ny, eller med nya rader och uppgifter så länge den går att ändra (`farAndra`). Priserna
 * sparas som de räknades nu; de räknas om vid bekräftelsen. `kundId`: företaget bakom ordern (utelämnat = oförändrat).
 */
export async function sparaUtkast(o: { id?: string; companyId: string; clubId: string; kanal: Kanal; anvandare: string; kundId?: string | null; insyn?: Insyn; rader: OrderRad[]; leverans?: Partial<Leverans>; referens?: string; notering?: string }): Promise<{ order: B2bOrder; sammanstallning: Sammanstallning }> {
  if (o.rader.length > MAX_RADER) throw new B2bError(`Högst ${MAX_RADER} rader per order.`);
  const [lager, plagg, namnen] = await Promise.all([klubbensLager(o.companyId, o.clubId), plaggFor(o.rader.map((r) => r.clubProductId)), provaNamnen(o.companyId, o.clubId, o.rader)]);
  return tx(async (db) => {
    const [fore] = o.id ? await query<{ status: B2bStatus; club_id: string; kanal: Kanal; kund_id: string | null; skapad_av: string }>("SELECT status, club_id, kanal, kund_id, skapad_av FROM b2b_orders WHERE id = $1 AND company_id = $2 FOR UPDATE", [o.id, o.companyId], db) : [];
    if (o.id) {
      const agare = !o.insyn || (fore && (fore.skapad_av === o.insyn.userId || Boolean(o.insyn.kundId && fore.kund_id === o.insyn.kundId)));
      if (!fore || fore.club_id !== o.clubId || !agare) throw new B2bError("Ordern finns inte.", 404);
      if (!farAndra({ status: fore.status, skapadAv: fore.skapad_av, ...(fore.kund_id ? { kundId: fore.kund_id } : {}) }, o.insyn)) throw new B2bError("Ordern är redan bekräftad.", 409);
    }
    const kundId = o.kundId === undefined ? (fore?.kund_id ?? null) : o.kundId;
    if (kundId && kundId !== fore?.kund_id && !(await kundOk(o.companyId, o.clubId, kundId, db))) throw new B2bError("Kunden har inte klubben.");
    const kanal = fore?.kanal ?? o.kanal;
    const s = await sammanstall(o.companyId, o.clubId, o.rader, db, lager, { kundId, partner: kanal === "partner" }, namnen);
    if (s.namnfel.length) throw new B2bError(s.namnfel.join(" "));
    if (!s.rader.length) throw new B2bError(s.fel[0] ?? "Lägg till minst en produkt.");
    const uppgifter = [JSON.stringify(rensaLeverans(o.leverans)), o.referens?.trim().slice(0, 200) || null, o.notering?.trim().slice(0, 2000) || null, s.netto, s.prisSaknas, kundId];
    let id = o.id;
    if (id) await query("UPDATE b2b_orders SET leverans = $2, referens = $3, notering = $4, netto = $5, pris_saknas = $6, kund_id = $7, updated_at = now() WHERE id = $1", [id, ...uppgifter], db);
    else {
      id = newId("b2b");
      const [{ n }] = await query<{ n: string }>("SELECT nextval('b2b_order_number') AS n", [], db);
      await query(
        `INSERT INTO b2b_orders (leverans, referens, notering, netto, pris_saknas, kund_id, id, number, company_id, club_id, club_name, kanal, skapad_av)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [...uppgifter, id, `B-${n}`, o.companyId, o.clubId, s.clubName, o.kanal, o.anvandare],
        db,
      );
      await loggaOrder({ orderId: id, status: "skapad", av: o.anvandare }, db);
    }
    await skrivRader(id, s, plagg, db);
    return { order: (await hamtaOrder(id, o.companyId, undefined, db))!, sammanstallning: s };
  });
}

/**
 * Bekräftar utkastet, eller en order som nekats och rättats, efter en ny sammanställning. Räcker inte lagret kastas
 * `BristFel` tills beställaren har godtagit restnoteringen (`godtaBrist`). `direkt`: personalens order blir "bekraftad"
 * utan godkännande; en klubbs eller partners blir "att_godkanna" när bolaget kräver godkännande över ett belopp
 * (0 = alltid). Raderna sparas om, med priserna, plagget och lagret som de är nu.
 */
export async function bekrafta(id: string, companyId: string, anvandare: string, opt: { insyn?: Insyn; godtaBrist?: boolean; direkt?: boolean } = {}): Promise<{ status: B2bStatus; sammanstallning: Sammanstallning }> {
  const fore = await hamtaOrder(id, companyId, opt.insyn);
  if (!fore) throw new B2bError("Ordern finns inte.", 404);
  const [lager, plagg, namnen] = await Promise.all([klubbensLager(companyId, fore.clubId), plaggFor(fore.rader.map((r) => r.clubProductId)), provaNamnen(companyId, fore.clubId, fore.rader.map(medIfyllt))]);
  const svar = await tx(async (db) => {
    await query("SELECT id FROM b2b_orders WHERE id = $1 FOR UPDATE", [id], db);
    const o = await hamtaOrder(id, companyId, opt.insyn, db);
    if (!o) throw new B2bError("Ordern finns inte.", 404);
    if (!farAndra(o, opt.insyn)) throw new B2bError("Ordern är redan bekräftad.", 409);
    const s = await sammanstall(companyId, o.clubId, o.rader.map(medIfyllt), db, lager, { kundId: o.kundId, partner: o.kanal === "partner" }, namnen);
    if (s.fel.length) throw new B2bError(s.fel.join(" "));
    const lev = Object.entries(leveransFel(o.leverans));
    if (lev.length) throw new B2bError(`Rätta leveransadressen: ${lev.map(([, text]) => text).join(" ")}`);
    if (s.brister.length && !opt.godtaBrist) throw new BristFel(s.brister);
    const v = await villkor(companyId, db);
    const direkt = opt.direkt ?? o.kanal === "personal";
    const status: B2bStatus = direkt || (v.godkannOver > 0 && !s.prisSaknas && s.netto <= v.godkannOver) ? "bekraftad" : "att_godkanna";
    await skrivRader(id, s, plagg, db);
    // Har orderflödet redan sett ordern får den rättade ett nytt revisionsnummer, så att den inte räknas som samma sändning.
    await query(
      `UPDATE b2b_orders SET status = $2, netto = $3, pris_saknas = $4, bekraftad_av = $5, bekraftad_at = now(), godkand_av = NULL, godkand_at = NULL, avvikelse = NULL,
         revision = revision + CASE WHEN forsok > 0 THEN 1 ELSE 0 END, forsok = 0, updated_at = now() WHERE id = $1`,
      [id, status, s.netto, s.prisSaknas, anvandare],
      db,
    );
    await loggaOrder({ orderId: id, status, text: s.brister.length ? "Restnotering godtagen" : "", av: anvandare, detail: s.brister.length ? { brister: s.brister } : {} }, db);
    return { status, sammanstallning: s };
  });
  if (svar.status === "bekraftad") await raknaAv(id, companyId);
  return svar;
}

/** Räknar av den bekräftade ordern i lagret, med raderna som de är nu. */
async function raknaAv(id: string, companyId: string) {
  const o = await hamtaOrder(id, companyId).catch(() => null);
  if (o) await raknaLagret(o, true, true);
}

/** Personalen godkänner en klubbs eller partners order. */
export async function godkannOrder(id: string, companyId: string, anvandare: string): Promise<void> {
  await tx(async (db) => {
    const r = await query("UPDATE b2b_orders SET status = 'bekraftad', godkand_av = $3, godkand_at = now(), updated_at = now() WHERE id = $1 AND company_id = $2 AND status = 'att_godkanna' RETURNING id", [id, companyId, anvandare], db);
    if (!r.length) throw new B2bError("Ordern väntar inte på godkännande.", 409);
    await loggaOrder({ orderId: id, status: "bekraftad", text: "Godkänd", av: anvandare }, db);
  });
  await raknaAv(id, companyId);
}

/** Personalen skickar tillbaka en order som väntar, med skälet: beställaren rättar den och skickar om den. */
export async function nekaOrder(id: string, companyId: string, anvandare: string, skal: string): Promise<void> {
  const text = skal.trim().slice(0, 1000);
  if (!text) throw new B2bError("Skriv vad som ska rättas.");
  await tx(async (db) => {
    const r = await query("UPDATE b2b_orders SET status = 'nekad', avvikelse = $3, updated_at = now() WHERE id = $1 AND company_id = $2 AND status = 'att_godkanna' RETURNING id", [id, companyId, text], db);
    if (!r.length) throw new B2bError("Ordern väntar inte på godkännande.", 409);
    await loggaOrder({ orderId: id, status: "nekad", text, av: anvandare }, db);
  });
}

/** Lägger en order som orderflödet nekat tillbaka i kön oförändrad, som en ny revision. */
export async function skickaIgen(id: string, companyId: string, anvandare: string): Promise<void> {
  await tx(async (db) => {
    const r = await query("UPDATE b2b_orders SET status = 'bekraftad', avvikelse = NULL, revision = revision + 1, forsok = 0, updated_at = now() WHERE id = $1 AND company_id = $2 AND status = 'avvikelse' RETURNING id", [id, companyId], db);
    if (!r.length) throw new B2bError("Ordern har ingen avvikelse.", 409);
    await loggaOrder({ orderId: id, status: "bekraftad", text: "Skickas igen", av: anvandare }, db);
  });
  await raknaAv(id, companyId);
}

/** Avbryter en order som inte har skickats. */
export async function avbrytOrder(id: string, companyId: string, skal?: string, anvandare?: string): Promise<void> {
  const number = await tx(async (db) => {
    const r = await query<{ number: string }>("UPDATE b2b_orders SET status = 'avbruten', avvikelse = coalesce($3, avvikelse), updated_at = now() WHERE id = $1 AND company_id = $2 AND status IN ('utkast', 'att_godkanna', 'nekad', 'bekraftad', 'avvikelse') RETURNING number", [id, companyId, skal?.trim() || null], db);
    if (!r.length) throw new B2bError("Ordern går inte att avbryta längre.", 409);
    await loggaOrder({ orderId: id, status: "avbruten", text: skal?.trim() ?? "", av: anvandare }, db);
    return r[0].number;
  });
  await raknaLagret({ number, rader: [] }, false);
}

/** Klubbarna i bolaget som har ett sortiment att beställa ur (publicerade produkter), bara bolagets utvalda om det har några, och (med klubbspärr) bara de egna. */
export async function klubbarMedSortiment(companyId: string, klubbar?: string[]): Promise<{ id: string; namn: string; produkter: number }[]> {
  const rader = await query<{ club_id: string; namn: string; n: string }>(
    `SELECT cp.club_id, max(coalesce(cp.spec->'club'->>'name', cp.club_id)) AS namn, count(*) AS n
     FROM club_products cp JOIN designs d ON d.id = cp.design_id
     WHERE cp.status = 'publicerad' AND d.company_id = $1 AND ($2::text[] IS NULL OR cp.club_id = ANY($2)) AND NOT (cp.sku = ANY($3::text[]))
       AND (NOT EXISTS (SELECT 1 FROM company_clubs WHERE company_id = $1) OR cp.club_id IN (SELECT club_id FROM company_clubs WHERE company_id = $1))
     GROUP BY cp.club_id ORDER BY lower(max(coalesce(cp.spec->'club'->>'name', cp.club_id)))`,
    [companyId, klubbar ?? null, doldaEgna(companyId)],
  );
  return rader.map((r) => ({ id: r.club_id, namn: r.namn, produkter: Number(r.n) }));
}
