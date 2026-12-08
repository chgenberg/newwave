import { produkter, sidtext, sidtitel } from "./sida";
import { LANDER, type Erbjudande, type Land, type Produkt, type SidProdukt } from "./typer";

/**
 * Är butikens sida vår artikel och färg, och vilket pris gäller? I tur och ordning:
 *  1. ean     – någon av artikelns EAN står i sidans strukturerade produktdata (säkrast, också rätt färg)
 *  2. artnr   – artikelnummer med färgkod (1912451-999000) i sku/mpn
 *  3. ean     – EAN:en står bara någonstans i sidans inbäddade data. Där ligger också rekommenderade produkter
 *               ("andra köpte", "liknande"), så sidans egen produkt måste vara artikeln: artikelnumret eller hela namnet.
 *  4. artnr   – artikelnummer med färgkod i sidans text
 *  5. artikel – bara artikelnumret (1912451): rätt modell, men färgen är inte bekräftad – markeras som osäker
 * En sida som själv uppger ett annat artikelnummer, eller bara andra EAN än artikelns, är aldrig en träff.
 * Priset tas från erbjudandet med rätt EAN/sku när sidan har ett per variant; ett samlat erbjudande (lägsta pris över
 * flera färger), en färg som inte går att bekräfta eller en valuta som inte är landets markeras som osäkert.
 */

export type Match = { matchat: "ean" | "artnr" | "artikel"; pris: number; ordinarie: number | null; valuta: string; iLager: boolean | null; osaker: boolean; namn: string | null };

const bara = (s: string) => s.replace(/[^0-9a-z]/gi, "").toUpperCase();

/** Artikelnummer med färgkod i de former butiker skriver det: 1912451-999000, 1912451 999000, 1912451999000, C18002-9990. */
function harArtnr(text: string, p: Produkt): boolean {
  const komp = bara(text);
  return komp.includes(bara(p.nyckel));
}
function harArtikel(text: string, p: Produkt): boolean {
  return new RegExp(`(^|[^0-9A-Z])${p.artikelnr}([^0-9]|$)`, "i").test(text);
}

/** Crafts artikelnummer (1912451, C17983) i en butiks sku/mpn – butikernas egna id:n har andra längder. */
const ARTIKELFORM = /(?:^|[^0-9A-Z])(19\d{5}|C\d{5})(?=[^0-9]|$)/gi;
const artiklarI = (s: string) => [...s.matchAll(ARTIKELFORM)].map((m) => m[1].toUpperCase());
const identiteter = (sp: SidProdukt) => [sp.sku, sp.mpn, ...sp.erbjudanden.map((e) => e.sku)].filter((s): s is string => !!s);
const gtinerAv = (sp: SidProdukt) => [...sp.gtin, ...sp.erbjudanden.flatMap((e) => e.gtin)];

/** Färgen i ord på butikernas språk, för att bekräfta färgen när bara artikeln är säker. Piloten är svart. */
const SVART = /(^|[^\p{L}])(black|svart|sort|schwarz|noir|nero|negro|musta)([^\p{L}]|$)/iu;
const FARGORD: Record<string, RegExp> = { "999000": SVART, "9990": SVART };

/** Namnets ord (minst två tecken eller en versionssiffra, utan märket): alla ska stå i sidans produktnamn eller rubrik. */
const namnord = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => (w.length >= 2 || /^\d$/.test(w)) && w !== "craft");
/** Crafts serie- och modellord: står ett av dem i sidans namn men inte i artikelns är det en annan modell. */
const MODELLORD = /^(wool|merino|adv|pro|core|essence|subz|hypervent|extreme|comfort|active|warm|thermal|lumen|hydro|nordic|storm|charge|rush|evolve|eaze|fuseknit|endur|gravel|offroad|trail|explore|backcountry|pursuit|race|ultra|insulate|softshell|keep|nanoweight|tech|fleece|padded|hybrid)$/;
function namnStammer(p: Produkt, mal: string): boolean {
  const ord = namnord(p.namn);
  const finns = new Set(namnord(mal));
  if (ord.length < 2 || !ord.every((w) => finns.has(w))) return false;
  // "Wool Merino Baselayer Set" är inte "Baselayer Set 2": sidans produkt har ett modellord som artikeln saknar.
  const egna = new Set(ord);
  return ![...finns].some((w) => MODELLORD.test(w) && !egna.has(w));
}

const avkoda = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

function valjErbjudande(sp: SidProdukt, eans: Set<string>, p: Produkt): Erbjudande | null {
  const egna = sp.erbjudanden.filter((e) => e.gtin.some((g) => eans.has(g)) || (e.sku && bara(e.sku).includes(bara(p.nyckel))));
  const kandidater = egna.length ? egna : sp.erbjudanden.filter((e) => !e.samlat);
  // Samma pris i alla storlekar är det vanliga; annars det lägsta bland artikelns egna (i lager först).
  return [...kandidater].sort((a, b) => Number(b.iLager === true) - Number(a.iLager === true) || a.pris - b.pris)[0] ?? sp.erbjudanden[0] ?? null;
}

/** Det som läses ur sidan en gång och används för alla artiklar som prövas mot den. */
type Forberedd = { sidor: SidProdukt[]; struktur: SidProdukt[]; text: string; textKomp: string; rubrik: string; bilder: string[]; sidansArtiklar: string[]; sidansGtin: string[]; huvud: SidProdukt | null };
let minne: { html: string; url: string; f: Forberedd } | null = null;
function forbered(html: string, url: string): Forberedd {
  if (minne && minne.html === html && minne.url === url) return minne.f;
  const sidor = produkter(html);
  const struktur = sidor.filter((sp) => !sp.inbaddad);
  const text = sidtext(html);
  const f: Forberedd = {
    sidor,
    struktur,
    text,
    textKomp: bara(text),
    rubrik: `${struktur.map((sp) => sp.namn ?? "").join(" | ")} | ${sidtitel(html)}`,
    bilder: [/<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1] ?? "", ...struktur.map((sp) => sp.bild ?? "")].map((b) => bara(avkoda(b))).filter(Boolean),
    sidansArtiklar: struktur.flatMap((sp) => identiteter(sp).flatMap(artiklarI)),
    sidansGtin: struktur.flatMap(gtinerAv),
    huvud: struktur.find((sp) => sp.pris !== null && !sp.samlat) ?? struktur.find((sp) => sp.pris !== null) ?? null,
  };
  minne = { html, url, f };
  return f;
}

/**
 * Artiklarna som kan finnas på en sida: deras EAN eller artikelnummer står någonstans i den. Varje väg i `matcha`
 * kräver det, så resten behöver inte prövas – det som gör att hela sortimentet kan jämföras mot varje sida.
 */
export function artikelIndex(alla: Produkt[]): (html: string) => Produkt[] {
  const perNr = new Map<string, Produkt[]>();
  const lagg = (k: string, p: Produkt) => (perNr.get(k) ?? perNr.set(k, []).get(k)!).push(p);
  for (const p of alla) {
    lagg(p.artikelnr.toUpperCase(), p);
    for (const s of p.storlekar) lagg(s.ean, p);
  }
  return (html) => {
    const ut = new Set<Produkt>();
    const ta = (k: string) => perNr.get(k)?.forEach((p) => ut.add(p));
    for (const m of html.matchAll(/\d{7,14}/g)) {
      ta(m[0]);
      ta(m[0].slice(0, 7));
      if (m[0].length === 14 && m[0][0] === "0") ta(m[0].slice(1));
    }
    for (const m of html.matchAll(/C\d{5}/gi)) ta(m[0].toUpperCase());
    return [...ut];
  };
}

export function matcha(html: string, p: Produkt, land: Land, url = ""): Match | null {
  const eans = new Set(p.storlekar.map((s) => s.ean));
  const { sidor, struktur, text, textKomp, rubrik, bilder, sidansArtiklar, sidansGtin, huvud } = forbered(html, url);
  const valutaOk = (v: string | null) => !v || v.toUpperCase() === LANDER[land].valuta;
  const nyckel = bara(p.nyckel);

  const ut = (matchat: Match["matchat"], sp: SidProdukt | null, e: Erbjudande | null, osakerFarg = false): Match | null => {
    const pris = e?.pris ?? sp?.pris ?? null;
    if (pris === null) return null;
    const valuta = (e?.valuta ?? sp?.valuta ?? LANDER[land].valuta).toUpperCase();
    const samlat = e ? e.samlat : !!sp?.samlat;
    return { matchat, pris, ordinarie: e?.ordinarie ?? sp?.ordinarie ?? null, valuta, iLager: e?.iLager ?? sp?.iLager ?? null, osaker: matchat === "artikel" || samlat || osakerFarg || !valutaOk(valuta), namn: sp?.namn ?? null };
  };

  // Vad sidan själv säger att den är: artikelnummer och EAN i den strukturerade produktdatan.
  const annanArtikel = sidansArtiklar.length > 0 && !sidansArtiklar.includes(p.artikelnr.toUpperCase());

  // 1. EAN i sidans strukturerade produktdata.
  if (!annanArtikel) {
    for (const sp of struktur) if (gtinerAv(sp).some((g) => eans.has(g))) return ut("ean", sp, valjErbjudande(sp, eans, p));
  }
  // 2. Artikelnummer med färgkod i sku/mpn.
  const medArtnr = struktur.find((sp) => identiteter(sp).some((s) => harArtnr(s, p)));
  if (medArtnr) return ut("artnr", medArtnr, valjErbjudande(medArtnr, eans, p));

  // Sidan handlar om en annan artikel, eller har bara andra EAN (en annan färg): ingen träff, vad som än står längre ned.
  if (annanArtikel || (sidansGtin.length > 0 && !sidansGtin.some((g) => eans.has(g)))) return null;

  const artikelITexten = harArtikel(text, p);
  const arArtikeln = struktur.some((sp) => identiteter(sp).some((s) => harArtikel(s, p))) || artikelITexten || namnStammer(p, rubrik);
  const fargSyns = textKomp.includes(nyckel) || !!FARGORD[p.fargkod]?.test(`${avkoda(url)} | ${rubrik}`);

  // 3. EAN:en står bara i sidans inbäddade data – räknas bara när sidans egen produkt är artikeln.
  if (arArtikeln) {
    const inb = sidor.find((sp) => sp.inbaddad && gtinerAv(sp).some((g) => eans.has(g)));
    // Ett inbäddat erbjudande med artikelns egen EAN har rätt pris för färgen.
    if (inb) return ut("ean", huvud ?? inb, inb.erbjudanden.find((e) => e.gtin.some((g) => eans.has(g))) ?? null);
    if (huvud && [...eans].some((e) => html.includes(e))) return ut("ean", huvud, valjErbjudande(huvud, eans, p), !fargSyns);
  }
  // 4. Artikelnummer med färgkod i sidans text, eller i filnamnet på sidans egen produktbild (og:image och JSON-LD:s
  //    bild – t.ex. Outnorth: …/1916627-999000-core-essence-thermal-headband-2-front.jpeg).
  if (huvud && (textKomp.includes(nyckel) || bilder.some((b) => b.includes(nyckel)))) return ut("artnr", huvud, valjErbjudande(huvud, eans, p));
  // 5. Bara artikelnumret, och sidan handlar om Craft.
  if (huvud && /craft/i.test(`${huvud.varumarke ?? ""} ${rubrik} ${text.slice(0, 4000)}`) && (artikelITexten || struktur.some((sp) => identiteter(sp).some((s) => harArtikel(s, p))))) return ut("artikel", huvud, valjErbjudande(huvud, eans, p));
  return null;
}
