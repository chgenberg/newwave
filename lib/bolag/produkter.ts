import { andrasEgna } from "@/lib/egna/lager";
import { type Db, query, tx } from "@/lib/poc/db";

/**
 * Produkterna ett bolag kan välja i klubbkollektionen, shopparna och säsongerna. Utan inställning är alla valbara. Ett
 * avval gäller nya produkter: det som redan ligger i klubbarnas shoppar står kvar tills någon tar bort det där. Andra
 * bolags egna produkter (lib/egna) är aldrig valbara.
 */
export async function avvaldaProdukter(companyId: string, db?: Db): Promise<Set<string>> {
  const rader = await query<{ sku: string }>("SELECT sku FROM bolag_produkter WHERE company_id = $1 AND NOT valbar", [companyId], db);
  return new Set([...rader.map((r) => r.sku), ...andrasEgna(companyId)]);
}

/** Artikelnumren bolaget får använda ur `skus`, i samma ordning. */
export async function valbaraProdukter(companyId: string, skus: string[], db?: Db): Promise<string[]> {
  const bort = await avvaldaProdukter(companyId, db);
  return bort.size ? skus.filter((s) => !bort.has(s)) : skus;
}

/** Sätter vilka av `alla` som är valbara; artiklar utanför `alla` rörs inte. */
export async function sattValbara(companyId: string, alla: string[], valbara: string[], av: string): Promise<{ avvalda: number }> {
  const pa = new Set(valbara);
  const skus = [...new Set(alla)];
  await tx(async (db) => {
    await query(
      `INSERT INTO bolag_produkter (company_id, sku, valbar, satt_av) SELECT $1, t.sku, t.valbar, $4 FROM unnest($2::text[], $3::boolean[]) AS t(sku, valbar)
       ON CONFLICT (company_id, sku) DO UPDATE SET valbar = EXCLUDED.valbar, satt_av = EXCLUDED.satt_av, satt_at = now() WHERE bolag_produkter.valbar IS DISTINCT FROM EXCLUDED.valbar`,
      [companyId, skus, skus.map((s) => pa.has(s)), av],
      db,
    );
  });
  return { avvalda: skus.filter((s) => !pa.has(s)).length };
}
