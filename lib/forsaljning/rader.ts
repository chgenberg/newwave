import type { Insyn } from "@/lib/b2b/insyn";
import { type Kategori, kategoriSql } from "@/lib/oversikt/kategori";

/**
 * Allt som sålts, rad för rad och ur ett ställe (New Waves krav U2 13.1–13.4). Översikten, klubbens sida, jämförelsen,
 * möjligheterna, portalen och Excel läser alla härifrån, så att siffrorna är desamma överallt.
 *
 * Tre källor:
 * - "shop": ordrarna från shoppen och de anslutna webbshopparna (`orders`), utom avbrutna. Priset i shoppen är med moms
 *   och räknas om till utan.
 * - "bestallning": beställningarna från portalen och Beställningar (`b2b_orders`), från det att de bekräftas av
 *   beställaren. Utkast, nekade och avbrutna räknas inte. Priset är utan moms.
 * - "inlast": historiken ur en fil eller ett annat system (`salj_rader`), när klubben är känd. En rad vars ordernummer
 *   redan finns i Next Wave för samma klubb räknas inte: ordern är redan med. Det gäller också en order som avbrutits
 *   eller nekats här: annars skulle den komma tillbaka som såld när samma order står i en inläst fil.
 *
 * Alla belopp är exklusive moms, utan frakt. Rader utan pris (New Wave sätter det) räknas i antal men inte i belopp.
 */

export const KALLOR = ["shop", "bestallning", "inlast"] as const;
export type Kalla = (typeof KALLOR)[number];
export const KALLA_NAMN: Record<Kalla, string> = { shop: "Shop", bestallning: "Beställningar", inlast: "Inläst" };
export const isKalla = (v: unknown): v is Kalla => KALLOR.includes(v as Kalla);

export type Period = { fran: Date; till: Date };

export type Urval = {
  bolag: string;
  /** Bara de här klubbarna; en tom lista ger inget. Utan listan: alla. */
  klubbar?: string[];
  kategori?: Kategori;
  sku?: string;
  kalla?: Kalla;
  /** Portalen: vilka beställningar personen får se (lib/b2b/insyn.ts), och bara sina klubbar. */
  insyn?: Insyn;
};

/** Klubbarna urvalet gäller: de valda, och i portalen aldrig andra än personens egna. Undefined är alla i bolaget. */
export const urvaletsKlubbar = (u: Pick<Urval, "klubbar" | "insyn">): string[] | undefined => (u.insyn ? (u.klubbar ? u.klubbar.filter((k) => u.insyn!.klubbar.includes(k)) : u.insyn.klubbar) : u.klubbar);

/** Beställningarnas lägen som inte är en försäljning. */
const EJ_B2B = "('utkast', 'nekad', 'avbruten')";
/** Shoppens priser är med moms (MOMS i lib/b2b/order.ts). */
const UTAN_MOMS = "1.25";
/** Dagen en beställning räknas till. Samma uttryck som indexet i ./schema.ts. */
const B2B_DAG = "coalesce(o.bekraftad_at, o.created_at)";
const TZ = "Europe/Stockholm";

/** Samlar parametrarna till en fråga: `p(värde)` ger platsen, "$3". */
export class Parametrar {
  readonly varden: unknown[] = [];
  p = (v: unknown): string => {
    this.varden.push(v);
    return `$${this.varden.length}`;
  };
}

const HALSDUK = "Stickad klubbhalsduk";

/** Raderna som redan finns som en order i Next Wave: samma ordernummer och klubb. Next Waves läge gäller, så en avbruten order räknas inte heller som inläst. Ett utkast är ingen order än. */
const REDAN_HAR = [
  ...["number", "external_ref", "erp_ref"].map((k) => `EXISTS (SELECT 1 FROM orders o WHERE o.${k} = s.ordernr AND o.company_id = s.company_id AND o.club_id = s.club_id)`),
  ...["number", "extern_ref"].map((k) => `EXISTS (SELECT 1 FROM b2b_orders o WHERE o.${k} = s.ordernr AND o.company_id = s.company_id AND o.club_id = s.club_id AND o.status <> 'utkast')`),
];
export const REDAN_I_NEXT_WAVE = `(s.ordernr IS NOT NULL AND (${REDAN_HAR.join(" OR ")}))`;
const INTE_REDAN = REDAN_HAR.map((v) => `NOT ${v}`).join(" AND ");

/** Kolumnerna, utan rader. Står alltid först, så att namnen och typerna är desamma vilka källor som än är med. */
const TOM = "SELECT ''::text AS kalla, ''::text AS order_id, ''::text AS nummer, ''::text AS club_id, now() AS datum, ''::text AS produkt, ''::text AS sku, ''::text AS kind, ''::text AS titel, ''::text AS farg, ''::text AS storlek, 0 AS antal, 0::numeric AS belopp, ''::text AS status WHERE false";

/**
 * Raderna som delfrågorna `ra`, `prod` och `rad` till en WITH-sats. `rad` har kolumnerna kalla, order_id, nummer,
 * club_id, datum, sku, titel, kategori, farg, storlek, antal, status, belopp (null utan pris), summa (0 utan pris) och
 * utan_pris (antalet utan pris). Namnet, kategorin och färgen läses ur klubbprodukten, en gång per produkt som finns
 * bland raderna: underlaget är stort, och att läsa det för varje rad eller för hela sortimentet tar för lång tid. Den
 * som bara behöver order, klubb, dag och antal frågar `ra`, och då läses inga produkter alls. Id:na sorteras byte för
 * byte ("C"), vilket går flera gånger fortare än i bokstavsordning.
 */
export function raderSql(u: Urval, period: Period, P: Parametrar): string {
  const bolag = P.p(u.bolag);
  const [fran, till] = [P.p(period.fran), P.p(period.till)];
  const lista = urvaletsKlubbar(u);
  const klubbar = lista ? P.p(lista) : null;
  const iKlubb = (k: string) => (klubbar ? ` AND ${k} = ANY(${klubbar}::text[])` : "");
  const sku = u.sku ? P.p(u.sku) : null;
  const iSku = (k: string) => (sku ? ` AND ${k} = ${sku}` : "");
  // En partner ser bara sina egna och företagets beställningar, och en klubb inte partnernas (lib/b2b/insyn.ts).
  const partner = u.insyn?.roll === "partner";
  const med = (k: Kalla) => (!u.kalla || u.kalla === k) && !(partner && k !== "bestallning");

  // Alla parametrar står här med sin typ: är ingen källa med används de inte någon annanstans.
  const delar: string[] = [`${TOM} AND ${fran}::timestamptz < ${till}::timestamptz AND ${bolag}::text <> ''${klubbar ? ` AND ${klubbar}::text[] IS NOT NULL` : ""}${sku ? ` AND ${sku}::text <> ''` : ""}`];
  if (med("shop"))
    delar.push(`SELECT 'shop', 's:' || o.id, o.number, o.club_id, o.created_at, l.club_product_id, l.sku, l.kind, l.title, NULL, l.size, l.qty, l.qty * NULLIF(l.unit_sek, 0) / ${UTAN_MOMS}, o.status
      FROM orders o JOIN order_lines l ON l.order_id = o.id
      WHERE o.company_id = ${bolag} AND o.created_at >= ${fran} AND o.created_at < ${till} AND o.status <> 'avbruten'${iKlubb("o.club_id")}${iSku("l.sku")}`);
  if (med("bestallning")) {
    const i = u.insyn;
    const egna = i && i.roll !== "saljare" ? ` AND (o.skapad_av = ${P.p(i.userId)} OR o.kund_id = ${P.p(i.kundId)}::text${i.roll === "klubb" ? " OR (o.kund_id IS NULL AND o.kanal <> 'partner')" : ""})` : "";
    delar.push(`SELECT 'bestallning', 'b:' || o.id, o.number, o.club_id, ${B2B_DAG}, l.club_product_id, l.sku, '', l.title, l.plagg->'farg'->>'namn', l.size, l.qty, l.qty * l.unit_price, o.status
      FROM b2b_orders o JOIN b2b_order_lines l ON l.order_id = o.id
      WHERE o.company_id = ${bolag} AND ${B2B_DAG} >= ${fran} AND ${B2B_DAG} < ${till} AND o.status NOT IN ${EJ_B2B}${iKlubb("o.club_id")}${iSku("l.sku")}${egna}`);
  }
  if (med("inlast"))
    // Utan ordernummer räknas en klubbs rader samma dag som en order.
    delar.push(`SELECT 'inlast', 'i:' || coalesce(s.ordernr, 'dag:' || s.dag) || ':' || s.club_id, coalesce(s.ordernr, ''), s.club_id, (s.dag + time '12:00') AT TIME ZONE '${TZ}', NULL, coalesce(s.sku, s.artikel_text), '', coalesce(s.artikel_namn, s.titel), s.farg, s.storlek, s.antal, s.belopp, 'inläst'
      FROM salj_rader s
      WHERE s.company_id = ${bolag} AND s.aktiv AND NOT s.avbruten AND NOT s.hoppad AND s.club_id IS NOT NULL
        AND s.dag >= (${fran}::timestamptz AT TIME ZONE '${TZ}')::date AND s.dag < (${till}::timestamptz AT TIME ZONE '${TZ}')::date${iKlubb("s.club_id")}${iSku("coalesce(s.sku, s.artikel_text)")}
        AND ${INTE_REDAN}`);

  const kategori = u.kategori ? ` WHERE x.kategori = ${P.p(u.kategori)}` : "";
  return `ra AS MATERIALIZED (${delar.join("\n UNION ALL ")}),
    prod AS MATERIALIZED (
      SELECT x.*, ${kategoriSql("x.kind", "x.titel", "x.sku")} AS kategori FROM (
        SELECT cp.id, cp.sku, cp.kind, coalesce(cp.spec#>>'{color,name}', cp.spec#>>'{product,garment}') AS farg,
          CASE WHEN cp.kind = 'halsduk' THEN '${HALSDUK}' ELSE coalesce(cp.spec#>>'{product,name}', cp.title) END AS titel
        FROM club_products cp JOIN designs d ON d.id = cp.design_id
        WHERE d.company_id = ${bolag} AND cp.id IN (SELECT ra.produkt FROM ra)) x),
    rad AS MATERIALIZED (
      SELECT x.*, coalesce(x.belopp, 0) AS summa, CASE WHEN x.belopp IS NULL THEN x.antal ELSE 0 END AS utan_pris
      FROM (SELECT ra.kalla, ra.order_id COLLATE "C" AS order_id, ra.nummer, ra.club_id COLLATE "C" AS club_id, ra.datum, ra.sku COLLATE "C" AS sku, coalesce(p.titel, ra.titel) AS titel, coalesce(p.kategori, ${kategoriSql("ra.kind", "ra.titel", "ra.sku")}) AS kategori,
          coalesce(ra.farg, p.farg) AS farg, ra.storlek, ra.antal, ra.belopp, ra.status
        FROM ra LEFT JOIN prod p ON p.id = ra.produkt) x${kategori})`;
}
