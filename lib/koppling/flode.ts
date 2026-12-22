import { bildSignatur } from "./bildatkomst";
import { iKanal, type Kanal, lankUr } from "./kanaler";
import { doldaEgna, doldEgen } from "@/lib/egna/lager";
import { egenBeskrivning } from "@/lib/egna/ord";
import { isTeknik } from "@/lib/egna/typer";
import { nwgPlagg } from "@/lib/nwg/sortiment";
import { nwgLage } from "@/lib/nwg/config";
import { LAGE_SQL, nwgSchemaKlar } from "@/lib/nwg/stil";
import { type Namnfalt, namnfalten } from "@/lib/namn/installning";
import { catalogProduct } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { kanPersonifieras } from "@/lib/poc/personlig";
import type { ProductKind } from "@/lib/poc/types";

/**
 * Produktflödet till andra webbshoppar: kanalens publicerade klubbprodukter med bilder, klubb, storlekar, pris och
 * status – som JSON som shoppen hämtar med kanalens nyckel, eller som en CSV-fil i Shopifys importformat.
 *
 * Bara det som är godkänt och publicerat är med. En produkt utan pris går inte att sälja i en annan shop: den kommer
 * med som utkast och står som fel på kanalen tills priset är satt. En egen produkt som bolaget har dolt (lib/egna) är
 * också ett utkast, så att shoppen slutar sälja den; den räknas inte bland kanalens produkter. Shoppen kan svara med vad som hände (POST
 * /api/v1/kanal/status), och då syns publiceringen och felen per kanal.
 *
 * Bildernas adresser är signerade för en produkt var. Signaturen är densamma en hel månad i taget, så att shoppen inte
 * tror att bilderna är nya varje gång, och gäller i drygt ett år.
 */

export type FlodesProdukt = {
  id: string;
  sku: string;
  title: string;
  description: string;
  status: "active" | "draft";
  /** Varför produkten är ett utkast. */
  problems: string[];
  type: string;
  club: { id: string; name: string; shopUrl: string | null };
  collection: { id: string; name: string; version: number };
  color: { name: string; hex: string } | null;
  price: { amount: number; currency: "SEK"; includesVat: true } | null;
  variants: { sku: string; size: string | null; barcode: string | null }[];
  images: string[];
  /** Går att beställa med namn och nummer. Förhandsbilden: halsduken GET /api/v1/halsduk/personlig, plagget GET /api/v1/namn/bild, med samma nyckel. */
  personalizable: boolean;
  /** Vad som går att fylla i. Bara på produkter där det går. */
  personalization?: { name: boolean; number: boolean; /** Halsduken: kundens egen text på en eller två rader, i stället för namnet. */ text?: boolean };
  updatedAt: string;
};

/** Den första i nästa månad, om ett år. Samma tid hela månaden, så att adressen inte ändras. */
const drygtEttAr = (nu = new Date()) => new Date(Date.UTC(nu.getUTCFullYear() + 1, nu.getUTCMonth() + 1, 1));

/** Bildens adress för en webbshop: signerad, utan inloggning. */
export const flodesBild = (origin: string, clubProductId: string) => `${origin}/api/v1/kanal/bild/${encodeURIComponent(clubProductId)}.jpg?n=${encodeURIComponent(bildSignatur(clubProductId, drygtEttAr()))}`;

const RAD = `c.id, c.sku, c.kind, c.title, c.price_sek, c.mockup_url, c.club_id, c.status, c.updated_at, c.design_id, c.spec, c.spec->'club'->>'name' AS klubb, c.spec->'color' AS farg,
  c.spec->'product'->>'baseId' AS bas, c.spec->'product'->>'garment' AS plaggfarg, c.spec->'print'->'egen'->>'teknik' AS teknik, d.name AS design, d.version,
  greatest(c.updated_at, (SELECT max(e.at) FROM design_events e WHERE e.design_id = c.design_id AND e.handelse = 'namn_nummer' AND e.detalj->>'sku' = c.sku AND (e.club_id IS NULL OR e.club_id = c.club_id))) AS andrad_at`;

function tillProdukt(r: Record<string, unknown>, k: Kanal, origin: string, namn?: Namnfalt): FlodesProdukt {
  const sku = String(r.sku);
  const kat = catalogProduct(sku);
  const klubb = String(r.klubb ?? r.club_id);
  const farg = r.farg as { name?: string; hex?: string } | null;
  const pris = Number(r.price_sek);
  // New Waves blankplagg: riktiga artikelnummer och streckkoder per storlek. Annars katalogens storlekar.
  const nr = /^nwg-(\d+)$/.exec(String(r.bas ?? ""))?.[1];
  const plagg = nr ? nwgPlagg(nr) : undefined;
  const hex = String(r.plaggfarg ?? "").toUpperCase();
  const nwFarg = plagg?.farger.find((f) => f.hex.toUpperCase() === hex || f.hexForut?.toUpperCase() === hex);
  const storlekar =
    plagg && nwFarg
      ? plagg.storlekar.filter((s) => plagg.skuer[`${nwFarg.kod}-${s.kod}`]).map((s) => ({ kod: `${nwFarg.kod}-${s.kod}`, namn: s.namn, gtin: plagg.skuer[`${nwFarg.kod}-${s.kod}`] }))
      : (kat?.sizes ?? []).map((s) => ({ kod: s.replace(/[^A-Za-z0-9]+/g, ""), namn: s, gtin: null }));
  const problems = [...(pris > 0 ? [] : ["Pris saknas"]), ...(kat ? [] : ["Artikeln finns inte i katalogen"]), ...(doldEgen(sku) ? ["Produkten säljs inte längre"] : []), ...(r.mockup_url ? [] : ["Bild saknas"])];
  const variants = storlekar.length
    ? storlekar.map((s) => ({ sku: `${String(r.id)}-${s.kod}`, size: s.namn, barcode: s.gtin && /^\d{8,14}$/.test(s.gtin) ? s.gtin : null }))
    : [{ sku: String(r.id), size: null, barcode: null }];
  const typ = r.kind === "halsduk" ? "Halsduk" : (kat?.name ?? "Plagg");
  // Halsduken får kundens namn eller text på baksidan, om nivån och mönstret har plats för den: samma regel som ordern.
  const stickas = kanPersonifieras({ kind: r.kind as ProductKind, spec: (r.spec ?? {}) as Record<string, unknown>, status: "publicerad" });
  return {
    id: String(r.id),
    sku,
    title: String(r.title),
    description: [r.kind === "halsduk" ? `Stickad halsduk för ${klubb}.` : isTeknik(r.teknik) ? egenBeskrivning(typ, r.teknik, klubb) : `${typ} med tryck för ${klubb}.`, farg?.name ? `Färg: ${farg.name}.` : ""].filter(Boolean).join(" "),
    status: problems.length ? "draft" : "active",
    problems,
    type: typ,
    club: { id: String(r.club_id), name: klubb, shopUrl: lankUr([k], String(r.design_id), String(r.club_id)) },
    collection: { id: String(r.design_id), name: String(r.design), version: Number(r.version ?? 1) || 1 },
    color: farg?.hex ? { name: farg.name ?? farg.hex, hex: farg.hex } : null,
    price: pris > 0 ? { amount: pris, currency: "SEK", includesVat: true } : null,
    variants,
    images: r.mockup_url ? [flodesBild(origin, String(r.id))] : [],
    personalizable: stickas || Boolean(namn),
    ...(stickas ? { personalization: { name: true, number: true, text: true } } : namn ? { personalization: { name: namn.namn, number: namn.nummer } } : {}),
    // Tillvalet namn och nummer ligger utanför produkten: ändras det ska shoppen också hämta produkten igen.
    updatedAt: new Date((r.andrad_at ?? r.updated_at) as Date).toISOString(),
  };
}

/** Flödet hämtas av en dator och ska vara helt: det väntar längre på tillvalen än en sida gör. */
const FLODET_VANTAR_MS = 25_000;

/** En sida av kanalens produkter, i fast ordning, och id:n på det som tagits bort sedan shoppen fick det. */
export async function kanalensFlode(k: Kanal, origin: string, o: { sida?: number; antal?: number; klubb?: string } = {}): Promise<{ products: FlodesProdukt[]; total: number; removed: string[] }> {
  const antal = Math.min(Math.max(1, Math.floor(o.antal ?? 100)), 250);
  const sida = Math.min(Math.max(1, Math.floor(o.sida ?? 1)), 100_000);
  const p = [k.id, k.companyId, k.alla, o.klubb ?? null];
  const FRAN = `FROM club_products c JOIN designs d ON d.id = c.design_id WHERE ${iKanal({ id: 1, bolag: 2, alla: 3 })} AND ($4::text IS NULL OR c.club_id = $4)`;
  const [rader, [{ n }], borta] = await Promise.all([
    query(`SELECT ${RAD} ${FRAN} AND c.status = 'publicerad' ORDER BY c.club_id, c.created_at, c.id LIMIT $5 OFFSET $6`, [...p, antal, (sida - 1) * antal]),
    query<{ n: number }>(`SELECT count(*)::int AS n ${FRAN} AND c.status = 'publicerad'`, p),
    // Det shoppen har publicerat eller som nyligen togs ur sortimentet: ska tas bort där också.
    query<{ id: string }>(
      `SELECT c.id FROM club_products c JOIN designs d ON d.id = c.design_id LEFT JOIN kanal_status s ON s.kanal_id = $1 AND s.club_product_id = c.id
       WHERE d.company_id = $2 AND ($4::text IS NULL OR c.club_id = $4) AND (
         (s.status = 'publicerad' AND NOT (c.status = 'publicerad' AND ${iKanal({ id: 1, bolag: 2, alla: 3 })}))
         OR (c.status = 'borttagen' AND c.updated_at > now() - interval '90 days' AND ${iKanal({ id: 1, bolag: 2, alla: 3 })}))
       ORDER BY c.id LIMIT 5000`,
      p,
    ),
  ]);
  const namn = await namnfalten(rader.map((r) => ({ id: String(r.id), designId: String(r.design_id), clubId: String(r.club_id), sku: String(r.sku), kind: r.kind as ProductKind, spec: r.spec as Record<string, unknown> })), () => k.companyId, FLODET_VANTAR_MS);
  return { products: rader.map((r) => tillProdukt(r, k, origin, namn.get(String(r.id)))), total: n, removed: borta.map((r) => r.id) };
}

/** Alla produkter i kanalen, för CSV-filen. */
export async function* allaIFlodet(k: Kanal, origin: string): AsyncGenerator<FlodesProdukt> {
  for (let sida = 1; ; sida++) {
    const { products, total } = await kanalensFlode(k, origin, { sida, antal: 250 });
    yield* products;
    if (!products.length || sida * 250 >= total) return;
  }
}

// ── Shopifys CSV-format ─────────────────────────────────────────────────────

const KOLUMNER = [
  "Handle", "Title", "Body (HTML)", "Vendor", "Type", "Tags", "Published", "Option1 Name", "Option1 Value", "Variant SKU", "Variant Inventory Tracker", "Variant Inventory Policy",
  "Variant Fulfillment Service", "Variant Price", "Variant Requires Shipping", "Variant Taxable", "Variant Barcode", "Image Src", "Image Position", "Image Alt Text", "Gift Card", "Status",
] as const;
type Kolumn = (typeof KOLUMNER)[number];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const falt = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
const csvRad = (r: Partial<Record<Kolumn, string>>) => KOLUMNER.map((k) => falt(r[k] ?? "")).join(",");
const handle = (p: FlodesProdukt) =>
  `${p.club.id}-${p.title}-${p.id}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200);

/** Rubrikraden. */
export const SHOPIFY_HUVUD = KOLUMNER.join(",");

/** Produktens rader i Shopifys format: den första med allt, sedan en rad per storlek. */
export function shopifyRader(p: FlodesProdukt, vendor: string): string[] {
  const h = handle(p);
  // En kommatecken skiljer taggarna åt, så de rensas ur namnen.
  const taggar = [p.club.name, p.collection.name, p.type, ...(p.color ? [p.color.name] : [])].map((t) => t.replaceAll(",", " ").trim()).filter(Boolean);
  return p.variants.map((v, i) =>
    csvRad({
      Handle: h,
      ...(i === 0
        ? {
            Title: p.title,
            "Body (HTML)": `<p>${esc(p.description)}</p>`,
            Vendor: vendor,
            Type: p.type,
            Tags: [...new Set(taggar)].join(", "),
            Published: p.status === "active" ? "TRUE" : "FALSE",
            "Option1 Name": v.size ? "Storlek" : "Title",
            "Image Src": p.images[0] ?? "",
            "Image Position": p.images.length ? "1" : "",
            "Image Alt Text": p.images.length ? p.title : "",
            "Gift Card": "FALSE",
            Status: p.status,
          }
        : {}),
      "Option1 Value": v.size ?? "Default Title",
      "Variant SKU": v.sku,
      // Produkterna tillverkas efter beställning: inget saldo att räkna av.
      "Variant Inventory Policy": "continue",
      "Variant Fulfillment Service": "manual",
      "Variant Price": p.price ? p.price.amount.toFixed(2) : "",
      "Variant Requires Shipping": "TRUE",
      "Variant Taxable": "TRUE",
      "Variant Barcode": v.barcode ?? "",
    }),
  );
}

/** Hela kanalen som en ström, så att tusentals produkter inte byggs i minnet. */
export function shopifyCsv(k: Kanal, origin: string, vendor: string): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const rader = allaIFlodet(k, origin);
  return new ReadableStream({
    start: (c) => c.enqueue(enc.encode(`${SHOPIFY_HUVUD}\r\n`)),
    async pull(c) {
      try {
        const { value, done } = await rader.next();
        if (done) return c.close();
        c.enqueue(enc.encode(`${shopifyRader(value, vendor).join("\r\n")}\r\n`));
      } catch (e) {
        console.error("koppling/flode", k.id, e instanceof Error ? e.message : e);
        c.error(new Error("Flödet gick inte att läsa"));
      }
    },
    async cancel() {
      await rader.return(undefined);
    },
  });
}

// ── Status per kanal ────────────────────────────────────────────────────────

export const KANALSTATUS = { published: "publicerad", unpublished: "avpublicerad", error: "fel" } as const;
export type StatusIn = { id: string; status: keyof typeof KANALSTATUS; message?: string; externalId?: string; url?: string };

/** Shoppens besked om produkterna. Bara produkter som hör till kanalens bolag och har varit i kanalen sparas. */
export async function sparaKanalstatus(k: Kanal, rader: StatusIn[]): Promise<{ saved: number; unknown: string[] }> {
  const ids = [...new Set(rader.map((r) => r.id))];
  const finns = new Set(
    (
      await query<{ id: string }>(
        `SELECT c.id FROM club_products c JOIN designs d ON d.id = c.design_id WHERE c.id = ANY($4) AND (${iKanal({ id: 1, bolag: 2, alla: 3 })}
           OR (d.company_id = $2 AND EXISTS (SELECT 1 FROM kanal_status s WHERE s.kanal_id = $1 AND s.club_product_id = c.id)))`,
        [k.id, k.companyId, k.alla, ids],
      )
    ).map((r) => r.id),
  );
  const sist = [...new Map(rader.filter((r) => finns.has(r.id)).map((r) => [r.id, r])).values()];
  if (sist.length)
    await query(
      `INSERT INTO kanal_status (kanal_id, club_product_id, status, text, extern_id, url, at)
       SELECT $1, id, status, text, extern, url, now() FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS t(id, status, text, extern, url)
       ON CONFLICT (kanal_id, club_product_id) DO UPDATE SET status = EXCLUDED.status, text = EXCLUDED.text, extern_id = COALESCE(EXCLUDED.extern_id, kanal_status.extern_id), url = COALESCE(EXCLUDED.url, kanal_status.url), at = now()`,
      [k.id, sist.map((r) => r.id), sist.map((r) => KANALSTATUS[r.status]), sist.map((r) => r.message?.slice(0, 500) ?? null), sist.map((r) => r.externalId?.slice(0, 200) ?? null), sist.map((r) => r.url?.slice(0, 500) ?? null)],
    );
  return { saved: sist.length, unknown: ids.filter((id) => !finns.has(id)) };
}

/** Flödet hämtades av shoppen. */
export const markeraHamtad = (kanalId: string) => query("UPDATE kanaler SET hamtad_at = now() WHERE id = $1", [kanalId]).catch(() => []);

export type KanalLage = { produkter: number; publicerade: number; vantar: number; fel: number; /** Felen grupperade på texten, med de första produkterna i varje. */ problem: { text: string; antal: number; produkter: { id: string; title: string; klubb: string }[] }[] };

const tomt = (): KanalLage => ({ produkter: 0, publicerade: 0, vantar: 0, fel: 0, problem: [] });

function laggTill(l: KanalLage, text: string, p: { id: string; title: string; klubb: string }) {
  l.fel++;
  let g = l.problem.find((x) => x.text === text);
  // Fler sorters fel än så här går inte att överblicka: resten räknas i summan.
  if (!g && l.problem.length < 40) l.problem.push((g = { text, antal: 0, produkter: [] }));
  if (!g) return;
  g.antal++;
  if (g.produkter.length < 20) g.produkter.push({ id: p.id, title: p.title, klubb: p.klubb });
}

/**
 * Publiceringen per kanal: hur många produkter kanalen har, hur många som är publicerade där och felen. För ett flöde
 * är det shoppens egna besked och produkter utan pris; för en butik hos New Wave är det läget där (lib/nwg/stil.ts).
 * Nyckeln "standard" är butiken i miljön, för kampanjerna som ingen kanal gäller.
 */
export async function kanalLagen(bolag: string, lista: Kanal[]): Promise<Record<string, KanalLage>> {
  await nwgSchemaKlar();
  const ut: Record<string, KanalLage> = Object.fromEntries([...lista.map((k) => [k.id, tomt()]), ["standard", tomt()]]);
  for (const k of lista.filter((x) => x.typ === "flode")) {
    const rader = await query<{ id: string; title: string; klubb: string; pris: string; status: string | null; text: string | null; bild: string }>(
      `SELECT c.id, c.title, coalesce(c.spec->'club'->>'name', c.club_id) AS klubb, c.price_sek AS pris, c.mockup_url AS bild, s.status, s.text
       FROM club_products c JOIN designs d ON d.id = c.design_id LEFT JOIN kanal_status s ON s.kanal_id = $1 AND s.club_product_id = c.id
       WHERE c.status = 'publicerad' AND NOT (c.sku = ANY($4::text[])) AND ${iKanal({ id: 1, bolag: 2, alla: 3 })} ORDER BY klubb, c.title`,
      [k.id, k.companyId, k.alla, doldaEgna(k.companyId)],
    );
    const l = ut[k.id];
    for (const r of rader) {
      l.produkter++;
      const text = r.status === "fel" ? (r.text ?? "Shoppen sa nej") : !(Number(r.pris) > 0) ? "Pris saknas" : !r.bild ? "Bild saknas" : null;
      if (text) {
        laggTill(l, text, r);
      } else if (r.status === "publicerad") l.publicerade++;
      else l.vantar++;
    }
  }
  // Butikerna hos New Wave: kampanjens egen kanal först, sedan bolagets, annars standardbutiken.
  const nw = lista.filter((k) => k.typ === "newwave" && k.aktiv && k.butikId);
  const kanalFor = (designId: string) => (nw.find((k) => k.designer.includes(designId)) ?? nw.find((k) => k.alla))?.id ?? "standard";
  const stilar = await query<{ design_id: string; club_product_id: string; title: string; klubb: string; lage: string; nw_fel: string | null; problem: string[] | null }>(
    `SELECT s.design_id, s.club_product_id, coalesce(c.title, s.referens) AS title, coalesce(c.spec->'club'->>'name', s.club_id) AS klubb, s.nw_fel, s.problem, s.lage
     FROM (SELECT *, ${LAGE_SQL} AS lage FROM nwg_styles) s JOIN designs d ON d.id = s.design_id LEFT JOIN club_products c ON c.id = s.club_product_id
     WHERE d.company_id = $1 AND (c.status = 'publicerad' OR s.sent_at IS NOT NULL) ORDER BY klubb, title`,
    [bolag],
  );
  for (const s of stilar) {
    const l = ut[kanalFor(s.design_id)];
    l.produkter++;
    if (s.lage === "uppladdad") l.publicerade++;
    else if (["fel", "anmärkning", "nekad"].includes(s.lage)) {
      laggTill(l, s.nw_fel ?? s.problem?.[0] ?? "Gick inte att bygga", { id: s.club_product_id, title: s.title, klubb: s.klubb });
    } else l.vantar++;
  }
  // Det ovanliga felet först: det som gäller hundratals produkter syns ändå.
  for (const l of Object.values(ut)) l.problem.sort((a, b) => a.antal - b.antal);
  return ut;
}

/** Butiken i miljön, som gäller när ingen kanal gör det. */
export const standardbutik = () => nwgLage().butik;
