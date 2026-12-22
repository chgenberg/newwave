import { egenMedSku } from "@/lib/egna/lager";
import { TEKNIK_NAMN } from "@/lib/egna/typer";
import { METHOD_INFO, zoneLabel } from "@/lib/newwave/marking";
import { isNwgBase, nwgFarg, nwgNr, nwgZon } from "@/lib/nwg/bas";
import { nwgPlagg } from "@/lib/nwg/sortiment";
import { nwgSchemaKlar } from "@/lib/nwg/stil";
import { readSpec } from "@/lib/poc/build";
import { baseById, catalogProduct } from "@/lib/poc/catalog";
import { type Db, query } from "@/lib/poc/db";
import { sizeKey } from "@/lib/poc/hub/stock-rules";

/**
 * Plagget och trycket på en orderrad (krav 11.4, 15.5): färgen, New Waves artikelnummer för färgen och storleken, och
 * vilken design, yta, metod, storlek och tryckfil det gäller. Hämtas ur klubbprodukten och dess underlag hos New Wave
 * (`nwg_styles`, som bara läses) och sparas på raden när ordern bekräftas, så att ordern inte ändras i efterhand.
 */
export type RadPlagg = {
  farg?: { namn: string; hex?: string; kod?: string };
  /** `nr` är plaggets artikelnummer, `sku` med färg och storlek, `referens` vårt id för stilen och `stil` New Waves. */
  nw?: { nr: string; sku?: string; referens?: string; stil?: string };
  /** Bolagets egen produkt (lib/egna): den finns inte hos New Wave. */
  egen?: true;
  tryck?: { design: string; designId: string; version?: number; texter?: string; yta?: string; metod?: string; breddCm?: number; hojdCm?: number; /** Designens storlek i ytan, när underlaget med måtten inte är byggt. */ storlekCm?: number; fil?: string; sha256?: string };
};

type Rad = { id: string; sku: string; spec: Record<string, unknown>; version: number | null; variant: string | null; referens: string | null; produktnummer: string | null; style_id: string | null; matt: { yta?: string; breddCm?: number; hojdCm?: number } | null; filer: { typ: string; namn: string; sha256?: string }[] | null };

function grunden(r: Rad): RadPlagg {
  const s = readSpec(r.spec);
  if (!s) return {};
  const design = { design: s.design.name, designId: s.design.id, ...(r.version ? { version: r.version } : {}) };
  if (s.kind === "halsduk") return { ...(egenMedSku(r.sku) ? { egen: true as const } : {}), tryck: { ...design, metod: "Stickat" } };
  const nwg = isNwgBase({ id: s.product.baseId });
  const nr = nwg ? nwgNr(s.product.baseId) : undefined;
  const hex = s.color?.hex ?? s.product.garment;
  const f = nr ? nwgFarg(nr, hex) : undefined;
  const namn = f?.namn || s.color?.name || catalogProduct(r.sku)?.colors?.find((c) => c.hex.toUpperCase() === hex?.toUpperCase())?.name || hex;
  // Underlaget gäller bara plagget det byggdes för.
  const stil = r.referens && r.produktnummer === nr ? r : null;
  const fil = stil?.filer?.find((x) => x.typ === "tryck");
  const bas = baseById(s.product.baseId);
  const texter = "variant" in s.design && s.design.variant ? [s.design.variant.main, s.design.variant.sub].filter((t): t is string => typeof t === "string" && Boolean(t.trim())).join(" · ") : "";
  return {
    ...(namn ? { farg: { namn, ...(hex ? { hex } : {}), ...(f?.kod ? { kod: f.kod } : {}) } } : {}),
    ...(s.print.egen ? { egen: true as const } : {}),
    ...(nr ? { nw: { nr, ...(stil?.referens ? { referens: stil.referens } : {}), ...(stil?.style_id ? { stil: stil.style_id } : {}) } } : {}),
    tryck: {
      ...design,
      ...(texter ? { texter } : {}),
      yta: s.review?.yta ?? stil?.matt?.yta ?? (nr ? nwgZon(nr, s.print.zone)?.yta : undefined) ?? (bas ? zoneLabel(bas, s.print.zone) : s.print.zone),
      metod: s.print.egen ? TEKNIK_NAMN[s.print.egen.teknik] : (METHOD_INFO[s.print.method]?.label ?? s.print.method),
      ...(s.print.egen ? { breddCm: s.print.egen.breddMm / 10, hojdCm: s.print.egen.hojdMm / 10 } : stil?.matt?.breddCm ? { breddCm: stil.matt.breddCm, ...(stil.matt.hojdCm ? { hojdCm: stil.matt.hojdCm } : {}) } : { storlekCm: s.print.sizeCm }),
      ...(fil ? { fil: fil.namn, ...(fil.sha256 ? { sha256: fil.sha256 } : {}) } : {}),
    },
  };
}

/** New Waves artikelnummer med färg och storlek, t.ex. "3410010-100-4", när kombinationen finns i sortimentet. */
export function nwSku(nr: string, fargkod: string | undefined, size: string | null | undefined): string | undefined {
  const p = nwgPlagg(nr);
  const s = p?.storlekar.find((x) => sizeKey(x.namn) === sizeKey(size ?? undefined));
  return p && fargkod && s && p.skuer[`${fargkod}-${s.kod}`] !== undefined ? `${nr}-${fargkod}-${s.kod}` : undefined;
}

/** Plagget och trycket med radens storlek. */
export function medStorlek(p: RadPlagg, size: string | null | undefined): RadPlagg {
  const sku = p.nw ? nwSku(p.nw.nr, p.farg?.kod, size) : undefined;
  return sku ? { ...p, nw: { ...p.nw!, sku } } : p;
}

/** Plagget och trycket per klubbprodukt. */
export async function plaggFor(clubProductIds: string[], db?: Db): Promise<Map<string, RadPlagg>> {
  const ids = [...new Set(clubProductIds)];
  if (!ids.length) return new Map();
  if (!db) await nwgSchemaKlar();
  const rader = await query<Rad>(
    `SELECT cp.id, cp.sku, cp.spec, d.version, cp.variant, s.referens, s.produktnummer, s.style_id, s.matt, s.filer
     FROM club_products cp LEFT JOIN designs d ON d.id = cp.design_id LEFT JOIN nwg_styles s ON s.club_product_id = cp.id
     WHERE cp.id = ANY($1::text[])`,
    [ids],
    db,
  );
  return new Map(rader.map((r) => [r.id, grunden(r)]));
}

/** Ordern har bara bolagets egna produkter: inget av den går till New Wave (lib/b2b/flode.ts). */
export const baraEgna = (o: { rader: { plagg: RadPlagg }[] }): boolean => o.rader.length > 0 && o.rader.every((r) => r.plagg.egen);

const cm = (n: number) => n.toLocaleString("sv-SE", { maximumFractionDigits: 1 });
/** "Vit · 3410010-100-4" – det beställaren och New Wave känner igen plagget på. */
export const plaggText = (p: RadPlagg, sku: string) => [p.farg?.namn, p.nw?.sku ?? p.nw?.nr ?? sku, p.egen && "Egen produkt"].filter(Boolean).join(" · ");
/** "Retroskript · Mitt på bröstet · Transfer · 20,8 × 11,8 cm" */
export function tryckText(p: RadPlagg): string {
  const t = p.tryck;
  if (!t) return "";
  const matt = t.breddCm && t.hojdCm ? `${cm(t.breddCm)} × ${cm(t.hojdCm)} cm` : t.storlekCm ? `${cm(t.storlekCm)} cm` : null;
  // En ytas namn på en egen produkt kan vara tekniken ("Vävt emblem"): då sägs det en gång.
  return [t.design, t.yta, t.metod === t.yta ? null : t.metod, matt].filter(Boolean).join(" · ");
}
