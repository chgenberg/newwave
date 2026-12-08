import type { Erbjudande, SidProdukt } from "./typer";

/**
 * Läser produkter och priser ur en produktsida utan AI: schema.org Product/Offer i JSON-LD (också ProductGroup med
 * varianter och @graph), och som reserv metataggarna för pris (product:price:amount, og:price:amount) och microdata.
 * De flesta butiker har JSON-LD för Googles skull, och där står gtin, sku, pris, valuta och lagerstatus.
 */

type Obj = Record<string, unknown>;
const ar = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const typ = (o: Obj) => ar(o["@type"]).map((t) => String(t).toLowerCase());

/** Ett pris ur text eller tal: "1 299,00 kr", "€ 59,95", "1.299,00", "59.95". Null om det inte går att läsa säkert. */
export function tolkaPris(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  const s = str(v);
  if (!s) return null;
  const m = /\d[\d\s.,'  ]*/.exec(s);
  if (!m) return null;
  let t = m[0].replace(/[\s'  ]/g, "");
  const komma = t.lastIndexOf(","), punkt = t.lastIndexOf(".");
  if (komma > -1 && punkt > -1) t = komma > punkt ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (komma > -1) t = /,\d{1,2}$/.test(t) ? t.replace(",", ".") : t.replace(/,/g, "");
  else if (punkt > -1 && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t.replace(/[.,]$/, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Alla JSON-LD-objekt på sidan, med @graph och listor utplattade. Trasiga block hoppas över. */
export function jsonLd(html: string): Obj[] {
  const ut: Obj[] = [];
  const platta = (v: unknown) => {
    for (const x of ar(v)) {
      if (!x || typeof x !== "object") continue;
      const o = x as Obj;
      if (o["@graph"]) platta(o["@graph"]);
      ut.push(o);
    }
  };
  for (const m of html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    const text = m[1].trim().replace(/^<!--|-->$/g, "");
    try {
      platta(JSON.parse(text));
    } catch {
      // Vissa sajter har ogiltig JSON (t.ex. radbrytningar i strängar); försök en gång med dem borttagna.
      try {
        platta(JSON.parse(text.replace(/[\r\n\t]+/g, " ")));
      } catch {}
    }
  }
  return ut;
}

const LAGER_JA = /instock|in_stock|limitedavailability|onlineonly|presale|preorder/i;
const LAGER_NEJ = /outofstock|out_of_stock|soldout|discontinued/i;

function iLager(v: unknown): boolean | null {
  const s = str(v);
  if (!s) return null;
  return LAGER_NEJ.test(s) ? false : LAGER_JA.test(s) ? true : null;
}

/**
 * Varje erbjudande på sidan för sig: pris, ordinarie pris (priceSpecification med ListPrice/strikethrough), valuta,
 * lager och erbjudandets egen sku/gtin. Ett AggregateOffer (ofta lägsta priset över alla färger) markeras som samlat,
 * och dess inre erbjudanden räknas var för sig.
 */
function erbjudanden(offers: unknown): Erbjudande[] {
  const ut: Erbjudande[] = [];
  for (const o of ar(offers).filter((x): x is Obj => !!x && typeof x === "object")) {
    const agg = typ(o).includes("aggregateoffer");
    const spec = ar(o.priceSpecification).filter((p): p is Obj => !!p && typeof p === "object");
    const pris = tolkaPris(o.price) ?? tolkaPris(agg ? o.lowPrice : null) ?? tolkaPris(spec.find((p) => !/list|strike|msrp|srp/i.test(String(p.priceType ?? "")))?.price);
    const ordinarie = spec.filter((p) => /list|strike|msrp|srp/i.test(String(p.priceType ?? ""))).map((p) => tolkaPris(p.price)).find((p) => p !== null) ?? null;
    if (pris !== null) ut.push({ pris, ordinarie: ordinarie !== null && ordinarie > pris ? ordinarie : null, valuta: str(o.priceCurrency) ?? str(spec[0]?.priceCurrency), iLager: iLager(o.availability), sku: str(o.sku), gtin: gtiner(o), samlat: agg });
    if (agg && o.offers) ut.push(...erbjudanden(o.offers));
  }
  return ut;
}

function gtiner(o: Obj): string[] {
  return ["gtin", "gtin13", "gtin12", "gtin14", "gtin8", "ean"].flatMap((k) => ar(o[k]).map(str)).filter((g): g is string => !!g).map((g) => g.replace(/\D/g, "")).filter((g) => g.length >= 8);
}

function produktAv(o: Obj, arv: Partial<SidProdukt> = {}): SidProdukt {
  const alla = erbjudanden(o.offers);
  // Huvudpriset: första enskilda erbjudandet; finns bara ett samlat blir det priset, markerat som osäkert.
  const e = alla.find((x) => !x.samlat) ?? alla[0] ?? null;
  const brand = ar(o.brand)[0];
  return {
    namn: str(o.name) ?? arv.namn ?? null,
    sku: str(o.sku) ?? arv.sku ?? null,
    mpn: str(o.mpn) ?? arv.mpn ?? null,
    gtin: gtiner(o),
    varumarke: (brand && typeof brand === "object" ? str((brand as Obj).name) : str(brand)) ?? arv.varumarke ?? null,
    pris: e?.pris ?? arv.pris ?? null,
    ordinarie: e?.ordinarie ?? arv.ordinarie ?? null,
    valuta: e?.valuta ?? arv.valuta ?? null,
    iLager: e?.iLager ?? arv.iLager ?? null,
    bild: str(ar(o.image)[0] && typeof ar(o.image)[0] === "object" ? (ar(o.image)[0] as Obj).url : ar(o.image)[0]) ?? arv.bild ?? null,
    erbjudanden: alla,
    samlat: !!e?.samlat,
  };
}

/** Ett pris ur inbäddad data: ett tal, eller ett objekt med value/amount/current/selling (som XXL:s selling.range.min.value). */
function inbaddatPris(v: unknown, djup = 0): number | null {
  if (typeof v === "number" || typeof v === "string") return tolkaPris(v);
  if (!v || typeof v !== "object" || djup > 4) return null;
  const o = v as Obj;
  for (const k of ["selling", "current", "sale", "value", "amount", "min", "range", "price"]) if (k in o) {
    const p = inbaddatPris(o[k], djup + 1);
    if (p !== null) return p;
  }
  return null;
}
const ORDINARIE = /^(original|before|regular|list|listprice|previous|ordinary|ordinarie|rrp|srp|was|reference|strikethrough|compareat)/i;
function inbaddatOrdinarie(v: unknown): number | null {
  if (!v || typeof v !== "object") return null;
  for (const [k, x] of Object.entries(v as Obj)) if (ORDINARIE.test(k)) {
    const p = inbaddatPris(x);
    if (p !== null) return p;
  }
  return null;
}

/**
 * Varianter med EAN och pris ur sidans inbäddade JSON (Next.js __NEXT_DATA__ och andra application/json-block), för
 * butiker som saknar strukturerad produktdata – t.ex. XXL, där varje storlek har `code` (EAN) och `price`.
 */
function inbaddade(html: string): SidProdukt | null {
  const erbjudanden: Erbjudande[] = [];
  const gtin = new Set<string>();
  for (const m of html.matchAll(/<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>|<script id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const text = m[1] ?? m[2];
    if (!text || text.length > 6_000_000) continue;
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      continue;
    }
    const besok = (o: unknown, djup: number) => {
      if (!o || typeof o !== "object" || djup > 14) return;
      if (Array.isArray(o)) {
        for (const x of o.slice(0, 400)) besok(x, djup + 1);
        return;
      }
      const x = o as Obj;
      const kod = ["ean", "gtin", "gtin13", "code", "barcode", "ean13"].map((k) => x[k]).find((v) => typeof v === "string" && /^\d{8,14}$/.test(v)) as string | undefined;
      if (kod && "price" in x) {
        const pris = inbaddatPris(x.price);
        if (pris !== null) {
          gtin.add(kod);
          const lager = typeof x.stockStatus === "string" ? !/out/i.test(x.stockStatus) : typeof x.inStock === "boolean" ? x.inStock : null;
          const ordinarie = inbaddatOrdinarie(x.price);
          erbjudanden.push({ pris, ordinarie: ordinarie !== null && ordinarie > pris ? ordinarie : null, valuta: str((x.price as Obj)?.currency) ?? null, iLager: lager, sku: str(x.sku), gtin: [kod], samlat: false });
        }
      }
      for (const v of Object.values(x)) besok(v, djup + 1);
    };
    besok(data, 0);
  }
  if (!erbjudanden.length) return null;
  const forsta = erbjudanden[0];
  return { namn: null, sku: null, mpn: null, gtin: [...gtin], varumarke: null, pris: forsta.pris, ordinarie: forsta.ordinarie, valuta: forsta.valuta, iLager: forsta.iLager, bild: null, erbjudanden, samlat: false, inbaddad: true };
}

/** Produkterna på sidan ur JSON-LD: varje Product, och varje variant i en ProductGroup (som ärver gruppens uppgifter). */
export function produkter(html: string): SidProdukt[] {
  const ut: SidProdukt[] = [];
  for (const o of jsonLd(html)) {
    const t = typ(o);
    if (t.includes("productgroup")) {
      const grupp = produktAv(o);
      ut.push(grupp);
      for (const v of ar(o.hasVariant)) if (v && typeof v === "object") ut.push(produktAv(v as Obj, grupp));
    } else if (t.includes("product")) ut.push(produktAv(o));
  }
  // Varianter med EAN och pris i sidans inbäddade JSON (t.ex. XXL), om de inte redan finns i JSON-LD.
  if (!ut.some((p) => p.gtin.length || p.erbjudanden.some((e) => e.gtin.length))) {
    const inb = inbaddade(html);
    if (inb) ut.push(inb);
  }
  // Reserv 1: schema.org som microdata (itemprop) – t.ex. butiker utan JSON-LD.
  if (!ut.some((p) => p.pris !== null) && /itemprop=["']price["']/i.test(html)) {
    const prop = (namn: string) => {
      const m = new RegExp(`itemprop=["']${namn}["'][^>]*?(?:content|href)=["']([^"']+)["']|(?:content|href)=["']([^"']+)["'][^>]*?itemprop=["']${namn}["']|itemprop=["']${namn}["'][^>]*>([^<]{1,80})<`, "i").exec(html);
      return m ? (m[1] ?? m[2] ?? m[3] ?? "").trim() || null : null;
    };
    const pris = tolkaPris(prop("price"));
    if (pris !== null) {
      const valuta = prop("priceCurrency");
      const sku = prop("sku");
      const gtin = ["gtin13", "gtin", "gtin12", "gtin14", "gtin8"].map(prop).filter((g): g is string => !!g).map((g) => g.replace(/\D/g, "")).filter((g) => g.length >= 8);
      const lager = iLager(prop("availability"));
      ut.push({ namn: prop("name"), sku, mpn: prop("mpn"), gtin, varumarke: prop("brand"), pris, ordinarie: null, valuta, iLager: lager, bild: prop("image"), erbjudanden: [{ pris, ordinarie: null, valuta, iLager: lager, sku, gtin, samlat: false }], samlat: false });
    }
  }
  // Reserv 2: pris i metataggar (Open Graph/Facebook), om varken JSON-LD eller microdata gav ett pris.
  if (!ut.some((p) => p.pris !== null)) {
    const meta = (namn: string) => new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${namn}["'][^>]*content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name|itemprop)=["']${namn}["']`, "i").exec(html);
    const pm = meta("(?:product|og):price:amount") ?? meta("price");
    const vm = meta("(?:product|og):price:currency") ?? meta("priceCurrency");
    const pris = pm ? tolkaPris(pm[1] ?? pm[2]) : null;
    if (pris !== null) {
      const valuta = vm ? (vm[1] ?? vm[2]) : null;
      ut.push({ namn: null, sku: null, mpn: null, gtin: [], varumarke: null, pris, ordinarie: null, valuta, iLager: null, bild: null, erbjudanden: [{ pris, ordinarie: null, valuta, iLager: null, sku: null, gtin: [], samlat: false }], samlat: false });
    }
  }
  return ut;
}

/** Sidans rubriker – og:title, <title> och första <h1> – som en rad: vad sidan själv säger att den handlar om. */
export function sidtitel(html: string): string {
  const og = /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:title["']/i.exec(html);
  const titel = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  return [og?.[1] ?? og?.[2], titel?.[1], h1?.[1]]
    .filter(Boolean)
    .map((s) => s!.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'"))
    .join(" | ")
    .replace(/\s+/g, " ");
}

/** Sidans synliga text, ungefär: skript, stilar och taggar bort. För att hitta artikelnummer och EAN som bara står i texten. */
export function sidtext(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ");
}
