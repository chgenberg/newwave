import { type Db, newId, query, tx } from "@/lib/poc/db";
import type { Roll } from "./roller";

/**
 * Kunder: en partner eller klubb som företag i ett bolag, med flera användare och sina klubbar. En användare med rollen
 * Partner eller Klubb kan höra till en kund; då gäller kundens klubbar, kundens prislista och kundens ordrar för alla
 * i företaget. Utan kund är allt som förut: användarens egna klubbar och egna ordrar.
 */
export type KundTyp = "partner" | "klubb";
export const KUNDTYP_NAMN: Record<KundTyp, string> = { partner: "Partner", klubb: "Klubb" };
export const isKundTyp = (t: unknown): t is KundTyp => t === "partner" || t === "klubb";
export type Kund = { id: string; typ: KundTyp; namn: string; klubbar: string[]; anvandare: string[] };

type Rad = { id: string; typ: string; namn: string; klubbar: string[] | null; anvandare: string[] | null };
const till = (r: Rad): Kund => ({ id: r.id, typ: isKundTyp(r.typ) ? r.typ : "partner", namn: r.namn, klubbar: r.klubbar ?? [], anvandare: r.anvandare ?? [] });
/** Användaren hör till kunden bara med rollen som passar typen: en partner som blivit säljare har lämnat företaget. */
const MED_ROLL = "JOIN memberships m ON m.user_id = a.user_id AND m.company_id = a.company_id AND m.role = k.typ";
const VALJ = `SELECT k.id, k.typ, k.namn,
  (SELECT array_agg(club_id ORDER BY club_id) FROM kund_klubbar WHERE kund_id = k.id) AS klubbar,
  (SELECT array_agg(a.user_id ORDER BY a.user_id) FROM kund_anvandare a ${MED_ROLL} WHERE a.kund_id = k.id) AS anvandare
  FROM kunder k`;

export async function kunder(companyId: string, db?: Db): Promise<Kund[]> {
  return (await query<Rad>(`${VALJ} WHERE k.company_id = $1 ORDER BY lower(k.namn)`, [companyId], db)).map(till);
}

export async function kund(id: string, companyId: string, db?: Db): Promise<Kund | null> {
  const [r] = await query<Rad>(`${VALJ} WHERE k.id = $1 AND k.company_id = $2`, [id, companyId], db);
  return r ? till(r) : null;
}

/** Företaget användaren hör till i bolaget, eller null. */
export async function anvandarensKund(userId: string, companyId: string, db?: Db): Promise<Kund | null> {
  const [r] = await query<Rad>(`${VALJ} JOIN kund_anvandare a ON a.kund_id = k.id ${MED_ROLL} WHERE a.user_id = $1 AND a.company_id = $2 AND k.company_id = $2`, [userId, companyId], db);
  return r ? till(r) : null;
}

/** Skapar eller ändrar en kund med sina klubbar. Ger null när namnet redan används i bolaget. */
export async function sparaKund(p: { id?: string | null; companyId: string; typ: KundTyp; namn: string; klubbar: string[]; av: string }): Promise<Kund | null> {
  const namn = p.namn.trim().slice(0, 120);
  if (!namn) throw new Error("Kunden saknar namn");
  return tx(async (d) => {
    const [finns] = await query("SELECT id FROM kunder WHERE company_id = $1 AND lower(namn) = lower($2) AND id <> $3", [p.companyId, namn, p.id ?? ""], d);
    if (finns) return null;
    const id = p.id ?? newId("knd");
    if (p.id) {
      const rader = await query("UPDATE kunder SET namn = $3, typ = $4 WHERE id = $1 AND company_id = $2 RETURNING id", [id, p.companyId, namn, p.typ], d);
      if (!rader.length) throw new Error("Kunden finns inte.");
    } else await query("INSERT INTO kunder (id, company_id, typ, namn, created_by) VALUES ($1, $2, $3, $4, $5)", [id, p.companyId, p.typ, namn, p.av], d);
    await query("DELETE FROM kund_klubbar WHERE kund_id = $1", [id], d);
    if (p.klubbar.length) await query("INSERT INTO kund_klubbar (kund_id, club_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING", [id, [...new Set(p.klubbar)]], d);
    return kund(id, p.companyId, d);
  });
}

/** Tar bort kunden. Ordrarna behåller sin kund-id och syns för personalen; användarna är kvar utan företag. */
export async function taBortKund(id: string, companyId: string) {
  await query("DELETE FROM kunder WHERE id = $1 AND company_id = $2", [id, companyId]);
}

/** Vilken roll passar kundens typ? En partner i ett partnerföretag, en klubbanvändare i en klubb. */
export const kundRoll = (typ: KundTyp): Roll => (typ === "partner" ? "partner" : "klubb");

/** Kopplar användaren till en kund i bolaget, eller från alla (`null`). */
export async function sattKund(userId: string, companyId: string, kundId: string | null, db?: Db) {
  if (!kundId) {
    await query("DELETE FROM kund_anvandare WHERE user_id = $1 AND company_id = $2", [userId, companyId], db);
    return;
  }
  if (!(await kund(kundId, companyId, db))) throw new Error("Kunden finns inte.");
  await query("INSERT INTO kund_anvandare (user_id, company_id, kund_id) VALUES ($1, $2, $3) ON CONFLICT (user_id, company_id) DO UPDATE SET kund_id = EXCLUDED.kund_id", [userId, companyId, kundId], db);
}
