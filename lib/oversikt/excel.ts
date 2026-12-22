import { KALLA_NAMN, KALLOR } from "@/lib/forsaljning/rader";
import { ANDEL, type Bok, DAG, excelStrom, type Kolumn, KR, KR_ORE, TID } from "./bok";
import { type Dashboard, dashboard, type DashFilter, forandring, type Nyckeltal, type Orderrad, orderrader, type ProduktTal, type Steg, svenskDag } from "./dashboard";
import { KATEGORI_NAMN } from "./kategori";
import { type KlubbRad, klubbrader, sokKlubbrader, sokProdukter, sorteraKlubbar } from "./klubbar";
import { type Mojlighet, mojlighetText, mojligheter, SA_RAKNAT, SLAG, SLAG_NAMN } from "./mojligheter";
import { LAGE_NAMN, type ShopLage, shopOversikt, type ShopRad } from "./shoppar";

/**
 * Översikten som Excel (New Waves krav U2 13.5), med samma filter som sidan och hela listor. `vad` väljer filen:
 * översikten med alla flikar, eller bara klubbarna, artiklarna, möjligheterna eller alla klubbars produkter.
 * Beställningarna har sin egen fil (app/api/v1/b2b/ordrar/excel).
 *
 * Alla belopp är exklusive moms, utan frakt. Den som inte får se priser får filen utan priskolumner.
 */

export const FILER = ["oversikt", "klubbar", "artiklar", "mojligheter", "produkter"] as const;
export type Fil = (typeof FILER)[number];
export const isFil = (v: unknown): v is Fil => FILER.includes(v as Fil);

const NYCKELTAL: { k: Exclude<keyof Nyckeltal, "fore">; namn: string; pris?: boolean }[] = [
  { k: "forsaljning", namn: "Försäljning exkl. moms", pris: true },
  { k: "ordrar", namn: "Ordrar" },
  { k: "antal", namn: "Sålda artiklar" },
  { k: "snittorder", namn: "Snittorder exkl. moms", pris: true },
  { k: "klubbarMedOrder", namn: "Klubbar med ordrar" },
  { k: "utanPris", namn: "Sålda artiklar utan pris (ingår inte i beloppen)" },
];

type NyckelRad = { namn: string; nu: number | null; fore: number | null; andel: number | null };
export const nyckelrader = (d: Dashboard, belopp: boolean): NyckelRad[] => [
  ...NYCKELTAL.filter((n) => belopp || !n.pris).map((n) => ({ namn: n.namn, nu: d.nu[n.k], fore: d.fore[n.k], andel: forandring(d.nu[n.k], d.fore[n.k]) })),
  ...KALLOR.flatMap((k) => [
    ...(belopp ? [{ namn: `${KALLA_NAMN[k]}: försäljning exkl. moms`, nu: d.perKalla[k].forsaljning, fore: null, andel: null }] : []),
    { namn: `${KALLA_NAMN[k]}: ordrar`, nu: d.perKalla[k].ordrar, fore: null, andel: null },
  ]),
  { namn: "Klubbar med shop (nu)", nu: d.shop.klubbar, fore: null, andel: null },
  { namn: "Publicerade artiklar (nu)", nu: d.shop.publicerade, fore: null, andel: null },
  { namn: "Väntar på uppladdning till New Wave (nu)", nu: d.shop.vantar, fore: null, andel: null },
];

/** Datumen skrivs som svensk tid: Excel har ingen tidszon. */
const somSvensk = (d: Date | string) => new Date(`${new Date(d).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" }).replace(" ", "T")}Z`);
const dagen = (d: string | null | undefined) => (d ? new Date(`${svenskDag(new Date(d))}T00:00:00Z`) : null);

const STEG: Record<Steg, { blad: string; rubrik: string }> = { dag: { blad: "Per dag", rubrik: "Dag" }, vecka: { blad: "Per vecka", rubrik: "Vecka från" }, manad: { blad: "Per månad", rubrik: "Månad från" } };

const ATGARDA: Kolumn<KlubbRad> = { rubrik: "Kräver åtgärd (nu)", bredd: 12, varde: (k) => k.atgard };
const KLUBBAR: Kolumn<KlubbRad>[] = [
  { rubrik: "Klubb", bredd: 34, varde: (k) => k.namn },
  { rubrik: "Id", bredd: 24, varde: (k) => k.clubId },
  { rubrik: "Sport", bredd: 16, varde: (k) => k.sport ?? null },
  { rubrik: "Försäljning exkl. moms", bredd: 16, format: KR, pris: true, varde: (k) => k.forsaljning },
  { rubrik: "Perioden innan", bredd: 14, format: KR, pris: true, varde: (k) => k.fore.forsaljning },
  { rubrik: "Förändring", bredd: 12, format: ANDEL, pris: true, varde: (k) => forandring(k.forsaljning, k.fore.forsaljning) },
  { rubrik: "Ordrar", bredd: 10, varde: (k) => k.ordrar },
  { rubrik: "Ordrar innan", bredd: 10, varde: (k) => k.fore.ordrar },
  { rubrik: "Sålda artiklar", bredd: 10, varde: (k) => k.antal },
  { rubrik: "Sålda innan", bredd: 10, varde: (k) => k.fore.antal },
  ...KALLOR.map((s): Kolumn<KlubbRad> => ({ rubrik: `Varav ${KALLA_NAMN[s].toLowerCase()}`, bredd: 14, format: KR, pris: true, varde: (k) => k.perKalla[s]?.forsaljning ?? 0 })),
  { rubrik: "Senaste ordern", bredd: 13, format: DAG, varde: (k) => dagen(k.senast) },
  { rubrik: "Publicerade artiklar (nu)", bredd: 13, varde: (k) => k.publicerade },
  { rubrik: "Väntar på uppladdning (nu)", bredd: 13, varde: (k) => k.vantar },
  ATGARDA,
];

const ARTIKLAR: Kolumn<ProduktTal>[] = [
  { rubrik: "Artikelnr", bredd: 18, varde: (p) => p.sku },
  { rubrik: "Artikel", bredd: 40, varde: (p) => p.titel },
  { rubrik: "Kategori", bredd: 14, varde: (p) => KATEGORI_NAMN[p.kategori] },
  { rubrik: "Sålda", bredd: 10, varde: (p) => p.antal },
  { rubrik: "Sålda innan", bredd: 10, varde: (p) => p.fore.antal },
  { rubrik: "Förändring", bredd: 12, format: ANDEL, varde: (p) => forandring(p.antal, p.fore.antal) },
  { rubrik: "Försäljning exkl. moms", bredd: 16, format: KR, pris: true, varde: (p) => p.forsaljning },
  { rubrik: "Perioden innan", bredd: 14, format: KR, pris: true, varde: (p) => p.fore.forsaljning },
  { rubrik: "Ordrar", bredd: 10, varde: (p) => p.ordrar },
  { rubrik: "Klubbar", bredd: 10, varde: (p) => p.klubbar },
];

const MOJLIGHETER: Kolumn<Mojlighet>[] = [
  { rubrik: "Slag", bredd: 22, varde: (m) => SLAG_NAMN[m.slag] },
  { rubrik: "Klubb eller artikel", bredd: 34, varde: (m) => mojlighetText(m).vem },
  { rubrik: "Id eller artikelnr", bredd: 24, varde: (m) => (m.slag === "farg" ? m.sku : m.clubId) },
  { rubrik: "Vad", bredd: 34, varde: (m) => mojlighetText(m).vad },
  { rubrik: "Varför", bredd: 60, varde: (m) => mojlighetText(m).varfor },
  { rubrik: "Förslag på artikel", bredd: 34, varde: (m) => (m.slag === "lucka" ? (m.artikel ?? null) : null) },
  { rubrik: "Artikelnr", bredd: 16, varde: (m) => (m.slag === "lucka" ? (m.sku ?? null) : null) },
  { rubrik: "Klubbar", bredd: 60, varde: (m) => (m.slag === "farg" ? m.klubbar.map((k) => k.namn).join(", ").slice(0, 32_000) : null) },
];

const PRODUKTER: Kolumn<ShopRad>[] = [
  { rubrik: "Klubb", bredd: 34, varde: (r) => r.clubName },
  { rubrik: "Klubbens id", bredd: 24, varde: (r) => r.clubId },
  { rubrik: "Produkt", bredd: 40, varde: (r) => r.title },
  { rubrik: "Artikelnr", bredd: 16, varde: (r) => r.sku },
  { rubrik: "Kategori", bredd: 14, varde: (r) => KATEGORI_NAMN[r.kategori] },
  { rubrik: "Design", bredd: 28, varde: (r) => r.designName },
  { rubrik: "Läge", bredd: 16, varde: (r) => LAGE_NAMN[r.lage] },
  { rubrik: "Kräver åtgärd", bredd: 40, varde: (r) => r.skal.join(" · ") || null },
  { rubrik: "Pris i shoppen inkl. moms", bredd: 14, format: KR, pris: true, varde: (r) => r.priceSek },
  { rubrik: "Uppladdad till New Wave", bredd: 17, format: TID, varde: (r) => (r.synkadAt ? somSvensk(r.synkadAt) : null) },
  { rubrik: "Hos New Wave", bredd: 14, varde: (r) => (r.hosNw ? (r.hosNw.aktiv ? "Påslagen" : "Avstängd") : null) },
  { rubrik: "Avläst hos New Wave", bredd: 17, format: TID, varde: (r) => (r.hosNw ? somSvensk(r.hosNw.at) : null) },
  { rubrik: "Ändrad", bredd: 17, format: TID, varde: (r) => (r.updatedAt ? somSvensk(r.updatedAt) : null) },
];

const ORDERRADER: Kolumn<Orderrad & { klubb: string }>[] = [
  { rubrik: "Datum", bredd: 17, format: TID, varde: (r) => somSvensk(r.datum) },
  { rubrik: "Källa", bredd: 14, varde: (r) => KALLA_NAMN[r.kalla] },
  { rubrik: "Order", bredd: 14, varde: (r) => r.nummer || null },
  { rubrik: "Klubb", bredd: 30, varde: (r) => r.klubb },
  { rubrik: "Artikelnr", bredd: 18, varde: (r) => r.sku },
  { rubrik: "Artikel", bredd: 36, varde: (r) => r.titel },
  { rubrik: "Kategori", bredd: 12, varde: (r) => KATEGORI_NAMN[r.kategori] },
  { rubrik: "Färg", bredd: 16, varde: (r) => (r.farg?.startsWith("#") ? null : r.farg) },
  { rubrik: "Storlek", bredd: 9, varde: (r) => r.storlek },
  { rubrik: "Antal", bredd: 8, varde: (r) => r.antal },
  { rubrik: "Belopp exkl. moms", bredd: 14, format: KR_ORE, pris: true, varde: (r) => r.belopp },
  { rubrik: "Läge", bredd: 16, varde: (r) => r.status.replaceAll("_", " ") },
];

const DEL = 20_000;
/** Alla orderrader, i delar: den som har hundratusen rader får dem alla. */
export async function* allaRader(f: DashFilter, namn: Map<string, string>, del = DEL) {
  for (let i = 0; ; i += del) {
    const rader = await orderrader(f, { limit: del, offset: i });
    for (const r of rader) yield { ...r, klubb: namn.get(r.club_id) ?? r.club_id };
    if (rader.length < del) return;
  }
}

const skapad = () => `Skapad ${new Date().toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "short" })}`;
const saRaknat = () => ["Så är det räknat", ...SLAG.map((s) => `${SLAG_NAMN[s]}: ${SA_RAKNAT[s]}`)];

/** Bladen som en portalanvändare också får: siffrorna, artiklarna, klubbarna och orderraderna för det urvalet. */
async function siffrorna(b: Bok, f: DashFilter, d: Dashboard, rubrik: string, klubbar: KlubbRad[]) {
  const belopp = f.belopp !== false;
  await b.blad(
    "Nyckeltal",
    [
      { rubrik: "Nyckeltal", bredd: 46, varde: (r: NyckelRad) => r.namn },
      { rubrik: `${svenskDag(f.period.fran)} – ${svenskDag(new Date(f.period.till.getTime() - 1))}`, bredd: 18, format: "#,##0", varde: (r) => r.nu },
      { rubrik: "Perioden innan", bredd: 16, format: "#,##0", varde: (r) => r.fore },
      { rubrik: "Förändring", bredd: 12, format: ANDEL, varde: (r) => r.andel },
    ],
    nyckelrader(d, belopp),
    [rubrik, skapad()],
  );
  await b.blad(
    STEG[d.steg].blad,
    [
      { rubrik: STEG[d.steg].rubrik, bredd: 14, format: DAG, varde: (s: Dashboard["serie"][number]) => dagen(s.fran) },
      { rubrik: "Ordrar", bredd: 10, varde: (s) => s.ordrar },
      { rubrik: "Sålda artiklar", bredd: 12, varde: (s) => s.antal },
      { rubrik: "Försäljning exkl. moms", bredd: 16, format: KR, pris: true, varde: (s) => s.forsaljning },
    ],
    d.serie,
  );
  await b.blad("Artiklar", ARTIKLAR, d.produkter);
  // Det som bara personalen kan åtgärda står inte i portalens fil.
  await b.blad("Klubbar", f.insyn ? KLUBBAR.filter((k) => k !== ATGARDA) : KLUBBAR, klubbar);
}

async function orderbladet(b: Bok, f: DashFilter, klubbar: { clubId: string; namn: string }[]) {
  await b.blad("Orderrader", ORDERRADER, allaRader(f, new Map(klubbar.map((k) => [k.clubId, k.namn]))));
}

/** Portalens fil: siffrorna och raderna för personens egna klubbar och beställningar (`f.insyn`). */
export function portalExcel(f: DashFilter, rubrik: string): Response {
  return excelStrom(`forsaljning-${svenskDag(new Date())}.xlsx`, f.belopp !== false, async (b) => {
    const d = await dashboard(f);
    const klubbar = sorteraKlubbar(await klubbrader(f, d), "forsaljning");
    await siffrorna(b, f, d, rubrik, klubbar);
    await orderbladet(b, f, klubbar);
  });
}

/** Filen `vad` med filtret `f`. `rubrik` är filtret i ord och står längst ner på första bladet. `lista` är listans egen sökning, och läget i shopplistan. */
export function oversiktExcel(vad: Fil, f: DashFilter, rubrik: string, lista: { lage?: ShopLage; q?: string } = {}): Response {
  const belopp = f.belopp !== false;
  const namn = `${vad}-${svenskDag(new Date())}.xlsx`;
  return excelStrom(namn, belopp, async (b) => {
    if (vad === "produkter") {
      const o = await shopOversikt({ bolag: f.bolag, klubbar: f.klubbar, kategori: f.kategori, sku: f.sku, allt: true, ...lista });
      return b.blad("Produkter", PRODUKTER, o.rader, [rubrik, skapad()]);
    }
    if (vad === "mojligheter") return b.blad("Möjligheter", MOJLIGHETER, await mojligheter(f), [rubrik, skapad(), "", ...saRaknat()]);
    const d = await dashboard(f);
    if (vad === "artiklar") return b.blad("Artiklar", ARTIKLAR, sokProdukter(d.produkter, lista.q), [rubrik, skapad()]);
    const klubbar = sorteraKlubbar(await klubbrader(f, d), "forsaljning");
    if (vad === "klubbar") return b.blad("Klubbar", KLUBBAR, sokKlubbrader(klubbar, lista.q), [rubrik, skapad()]);
    await siffrorna(b, f, d, rubrik, klubbar);
    await b.blad("Möjligheter", MOJLIGHETER, await mojligheter(f), saRaknat());
    await orderbladet(b, f, klubbar);
  });
}
