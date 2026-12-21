import { isNwgBase, nwgNr, nwgOverst, nwgZon } from "@/lib/nwg/bas";
import { nwgPlats } from "@/lib/nwg/filer";
import { type GarmentSpec, readSpec } from "@/lib/poc/build";
import { baseById } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { type Bolag, type ClubProductDraft, getClubProduct } from "@/lib/poc/store";
import type { ClubProduct } from "@/lib/poc/types";
import { type Justering, justeringParam, rensaJustering } from "@/lib/tryck/justering";

/**
 * Justeringen av trycket på en klubbprodukt (krav 3.3): storleken och platsen inom New Waves godkända yta på plagget.
 * Mockupen, tryckfilen, placeringsbilden och underlaget till New Wave följer justeringen (lib/nwg/bas.ts `nwgTryck`).
 * Bara New Waves blankplagg: deras ytor har mått och granskade gränser att hålla sig inom. Justeringen följer med när
 * designen publiceras om och när en ny version ersätter den i shoppen, så länge trycket ligger i samma yta
 * (`medSparadeJusteringar`).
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

/**
 * Utkasten med justeringarna som Craft redan har sparat för samma klubb, artikel och variant: hos designen själv när den
 * publiceras om, eller hos `franDesignId` när en ny version ersätter den. Justeringen följer med när plagget och ytan
 * är desamma och trycket klarar platsens kontroll; annars gäller standardplatsen, och produkten räknas i `tappade`.
 */
export async function medSparadeJusteringar<T extends ClubProductDraft>(utkast: T[], franDesignId?: string): Promise<{ utkast: T[]; tappade: number }> {
  if (!utkast.length) return { utkast, tappade: 0 };
  const rader = await query<{ design_id: string; club_id: string; sku: string; variant: string | null; spec: Record<string, unknown> }>(
    "SELECT design_id, club_id, sku, variant, spec FROM club_products WHERE design_id = ANY($1) AND club_id = ANY($2) AND spec->'print'->'justering' IS NOT NULL",
    [franDesignId ? [franDesignId] : [...new Set(utkast.map((u) => u.designId))], [...new Set(utkast.map((u) => u.clubId))]],
  );
  if (!rader.length) return { utkast, tappade: 0 };
  const nyckel = (design: string, klubb: string, sku: string, variant?: string | null) => [design, klubb, sku, variant ?? ""].join("\n");
  const sparade = new Map(rader.map((r) => [nyckel(r.design_id, r.club_id, r.sku, r.variant), nwgSpec({ kind: "plagg", spec: r.spec })]));
  const ut: T[] = [];
  let tappade = 0;
  for (const u of utkast) {
    const forra = sparade.get(nyckel(franDesignId ?? u.designId, u.clubId, u.sku, u.variant));
    const j = rensaJustering(forra?.spec.print.justering);
    const n = nwgSpec(u);
    if (!forra || !j || !n) {
      ut.push(u);
      continue;
    }
    const samma = forra.nr === n.nr && forra.spec.print.zone === n.spec.print.zone;
    const ryms =
      samma &&
      (await Promise.all([plats(n, j), plats(n, null)]).then(
        ([med, utan]) => med.problem.every((x) => utan.problem.includes(x)),
        () => false,
      ));
    if (!ryms) {
      tappade++;
      ut.push(u);
      continue;
    }
    ut.push({ ...u, mockupUrl: mockupMed(u.mockupUrl, j), spec: { ...n.spec, print: { ...n.spec.print, justering: j } } });
  }
  return { utkast: ut, tappade };
}
