import { pocCatalog } from "@/lib/poc/catalog";
import { type Db, query } from "@/lib/poc/db";
import { BARA_API_PLAGG, type Flodeslage } from "@/lib/poc/urval";

/**
 * Den stickade halsduken i klubbflödet, per bolag. Av från början: då är flödet exakt som utan den. En administratör
 * slår på den på sidan Bolaget, och den går att välja direkt – utan ny byggning. Byggflaggan
 * `NEXT_PUBLIC_ANDRA_PRODUKTER=1` visar den för alla bolag, som förut.
 *
 * Stängs den av igen skapas inga nya halsdukar. De som redan är publicerade säljs vidare, som när flaggan ändras.
 */

/** Är halsduken påslagen för bolaget på sidan Bolaget? Bara inställningen, utan byggflaggan. */
export async function halsdukenPa(companyId: string, db?: Db): Promise<boolean> {
  const [r] = await query<{ i_flodet: boolean }>("SELECT i_flodet FROM halsduk_val WHERE company_id = $1", [companyId], db);
  return r?.i_flodet === true;
}

/** Bolagets läge i flödet, för `doldIFlodet` och webbläsarens komponenter. Utan bolag gäller bara byggflaggan. */
export async function flodeslage(companyId: string | null | undefined): Promise<Flodeslage> {
  if (!BARA_API_PLAGG) return { halsduk: true };
  if (!companyId) return { halsduk: false };
  // Går läget inte att läsa är halsduken dold, som från början.
  return { halsduk: await halsdukenPa(companyId).catch(() => false) };
}

/** Påslagen är den också valbar: ett äldre avval bland bolagets produkter (lib/bolag/produkter.ts) skulle annars dölja den. */
export async function sattHalsduken(companyId: string, pa: boolean, av: string, db?: Db) {
  if (pa) {
    const skus = pocCatalog().filter((p) => p.kind === "halsduk" && p.source !== "egen").map((p) => p.sku);
    await query("UPDATE bolag_produkter SET valbar = true, satt_av = $3, satt_at = now() WHERE company_id = $1 AND sku = ANY($2) AND NOT valbar", [companyId, skus, av], db);
  }
  await query(
    `INSERT INTO halsduk_val (company_id, i_flodet, satt_av) VALUES ($1, $2, $3)
     ON CONFLICT (company_id) DO UPDATE SET i_flodet = EXCLUDED.i_flodet, satt_av = EXCLUDED.satt_av, satt_at = now()`,
    [companyId, pa, av],
    db,
  );
}
