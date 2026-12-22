import { type Db, query, tx } from "@/lib/poc/db";
import { type Anvandare, anvandare, anvandareMedEpost, logga, medlemskap, normEpost, sattRoll, skapaAnvandare } from "./repo";

/**
 * Den första administratören i ett bolag. `FORSTA_ADMIN` i miljön är en eller flera "e-post:bolag", åtskilda med
 * komma. Adressen får administratörsrollen i bolaget vid sin första inloggning, men bara om bolaget då saknar en aktiv
 * administratör, och bara en gång: har adressen redan fått rollen den här vägen händer ingenting. Därefter bjuder
 * administratören in resten på sidan Användare. Det loggas i händelseloggen (`forsta_admin`).
 */
export type ForstaAdmin = { epost: string; bolag: string };

export function forstaAdminer(varde = process.env.FORSTA_ADMIN): ForstaAdmin[] {
  return (varde ?? "")
    .split(/[,;\n]/)
    .map((d) => /^\s*([^\s:@]+@[^\s:@]+\.[^\s:@]{2,})\s*:\s*([a-z0-9-]+)\s*$/i.exec(d))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ epost: normEpost(m[1]), bolag: m[2].toLowerCase() }));
}

/** Bolagen där adressen blir administratör när den loggar in. */
export async function vantandeBolag(epost: string, db?: Db): Promise<string[]> {
  const adress = normEpost(epost);
  const bolag = [...new Set(forstaAdminer().filter((f) => f.epost === adress).map((f) => f.bolag))];
  if (!bolag.length) return [];
  const rader = await query<{ id: string }>(
    `SELECT c.id FROM companies c WHERE c.id = ANY($1)
       AND NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = c.id AND m.role = 'admin' AND u.status = 'aktiv')
       AND NOT EXISTS (SELECT 1 FROM audit_events a WHERE a.company_id = c.id AND a.action = 'forsta_admin' AND a.detail->>'epost' = $2)
     ORDER BY c.id`,
    [bolag, adress],
    db,
  );
  return rader.map((r) => r.id);
}

/**
 * Användaren som får en inloggningslänk på adressen, eller null: en aktiv användare i något bolag, eller den första
 * administratören – som inte finns än, eller saknar roll, när den ber om sin första länk.
 */
export async function farLank(epost: string): Promise<Anvandare | null> {
  const forsta = (await vantandeBolag(epost)).length > 0;
  const user = (await anvandareMedEpost(epost)) ?? (forsta ? await skapaAnvandare({ email: epost }) : null);
  if (!user || user.status !== "aktiv") return null;
  return forsta || (await medlemskap(user.id)).length ? user : null;
}

/** Ger den inloggade rollen i de bolag som väntar på en första administratör. Ger bolagen. */
export async function geForstaAdmin(userId: string, db?: Db): Promise<string[]> {
  if (!forstaAdminer().length) return [];
  const run = async (d: Db) => {
    const user = await anvandare(userId, d);
    if (!user || user.status !== "aktiv") return [];
    // Låset gör att två adresser som loggar in samtidigt inte båda blir den första.
    await query("SELECT pg_advisory_xact_lock(hashtext('forsta_admin'))", [], d);
    const bolag = await vantandeBolag(user.email, d);
    for (const id of bolag) {
      await sattRoll(user.id, id, "admin", "manuell", d);
      await logga({ userId: user.id, companyId: id, action: "forsta_admin", target: user.id, detail: { epost: normEpost(user.email) } }, d);
    }
    return bolag;
  };
  return db ? run(db) : tx(run);
}
