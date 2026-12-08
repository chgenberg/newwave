import { allaProdukter, sparaCraftPris, sparaProdukt } from "./db";
import { hamta } from "./hamta";
import { jsonLd, produkter } from "./sida";
import { LANDER, type CraftPris, type Land, type Produkt, type Storlek } from "./typer";

/**
 * Crafts katalog ur Crafts egna sajter: sitemapen per land ger produktadresserna (artikelnumret med färgkod står sist i
 * adressen), och produktsidan ger namn, kategori, bild, Crafts pris och lagerstatus i landet samt EAN per storlek.
 * Crafts eget pris i landet är riktpriset tills Craft levererar sina rekommenderade priser.
 */

const BAS = "https://www.craftsportswear.com";
/** Artikelnummer med färgkod: gamla formen 1915291-999000 eller nya C18002-9990. */
const NYCKEL = /(c\d{5}-\d{4}|\d{7}-\d{6})$/i;

export const nyckelAv = (url: string) => NYCKEL.exec(new URL(url).pathname)?.[1]?.toUpperCase() ?? null;

/** Alla produktadresser i landets sitemap, per artikelnummer med färgkod. */
export async function craftAdresser(land: Land): Promise<Map<string, string>> {
  const del = LANDER[land].craft;
  const index = await hamta(`${BAS}/${del}/sitemap.xml`, LANDER[land].sprak);
  const delar = [...index.text.matchAll(/<loc>([^<]*sitemap_products\d+\.xml)<\/loc>/g)].map((m) => m[1]);
  const ut = new Map<string, string>();
  for (const d of delar) {
    const s = await hamta(d, LANDER[land].sprak);
    for (const m of s.text.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const n = nyckelAv(m[1]);
      if (n && !ut.has(n)) ut.set(n, m[1]);
    }
  }
  return ut;
}

/** Basserierna som piloten bevakar, i svart (färgkod 999000 eller 9990) – den färg återförsäljarna oftast har. */
export const KARNSERIER: { prefix: string; max: number; kategori: string }[] = [
  { prefix: "core-essence", max: 45, kategori: "Löpning och träning" },
  { prefix: "adv-essence", max: 55, kategori: "Löpning och träning" },
  { prefix: "adv-subz", max: 20, kategori: "Vinterlöpning" },
  { prefix: "pro-hypervent", max: 14, kategori: "Löpning" },
  { prefix: "active-extreme", max: 10, kategori: "Underställ" },
  { prefix: "active-comfort", max: 10, kategori: "Underställ" },
  { prefix: "core-dry", max: 12, kategori: "Underställ" },
  { prefix: "core-bike", max: 12, kategori: "Cykel" },
];

/** Pilotens urval ur den svenska sitemapen: svarta varianter av basserierna, högst `max` per serie. */
export function valjKarnartiklar(adresser: Map<string, string>): { nyckel: string; kategori: string }[] {
  const ut: { nyckel: string; kategori: string }[] = [];
  for (const s of KARNSERIER) {
    const traffar = [...adresser]
      .filter(([n, u]) => /-(999000|9990)$/.test(n) && new URL(u).pathname.split("/").pop()!.startsWith(`${s.prefix}-`))
      .slice(0, s.max);
    for (const [n] of traffar) if (!ut.some((x) => x.nyckel === n)) ut.push({ nyckel: n, kategori: s.kategori });
  }
  return ut;
}

/** EAN per storlek ur sidans inbäddade data (Crafts butiksplattform lägger storlekstabellen som JSON i sidan). */
function storlekarAv(html: string): Storlek[] {
  const ren = html.replace(/\\"/g, '"');
  const ut = new Map<string, string>();
  for (const m of ren.matchAll(/"item":"[^"]+","ean":"(\d{8,14})"[^{}]*?"name":"([^"]*)"/g)) if (!ut.has(m[1])) ut.set(m[1], m[2]);
  return [...ut].map(([ean, storlek]) => ({ ean, storlek }));
}

/**
 * Priset för exakt den artikeln och färgen ur sidans inbäddade data: sidans JSON-LD är ett samlat erbjudande för alla
 * färger (lägsta priset), så en färg på rea skulle annars ge fel pris. Blocket står efter artikelns "sku".
 */
function craftPris(html: string, nyckel: string, land: Land): { pris: number; ordinarie: number | null; valuta: string; iLager: boolean | null } | null {
  const ren = html.replace(/\\"/g, '"');
  const skuer = [...ren.matchAll(/"sku":"([^"]+)"/g)].map((m) => ({ vid: m.index, sku: m[1].toUpperCase() }));
  // Varje prisblock hör till närmaste "sku" före det; ta det första som hör till artikeln.
  for (const m of ren.matchAll(/"priceAsNumber":([\d.]+),"priceBeforeDiscount":"([^"]*)","priceBeforeDiscountAsNumber":([\d.]+)/g)) {
    const fore = skuer.filter((s) => s.vid < m.index).at(-1);
    if (fore?.sku !== nyckel.toUpperCase()) continue;
    const efter = ren.slice(m.index, m.index + 3000);
    const tillganglig = /"available":(true|false)/.exec(efter);
    const valuta = /[A-Z]{3}/.exec(m[2])?.[0] ?? LANDER[land].valuta;
    const pris = Number(m[1]), ordinarie = Number(m[3]);
    return { pris, valuta, iLager: tillganglig ? tillganglig[1] === "true" : null, ordinarie: ordinarie > pris ? ordinarie : null };
  }
  return null;
}

export type CraftSida = { nyckel: string; namn: string; bild: string | null; kategori: string | null; storlekar: Storlek[]; pris: CraftPris };

/** En produktsida hos Craft i ett land. Null om sidan inte gick att läsa eller inte är den artikeln. */
export async function lasCraftSida(url: string, land: Land): Promise<CraftSida | null> {
  const svar = await hamta(url, LANDER[land].sprak);
  if (svar.status !== 200 || !svar.text) return null;
  const nyckel = nyckelAv(url);
  if (!nyckel) return null;
  const alla = produkter(svar.text);
  const p = alla.find((x) => [x.sku, x.mpn].some((s) => s?.toUpperCase() === nyckel)) ?? alla.find((x) => x.pris !== null);
  if (!p) return null;
  const kategori = jsonLd(svar.text)
    .filter((o) => String(o["@type"]).toLowerCase() === "breadcrumblist")
    .flatMap((o) => (Array.isArray(o.itemListElement) ? o.itemListElement : []) as { position?: number; name?: string }[])
    .find((e) => e.position === 2)?.name ?? null;
  const exakt = craftPris(svar.text, nyckel, land);
  const last = new Date().toISOString();
  return {
    nyckel,
    namn: p.namn ?? nyckel,
    bild: p.bild,
    kategori,
    storlekar: storlekarAv(svar.text),
    pris: exakt ? { url: svar.url, pris: exakt.ordinarie ?? exakt.pris, valuta: exakt.valuta, iLager: exakt.iLager, ...(exakt.ordinarie ? { kampanjpris: exakt.pris } : {}), last } : { url: svar.url, pris: p.samlat ? null : p.pris, valuta: p.valuta, iLager: p.iLager, last },
  };
}

/**
 * Hela sortimentet i ett land, en artikel-färg i taget ur landets sitemap (EAN och färgens pris står bara på färgens
 * egen sida). Grundlandet (Sverige) sparar artikeln med namn, kategori, EAN och pris; de andra länderna lägger bara
 * till Crafts pris på artiklar som redan finns. Det som lästs de senaste `timmar` hoppas över, så en avbruten körning
 * fortsätter där den slutade.
 */
export async function lasSortimentet(land: Land, val: { grund: boolean; timmar?: number; logg?: (s: string) => void }): Promise<{ lasta: number; sparade: number; hoppade: number; av: number }> {
  const logg = val.logg ?? (() => {});
  const adresser = await craftAdresser(land);
  const finns = new Map((await allaProdukter()).map((p) => [p.nyckel, p]));
  const grans = Date.now() - (val.timmar ?? 20) * 3_600_000;
  const sum = { lasta: 0, sparade: 0, hoppade: 0, av: adresser.size };
  const t0 = Date.now();
  let nr = 0;
  for (const [nyckel, url] of adresser) {
    nr++;
    const p = finns.get(nyckel);
    const c = p?.craft[land];
    if (!val.grund && !p) continue;
    if (c?.last && Date.parse(c.last) > grans && (!val.grund || p!.storlekar.length)) {
      sum.hoppade++;
      continue;
    }
    const s = await lasCraftSida(url, land);
    sum.lasta++;
    if (s) {
      if (val.grund) {
        const [artikelnr, fargkod] = nyckel.split("-");
        await sparaProdukt({ nyckel, varumarke: "Craft", artikelnr, fargkod, namn: s.namn, kategori: s.kategori ?? p?.kategori ?? "Övrigt", bild: s.bild, storlekar: s.storlekar.length ? s.storlekar : (p?.storlekar ?? []), craft: { [land]: s.pris } });
      } else await sparaCraftPris(nyckel, land, s.pris);
      sum.sparade++;
    }
    if (sum.lasta % 100 === 0) {
      const perSida = (Date.now() - t0) / sum.lasta;
      logg(`${LANDER[land].namn}: ${nr}/${adresser.size} (${sum.sparade} sparade, ${sum.hoppade} redan lästa) – ungefär ${Math.round((perSida * (adresser.size - nr)) / 60_000)} min kvar`);
    }
  }
  return sum;
}

/**
 * Bygger pilotens produkter: urvalet ur den svenska sitemapen, och för varje artikel Crafts sida i varje land (namn,
 * kategori och EAN ur den svenska; pris och lager per land). `vid` anropas efter varje färdig artikel.
 */
export async function byggKatalog(lander: Land[], vid: (p: Produkt, nr: number, av: number) => Promise<void>, max = 200): Promise<void> {
  const adresser = new Map<Land, Map<string, string>>();
  for (const l of lander) adresser.set(l, await craftAdresser(l));
  const urval = valjKarnartiklar(adresser.get("se") ?? adresser.get(lander[0])!).slice(0, max);
  for (const [i, { nyckel, kategori }] of urval.entries()) {
    const craft: Partial<Record<Land, CraftPris>> = {};
    let grund: CraftSida | null = null;
    for (const l of lander) {
      const url = adresser.get(l)?.get(nyckel);
      if (!url) continue;
      const s = await lasCraftSida(url, l);
      if (!s) continue;
      craft[l] = s.pris;
      if (!grund || l === "se") grund = s;
    }
    if (!grund) continue;
    const [artikelnr, fargkod] = nyckel.split("-");
    await vid({ nyckel, varumarke: "Craft", artikelnr, fargkod, namn: grund.namn, kategori: grund.kategori ?? kategori, bild: grund.bild, storlekar: grund.storlekar, craft }, i + 1, urval.length);
  }
}
