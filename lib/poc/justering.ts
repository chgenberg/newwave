import { isNwgBase, nwgNr, nwgOverst, nwgZon } from "@/lib/nwg/bas";
import { nwgPlats } from "@/lib/nwg/filer";
import { type GarmentSpec, readSpec } from "@/lib/poc/build";
import { baseById } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { type Bolag, getClubProduct } from "@/lib/poc/store";
import type { ClubProduct } from "@/lib/poc/types";
import { type Justering, justeringParam, rensaJustering } from "@/lib/tryck/justering";

/**
 * Justeringen av trycket på en klubbprodukt (krav 3.3): storleken och platsen inom New Waves godkända yta på plagget.
 * Mockupen, tryckfilen, placeringsbilden och underlaget till New Wave följer justeringen (lib/nwg/bas.ts `nwgTryck`).
 * Bara New Waves blankplagg: deras ytor har mått och granskade gränser att hålla sig inom. Publiceras designen om för
 * klubben gäller standardplatsen igen.
 */

type Nwg = { spec: GarmentSpec; nr: string };

function nwgSpec(p: Pick<ClubProduct, "kind" | "spec">): Nwg | null {
  if (p.kind !== "plagg") return null;
  const spec = readSpec(p.spec);
  if (spec?.kind !== "plagg") return null;
  const base = baseById(spec.product.baseId);
  return base && isNwgBase(base) ? { spec, nr: nwgNr(base.id) } : null;
}

/** Vad gränssnittet behöver: går trycket att justera, justeringen nu, och var trycket ligger i höjdled utan justering. */
export function tryckLage(p: Pick<ClubProduct, "kind" | "spec">): { justering: Justering | null; startY: number } | null {
  const n = nwgSpec(p);
  if (!n) return null;
  const z = nwgZon(n.nr, n.spec.print.zone);
  return { justering: n.spec.print.justering ?? null, startY: z && nwgOverst(z) ? -1 : 0 };
}

/** Mockupens adress med justeringen (eller utan). */
export function mockupMed(url: string, j: Justering | null): string {
  const u = new URL(url, "http://x");
  if (j) u.searchParams.set("j", justeringParam(j));
  else u.searchParams.delete("j");
  return `${u.pathname}${u.search}`;
}

const cm = (mm: number) => Math.round(mm) / 10;

export type TryckInfo = { mockupUrl: string; breddCm: number; hojdCm: number; franMittenCm: number; franOverkantCm: number; yta: string; problem: string[] };

async function plats(n: Nwg, j: Justering | null) {
  return nwgPlats({ ...n.spec, print: { ...n.spec.print, justering: j ?? undefined } });
}

/**
 * Trycket med justeringen `j` (sparad eller inte): mockupen, måtten som i tryckfilen och det i platsens kontroll som
 * justeringen själv orsakar (det som gäller standardplatsen också står redan i kontrollen av underlaget).
 */
export async function tryckMed(p: ClubProduct, j: Justering | null): Promise<TryckInfo | null> {
  const n = nwgSpec(p);
  if (!n) return null;
  const rensad = rensaJustering(j);
  const [nu, forut] = await Promise.all([plats(n, rensad), rensad ? plats(n, null) : null]);
  return {
    mockupUrl: mockupMed(p.mockupUrl, rensad),
    breddCm: cm(nu.tryck.breddMm),
    hojdCm: cm(nu.tryck.hojdMm),
    franMittenCm: nu.tryck.franMittenCm,
    franOverkantCm: nu.tryck.franOverkantCm,
    yta: nu.tryck.zon.yta,
    problem: forut ? nu.problem.filter((x) => !forut.problem.includes(x)) : [],
  };
}

/**
 * Sparar justeringen (null = tillbaka till standardplatsen). Ett tryck som inte klarar platsens kontroll sparas inte:
 * då kommer felet tillbaka.
 */
export async function sparaJustering(id: string, bolag: Bolag, j: Justering | null): Promise<{ product: ClubProduct } | { fel: string }> {
  const p = await getClubProduct(id, bolag);
  if (!p) return { fel: "Produkten finns inte." };
  const n = nwgSpec(p);
  if (!n) return { fel: "Trycket går bara att justera på New Waves plagg." };
  const rensad = rensaJustering(j);
  const info = await tryckMed(p, rensad);
  if (info?.problem.length) return { fel: info.problem[0] };
  const { justering: _forra, ...print } = n.spec.print;
  void _forra;
  const spec: GarmentSpec = { ...n.spec, print: rensad ? { ...print, justering: rensad } : print };
  const [r] = await query("UPDATE club_products SET spec = $2, mockup_url = $3, updated_at = now() WHERE id = $1 RETURNING id", [id, JSON.stringify(spec), mockupMed(p.mockupUrl, rensad)]);
  if (!r) return { fel: "Produkten finns inte." };
  const ny = await getClubProduct(id, bolag);
  return ny ? { product: ny } : { fel: "Produkten finns inte." };
}
