import { avvaldaProdukter } from "@/lib/bolag/produkter";
import { egenAvBas, egetFotoUrl, iFotot, isEgenBase } from "@/lib/egna/bas";
import { type EgenProduktData, TEKNIK_NAMN, ytvalen } from "@/lib/egna/typer";
import { isNwgBase, kvadratRuta, nwgFarg, nwgFotoUrl, nwgNr, nwgZoner } from "@/lib/nwg/bas";
import { nwgPlagg } from "@/lib/nwg/sortiment";
import { VALBARA_YTOR, YTANS_ZON } from "@/lib/nwg/val";
import { garmentOptions, recolorable } from "@/lib/poc/build";
import { baseProduct, catalogInfo, methodLabelOf, pocCatalog } from "@/lib/poc/catalog";
import { stockMap } from "@/lib/poc/hub/stock";
import { flodeslage } from "@/lib/halsduk/lage";
import { doldIFlodet } from "@/lib/poc/urval";
import type { SkuStock } from "@/lib/poc/hub/stock-rules";
import type { PrintZoneOption, ProductOption } from "./CollectionBuilder";

/**
 * Katalogen för Crafts sidor (klubbkollektionen och shopparna): produkterna som säljs, med foto, tryckmetod, färgerna
 * plagget kan få och lagret i New Waves hubb. Går lagret inte att läsa visas produkterna utan det.
 *
 * New Waves blankplagg får `nwg`, ett foto per färg och ytorna trycket kan ligga i (`zones`), med måtten och var
 * regeln kommer ifrån. `bara: "nwg"` ger bara dem (och halsduken, när stickat inte är dolt – lib/poc/urval.ts): i
 * klubbkollektionen väljs inga platshållarplagg när New Waves sortiment är hämtat – de har inga ytor att följa och
 * ingen bildgranskning. `bolag`: bara produkterna bolaget har valt (lib/bolag/produkter.ts).
 *
 * Bolagets egna produkter (lib/egna) följer med för `bolag`, eller för `egna` när avvalen inte ska gälla; andra bolags
 * egna produkter visas aldrig. Halsduken följer samma bolag: prislistorna läser med `egna`, och har den när bolaget har
 * slagit på den.
 */
export async function productOptions(opts: { scarfPhoto?: string; bara?: "nwg"; bolag?: string; egna?: string } = {}): Promise<ProductOption[]> {
  const bort = opts.bolag ? await avvaldaProdukter(opts.bolag) : new Set<string>();
  const egnas = opts.egna ?? opts.bolag;
  const lage = await flodeslage(egnas);
  const all = pocCatalog().filter((p) => !bort.has(p.sku) && (p.source !== "egen" || p.bolag === egnas));
  const nwgFinns = all.some((p) => {
    const b = baseProduct(p);
    return b && isNwgBase(b);
  });
  const catalog =
    opts.bara === "nwg" && nwgFinns
      ? all.filter((p) => {
          const b = baseProduct(p);
          // Halsduken hör till stickeriet, och är med när bolaget har slagit på den (lib/halsduk/lage.ts).
          return p.source === "egen" || (lage.halsduk && p.kind === "halsduk") || (b && isNwgBase(b));
        })
      : // Utan New Waves sortiment visas platshållarna – men det som är dolt i flödet väljs inte där heller.
        opts.bara === "nwg"
        ? all.filter((p) => !doldIFlodet(p, lage))
        : all;
  let stock = new Map<string, SkuStock>();
  try {
    stock = await stockMap(catalog.map((p) => p.sku));
  } catch (e) {
    console.error("craft: lagret kunde inte läsas", e instanceof Error ? e.message : e);
  }
  return catalog.map((entry): ProductOption => {
    const { source, active: _active, updatedAt: _updated, bolag: _bolag, ...rest } = entry;
    void [_active, _updated, _bolag];
    const p = { ...rest, ...(source === "egen" ? { egen: true } : {}) };
    const s = stock.get(p.sku);
    const base = baseProduct(p);
    if (!base) return { ...p, ...(opts.scarfPhoto ? { photo: opts.scarfPhoto } : {}), ...(s ? { stock: s } : {}) };
    // Klubbens mörkaste färg går när tryckkedjan klarar färgade plagg och Craft inte har egna färger för plagget.
    const common = { ...p, photo: base.photo, method: methodLabelOf(base), clubColor: recolorable(base) && !(p.colors && p.colors.length >= 2), ...(s ? { stock: s } : {}) };
    const egen = isEgenBase(base) ? egenAvBas(base.id) : undefined;
    if (egen) return { ...common, clubColor: false, colorOptions: egen.data.farger.map((f) => ({ name: f.namn, hex: f.hex, ...(f.foton.fram ? { photo: egetFotoUrl(f.foton.fram.id, 480) } : {}) })), photo: base.photo + "?s=480", zones: egnaYtor(egen.data) };
    if (!isNwgBase(base)) return { ...common, colorOptions: garmentOptions(p, base) };
    const nr = nwgNr(base.id);
    const ytor = nwgZoner(nr);
    // Ärmen går bara att välja på plagg som har foton från sidan: där visas och granskas ärmtrycket.
    const sidofoto = Boolean(nwgPlagg(nr)?.farger.some((f) => f.bilder.vanster || f.bilder.hoger));
    // Ytan ritas på plaggets foto när platsen väljs: fotot i ytans vy (fram, bak eller sidan) i plaggets första färg,
    // och ytans ruta i den kvadratiska bilden.
    const forsta = nwgFarg(nr);
    const zones = VALBARA_YTOR.flatMap((id): PrintZoneOption[] => {
      const z = ytor.find((x) => x.id === YTANS_ZON[id]);
      if (!z || (id === "arm" && !sidofoto)) return [];
      const bild = forsta?.bilder[z.vy];
      const k = bild ? kvadratRuta(bild) : null;
      const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
      const foto = forsta && k ? { url: nwgFotoUrl(nr, forsta.kod, z.vy, 480), vy: z.vy, x: r4(k.x + z.x * k.w), y: r4(k.y + z.y * k.h), w: r4(z.w * k.w), h: r4(z.h * k.h) } : undefined;
      return [{ id, yta: z.yta, ...(z.breddCm && z.hojdCm ? { breddCm: z.breddCm, hojdCm: z.hojdCm } : {}), kalla: z.kalla, ...(z.utokad ? { utokad: true } : {}), ...(foto ? { foto } : {}) }];
    });
    return {
      ...common,
      nwg: true,
      zones,
      colorOptions: garmentOptions(p, base).map((c) => {
        const farg = nwgFarg(nr, c.hex);
        return farg ? { ...c, photo: nwgFotoUrl(nr, farg.kod, "fram", 480) } : c;
      }),
    };
  });
}

/** Ytorna på en egen produkt som val, med fotot i ytans vy för varje färg. */
function egnaYtor(d: EgenProduktData): PrintZoneOption[] {
  return ytvalen(d.ytor).map(({ id, yta, namn }): PrintZoneOption => {
    const foton = Object.fromEntries(
      d.farger.flatMap((f) => {
        const foto = f.foton[yta.vy];
        return foto ? [[f.hex, { url: egetFotoUrl(foto.id, 480), vy: yta.vy, ...iFotot(yta, foto.ruta) }]] : [];
      }),
    );
    return { id, yta: namn, breddCm: yta.breddMm / 10, hojdCm: yta.hojdMm / 10, kalla: "egen", teknik: TEKNIK_NAMN[yta.teknik], foto: foton[d.farger[0].hex], fotoPerFarg: foton };
  });
}

const when = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

/** Var produkterna kommer ifrån, för rubriken över produktvalet. `bara: "nwg"` när listan bara har New Waves plagg. */
export function catalogNote(opts: { bara?: "nwg" } = {}): string {
  const { source, updatedAt, nwg } = catalogInfo();
  const tid = (v?: string) => (v && !Number.isNaN(Date.parse(v)) ? when.format(new Date(v)) : null);
  const at = tid(updatedAt);
  const rest = source === "hubb" ? `produkter och lager från New Waves hubb${at ? `, uppdaterade ${at}` : ""}` : source === "import" ? `Crafts produktdata${at ? `, importerad ${at}` : ""}` : nwg.count ? "övriga plagg är demoflödets" : "plaggen är platshållare tills New Waves sortiment hämtats";
  if (!nwg.count) return rest;
  const hamtad = tid(nwg.updatedAt);
  const egna = `${nwg.count} plagg ur New Waves sortiment${hamtad ? `, hämtade ${hamtad}` : ""}`;
  return opts.bara === "nwg" ? egna : `${egna} · ${rest}`;
}
