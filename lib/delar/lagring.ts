import { type Db, query } from "@/lib/poc/db";
import { type Delar, DelarSchema, rensaDelar } from "./regler";

/** Ändringarna av tryckets delar i databasen (tabellen tryckdelar): den senaste sparningen som inte är ångrad gäller. */

const las = (data: unknown): Delar | null => {
  const p = DelarSchema.safeParse(data);
  return p.success ? rensaDelar(p.data) : null;
};

export type Delarrad = { clubId: string | null; delar: Delar | null };

/** Det som gäller nu: raden för alla klubbar (`clubId` null) och för klubbarna som har en egen. */
export async function gallande(designId: string, db?: Db): Promise<Delarrad[]> {
  const rader = await query<{ club_id: string; data: unknown }>("SELECT DISTINCT ON (club_id) club_id, data FROM tryckdelar WHERE design_id = $1 AND NOT angrad ORDER BY club_id, id DESC", [designId], db);
  // En tom rad för en klubb betyder "som i mallen", null att klubben följer den för alla.
  return rader.flatMap((r) => (r.data === null ? [] : [{ clubId: r.club_id || null, delar: las(r.data) }]));
}

/** Klubbens ändringar av designen: klubbens egna, annars de för alla. */
export async function designensDelar(designId: string): Promise<(clubId: string) => Delar | null> {
  const rader = await gallande(designId);
  const alla = rader.find((r) => !r.clubId)?.delar ?? null;
  const egna = new Map(rader.flatMap((r) => (r.clubId ? [[r.clubId, r.delar] as const] : [])));
  return (clubId) => (egna.has(clubId) ? egna.get(clubId)! : alla);
}

/** Sparar ändringarna för alla klubbar, eller en. Null (bara för en klubb): klubben följer den för alla igen. */
export async function sparaDelar(v: { designId: string; clubId?: string | null; delar: Delar | null; bolag: string; vem: string }): Promise<void> {
  const data = v.delar === null && v.clubId ? null : JSON.stringify(rensaDelar(v.delar) ?? {});
  await query("INSERT INTO tryckdelar (design_id, club_id, company_id, data, av) VALUES ($1, $2, $3, $4, $5)", [v.designId, v.clubId ?? "", v.bolag, data, v.vem]);
}

/** Ångrar den senaste sparningen för alla klubbar, eller för klubben. Sant när det fanns något att ångra. */
export async function angraDelar(designId: string, clubId?: string | null): Promise<boolean> {
  const r = await query("UPDATE tryckdelar SET angrad = true WHERE id = (SELECT max(id) FROM tryckdelar WHERE design_id = $1 AND club_id = $2 AND NOT angrad) RETURNING id", [designId, clubId ?? ""]);
  return r.length > 0;
}

/** Hur många sparningar som går att ångra, för alla klubbar och för klubben. */
export async function gaAttAngra(designId: string, clubId: string): Promise<{ alla: number; klubb: number }> {
  const [r] = await query<{ alla: number; klubb: number }>("SELECT count(*) FILTER (WHERE club_id = '')::int AS alla, count(*) FILTER (WHERE club_id = $2)::int AS klubb FROM tryckdelar WHERE design_id = $1 AND NOT angrad", [designId, clubId]);
  return r;
}

/** En ny version med samma wordmark, eller med en ny fil, får samma ändringar som den förra. */
export const kopieraDelar = (fran: string, till: string, db?: Db) =>
  query(
    `INSERT INTO tryckdelar (design_id, club_id, company_id, data, av)
     SELECT $2, club_id, company_id, data, av FROM (SELECT DISTINCT ON (club_id) * FROM tryckdelar WHERE design_id = $1 AND NOT angrad ORDER BY club_id, id DESC) t WHERE data IS NOT NULL`,
    [fran, till],
    db,
  );
