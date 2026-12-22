import type { Bilaga2Zone } from "@/lib/newwave/bilaga2";
import type { NwProduct } from "@/lib/newwave/catalog";
import type { Design, Method } from "@/lib/newwave/marking";
import { type Surface, surface } from "@/lib/newwave/printSurface";
import { egnaLage, isEgenBase, kategoriAv, lasBasId, versionsdata } from "./lager";
import { arMarkesval, type EgenFarg, type EgenProduktData, type EgenVy, type EgenYta, type Ruta, stickas, type Teknik, ytansId, ytvalen } from "./typer";

/**
 * En egen produkt som basplagg i flödet: samma form som New Waves plagg (lib/nwg/bas.ts), så att klubbkollektionen,
 * färgvalet och shopparna går genom samma motor. Basens id har produktens version, så att en klubbprodukt alltid
 * ritas och tillverkas som den såg ut när den skapades.
 */

export { isEgenBase };

/** Tryckmotorns metod för tekniken. Etiketten och reglerna kommer ur tekniken själv; metoden finns för motorns skull. */
export const TEKNIKENS_METOD: Record<Teknik, Method> = { dtf: "transfer", broderi: "brodyr", vavt: "brodyr", stickat: "brodyr", gravyr: "gravyr", tampong: "screentryck" };

export const egetFotoUrl = (id: string, size?: number) => `/api/v1/craft/egna/foto/${id}${size ? `?s=${size}` : ""}`;

/** En ruta i produktens ruta → samma ruta i den kvadratiska bilden. */
export const iFotot = (r: Ruta, produkt: Ruta): Ruta => ({ x: produkt.x + r.x * produkt.w, y: produkt.y + r.y * produkt.h, w: r.w * produkt.w, h: r.h * produkt.h });

/** Ytan i bilden. En rundad yta böjs, mer ju större del av produktens bredd den täcker. */
export function ytanIBild(y: Pick<EgenYta, "rundad" | "w">, r: Ruta): Surface {
  return surface({ cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w, h: r.h, bend: y.rundad ? Math.min(100, 25 + y.w * 75) : 0 });
}

const morkt = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
};
const DIR: Record<EgenVy, [number, number, number]> = { fram: [0, 0, 1], bak: [0, 0, -1], sida: [1, 0, 0] };
const KIND: Record<string, NwProduct["kind"]> = { textil: "top", kepsar: "cap", mossor: "beanie", halsdukar: "textile", hardvaror: "drink", ovrigt: "bag" };

export type Egen = { id: string; version: number; companyId: string; sku: string; data: EgenProduktData };

/** Produkten i versionen som basens id anger. */
export function egenAvBas(basId: string): Egen | undefined {
  const b = lasBasId(basId);
  const p = b && egnaLage().produkter.find((x) => x.id === b.id);
  const data = b && p ? (versionsdata(b.id, b.version) ?? (p.version === b.version ? p.data : undefined)) : undefined;
  return b && p && data ? { ...b, companyId: p.companyId, sku: p.sku, data } : undefined;
}

export const egenYta = (data: EgenProduktData, zon: string | undefined): EgenYta | undefined => data.ytor.find((y) => y.id === ytansId(zon ?? "")) ?? data.ytor[0];
/** Valet i ytan, som ett av dem som finns: ytan med designen eller klubbmärket, annars den första. */
export function giltigtYtval(data: EgenProduktData, zon: string | undefined): string {
  const val = ytvalen(data.ytor);
  const samma = zon ? val.filter((v) => v.yta.id === ytansId(zon)) : [];
  return (val.find((v) => v.id === zon) ?? samma[0] ?? val[0])?.id ?? "yta-a";
}
/** Färgen med hexen, annars den första. */
export const egenFarg = (data: EgenProduktData, hex?: string): EgenFarg | undefined => data.farger.find((f) => f.hex === hex?.toUpperCase()) ?? data.farger[0];

/** Produkten som basplagg, eller undefined om den saknas eller stickas. */
export function egenBas(id: string): NwProduct | undefined {
  const e = egenAvBas(id);
  const farg = e?.data.farger[0];
  const forsta = e?.data.ytor[0];
  const fram = farg?.foton.fram;
  const kat = e && kategoriAv(e.companyId, e.data.kategori);
  if (!e || !farg || !forsta || !fram || stickas(kat)) return undefined;
  const foto = farg.foton[forsta.vy] ?? fram;
  const bilaga2 = ytvalen(e.data.ytor).map(
    ({ id: zon, yta: y, namn }): Bilaga2Zone => ({
      id: zon,
      label: namn,
      widthMm: y.breddMm,
      heightMm: y.hojdMm,
      techniques: ["transfer"],
      dir: DIR[y.vy],
      offset: [y.x + y.w / 2 - 0.5, 0.5 - y.y - y.h / 2],
      startCm: y.breddMm / 10,
    }),
  );
  return {
    id,
    name: e.data.namn,
    category: kat?.namn ?? "Egen produkt",
    kind: KIND[kat?.grupp ?? "ovrigt"] ?? "bag",
    garmentColor: farg.namn,
    garmentHex: farg.hex,
    dark: morkt(farg.hex),
    priceSek: e.data.prisKr ?? 0,
    sizes: e.data.storlekar,
    printArea: { widthCm: forsta.breddMm / 10, heightCm: forsta.hojdMm / 10, method: "Transfer" },
    bilaga2,
    seasons: ["vår", "sommar", "höst", "vinter"],
    use: "",
    photo: egetFotoUrl(fram.id),
    print: ytanIBild(forsta, iFotot(forsta, foto.ruta)),
    model: null,
    zone: { dir: DIR[forsta.vy], offset: bilaga2[0].offset },
    // Produktens verkliga storlek, räknad ur ytan: ytans mått mot dess andel av produkten i fotot.
    sizeCm: Math.max(1, Math.round(Math.max(forsta.breddMm / forsta.w, forsta.hojdMm / forsta.h) / 10)),
    printCm: forsta.breddMm / 10,
  };
}

/** Standarddesignen i flödet: ytan som står först, med teknikens metod. */
export function egenDesign(base: NwProduct): Design | null {
  const e = egenAvBas(base.id);
  const val = e && ytvalen(e.data.ytor)[0];
  return val ? { method: TEKNIKENS_METOD[val.yta.teknik], colors: 1, shape: "original", zone: val.id, sizeCm: val.yta.breddMm / 10 } : null;
}

/** Teknikerna på produktens ytor, utan dubbletter. */
export const teknikerna = (data: EgenProduktData): Teknik[] => [...new Set(data.ytor.map((y) => y.teknik))];

/** Är valet ett klubbmärke i stället för designen? */
export { arMarkesval };
