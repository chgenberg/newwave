import { type Db, newId, query, tx } from "@/lib/poc/db";
import { arKlubbsparr, type Behorighet, behorigheterMed, isRatt, isRoll, justerbara, type Ratt, type RattVal, type Roll, rollensRatt } from "./roller";
import { glomKontolagen } from "./kontoMinne";
import { hash, slump } from "./token";

/**
 * Konton i databasen: användare, medlemskap, sessioner, inloggningslänkar och kopplingen till Microsoft Entra.
 * Ingen Next här (kakor och omdirigeringar ligger i lib/konto/session.ts), så att allt går att prova direkt mot
 * databasen.
 */

export type Bolag = { id: string; name: string };
export type Anvandare = { id: string; email: string; name: string; status: "aktiv" | "avstangd"; lastLoginAt: string | null };
/** `behorigheter`: rollens, med det administratören har ändrat för personen (`member_rights`). */
export type Medlemskap = { companyId: string; companyName: string; role: Roll; source: "manuell" | "entra"; behorigheter: readonly Behorighet[] };
export type Inloggning = {
  user: Anvandare;
  memberships: Medlemskap[];
  /** Bolaget användaren arbetar i just nu, eller null om inget är valt (eller om medlemskapet har tagits bort). */
  company: Bolag | null;
  role: Roll | null;
  /** Vad användaren får göra i bolaget. Tom utan valt bolag. */
  behorigheter: readonly Behorighet[];
  via: string;
  expiresAt: string;
};

/** Sessionens livslängd: en arbetsdag och lite till. */
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
/** Inloggningslänken gäller i 20 minuter och en gång. */
export const LANK_TTL_MS = 20 * 60 * 1000;

export const normEpost = (e: string) => e.trim().toLowerCase();
export const giltigEpost = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim()) && e.length <= 200;

type UserRow = { id: string; email: string; name: string; status: string; last_login_at: Date | null };
const toUser = (r: UserRow): Anvandare => ({ id: r.id, email: r.email, name: r.name, status: r.status === "avstangd" ? "avstangd" : "aktiv", lastLoginAt: r.last_login_at ? r.last_login_at.toISOString() : null });

// ── Bolag ────────────────────────────────────────────────────────────────────

export async function bolagen(db?: Db): Promise<Bolag[]> {
  return query<Bolag>("SELECT id, name FROM companies ORDER BY name", [], db);
}

// ── Användare ────────────────────────────────────────────────────────────────

export async function anvandare(id: string, db?: Db): Promise<Anvandare | null> {
  const [r] = await query<UserRow>("SELECT * FROM users WHERE id = $1", [id], db);
  return r ? toUser(r) : null;
}

export async function anvandareMedEpost(email: string, db?: Db): Promise<Anvandare | null> {
  const [r] = await query<UserRow>("SELECT * FROM users WHERE lower(email) = $1", [normEpost(email)], db);
  return r ? toUser(r) : null;
}

/** Användaren med e-postadressen; skapas om den inte finns. Ett namn skrivs bara över om det tidigare saknades. */
export async function skapaAnvandare(input: { email: string; name?: string }, db?: Db): Promise<Anvandare> {
  const email = normEpost(input.email);
  if (!giltigEpost(email)) throw new Error("Ogiltig e-postadress");
  const [r] = await query<UserRow>(
    `INSERT INTO users (id, email, name) VALUES ($1, $2, $3)
     ON CONFLICT ((lower(email))) DO UPDATE SET name = CASE WHEN users.name = '' THEN EXCLUDED.name ELSE users.name END
     RETURNING *`,
    [newId("usr"), email, (input.name ?? "").trim().slice(0, 120)],
    db,
  );
  return toUser(r);
}

/** Finns det någon med ett personligt konto i något bolag? Först då visar inloggningssidorna vägen dit. */
export async function finnsKonton(db?: Db): Promise<boolean> {
  try {
    return (await query("SELECT 1 FROM memberships LIMIT 1", [], db)).length > 0;
  } catch {
    return false;
  }
}

export async function sattStatus(userId: string, status: "aktiv" | "avstangd", db?: Db) {
  await query("UPDATE users SET status = $2 WHERE id = $1", [userId, status], db);
  if (status === "avstangd") await query("DELETE FROM sessions WHERE user_id = $1", [userId], db);
}

// ── Medlemskap ───────────────────────────────────────────────────────────────

type MemberRow = { company_id: string; company_name: string; role: string; source: string; ratt: RattVal | null };
const toMember = (r: MemberRow): Medlemskap | null =>
  isRoll(r.role) ? { companyId: r.company_id, companyName: r.company_name, role: r.role, source: r.source === "entra" ? "entra" : "manuell", behorigheter: behorigheterMed(r.role, r.ratt ?? {}) } : null;

/** Administratörens val för användaren i bolaget. Bara de som gjordes för rollen användaren har nu. */
const RATT_VAL = "(SELECT jsonb_object_agg(r.ratt, r.pa) FROM member_rights r WHERE r.user_id = m.user_id AND r.company_id = m.company_id AND r.for_roll = m.role) AS ratt";

/** Kontot är inte avstängt i bolaget (lib/konto/avstangdSchema.ts). */
const INTE_AVSTANGD = "NOT EXISTS (SELECT 1 FROM medlem_avstangd x WHERE x.user_id = m.user_id AND x.company_id = m.company_id)";

/** Bolagen användaren arbetar i. Ett bolag där kontot är stängt av räknas inte, utom med `avstangda`. */
export async function medlemskap(userId: string, db?: Db, { avstangda = false }: { avstangda?: boolean } = {}): Promise<Medlemskap[]> {
  const rows = await query<MemberRow>(
    `SELECT m.company_id, c.name AS company_name, m.role, m.source, ${RATT_VAL} FROM memberships m JOIN companies c ON c.id = m.company_id WHERE m.user_id = $1 AND ($2 OR ${INTE_AVSTANGD}) ORDER BY c.name`,
    [userId, avstangda],
    db,
  );
  return rows.map(toMember).filter((m): m is Medlemskap => m !== null);
}

export async function sattRoll(userId: string, companyId: string, role: Roll, source: "manuell" | "entra" = "manuell", db?: Db) {
  if (!isRoll(role)) throw new Error("Okänd roll");
  await query(
    `INSERT INTO memberships (user_id, company_id, role, source) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, company_id) DO UPDATE SET role = EXCLUDED.role, source = EXCLUDED.source`,
    [userId, companyId, role, source],
    db,
  );
}

/** Tar bort användaren ur bolaget med sina klubbar, rättigheter och sitt företag, och loggar ut sessionerna som arbetar i det. */
export async function taBortUrBolag(userId: string, companyId: string, db?: Db) {
  for (const t of ["memberships", "member_rights", "user_clubs", "kund_anvandare", "medlem_avstangd"]) await query(`DELETE FROM ${t} WHERE user_id = $1 AND company_id = $2`, [userId, companyId], db);
  await query("DELETE FROM sessions WHERE user_id = $1 AND company_id = $2", [userId, companyId], db);
}

/**
 * Stänger av kontot i bolaget, eller slår på det igen. Rollen, rättigheterna och klubbarna finns kvar. Sessionerna som
 * arbetar i bolaget slutar gälla direkt; andra bolag påverkas inte. Ger false när inget ändrades.
 */
export async function stangAvKonto(userId: string, companyId: string, av: boolean, vem: string | null, db?: Db): Promise<boolean> {
  const rader = av
    ? await query("INSERT INTO medlem_avstangd (user_id, company_id, avstangd_av) SELECT user_id, company_id, $3 FROM memberships WHERE user_id = $1 AND company_id = $2 ON CONFLICT DO NOTHING RETURNING user_id", [userId, companyId, vem], db)
    : await query("DELETE FROM medlem_avstangd WHERE user_id = $1 AND company_id = $2 RETURNING user_id", [userId, companyId], db);
  if (av) await query("DELETE FROM sessions WHERE user_id = $1 AND company_id = $2", [userId, companyId], db);
  glomKontolagen();
  return rader.length > 0;
}

/**
 * Slår av eller på en rättighet för användaren i bolaget. Är valet detsamma som rollens standard tas raden bort. Ger
 * false när rättigheten inte går att ändra för rollen (administratören, eller redigering för en roll med klubbspärr).
 */
export async function sattRatt(userId: string, companyId: string, ratt: Ratt, pa: boolean, av: string | null, db?: Db): Promise<boolean> {
  const m = (await medlemskap(userId, db, { avstangda: true })).find((x) => x.companyId === companyId);
  if (!m || !isRatt(ratt) || !justerbara(m.role).includes(ratt)) return false;
  if (rollensRatt(m.role, ratt) === pa) await query("DELETE FROM member_rights WHERE user_id = $1 AND company_id = $2 AND ratt = $3", [userId, companyId, ratt], db);
  else
    await query(
      `INSERT INTO member_rights (user_id, company_id, ratt, pa, for_roll, satt_av) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, company_id, ratt) DO UPDATE SET pa = EXCLUDED.pa, for_roll = EXCLUDED.for_roll, satt_av = EXCLUDED.satt_av, updated_at = now()`,
      [userId, companyId, ratt, pa, m.role, av],
      db,
    );
  return true;
}

/** `avstangd`: kontot är stängt av i det här bolaget (`status` gäller hela kontot). */
export type BolagetsAnvandare = Anvandare & { avstangd: boolean; role: Roll; source: "manuell" | "entra"; behorigheter: readonly Behorighet[] };

export async function bolagetsAnvandare(companyId: string, db?: Db): Promise<BolagetsAnvandare[]> {
  const rows = await query<UserRow & { role: string; source: string; ratt: RattVal | null; avstangd: boolean }>(
    `SELECT u.*, m.role, m.source, NOT ${INTE_AVSTANGD} AS avstangd, ${RATT_VAL} FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = $1 ORDER BY lower(u.name), lower(u.email)`,
    [companyId],
    db,
  );
  return rows.filter((r) => isRoll(r.role)).map((r) => ({ ...toUser(r), avstangd: r.avstangd, role: r.role as Roll, source: r.source === "entra" ? "entra" : "manuell", behorigheter: behorigheterMed(r.role as Roll, r.ratt ?? {}) }));
}

// ── Sessioner ────────────────────────────────────────────────────────────────

/** Skapar en session. Ger sessionens id (det som hamnar i kakan) och när den går ut. */
export async function skapaSession(userId: string, via: string, companyId: string | null, ttlMs = SESSION_TTL_MS, db?: Db) {
  const id = slump(32);
  const expiresAt = new Date(Date.now() + ttlMs);
  await query("INSERT INTO sessions (id_hash, user_id, company_id, via, expires_at) VALUES ($1, $2, $3, $4, $5)", [hash(id), userId, companyId, via, expiresAt], db);
  await query("UPDATE users SET last_login_at = now() WHERE id = $1", [userId], db);
  return { id, expiresAt };
}

/**
 * Inloggningen bakom sessionens id, eller null om sessionen inte finns, har gått ut eller användaren är avstängd.
 * Bolaget gäller bara om användaren fortfarande är medlem i det.
 */
export async function inloggning(sessionId: string, db?: Db): Promise<Inloggning | null> {
  const [s] = await query<{ user_id: string; company_id: string | null; via: string; expires_at: Date; last_seen_at: Date }>(
    "SELECT user_id, company_id, via, expires_at, last_seen_at FROM sessions WHERE id_hash = $1 AND expires_at > now()",
    [hash(sessionId)],
    db,
  );
  if (!s) return null;
  const user = await anvandare(s.user_id, db);
  if (!user || user.status !== "aktiv") return null;
  const memberships = await medlemskap(user.id, db);
  const current = memberships.find((m) => m.companyId === s.company_id) ?? null;
  // Senast sedd uppdateras högst en gång i minuten.
  if (Date.now() - s.last_seen_at.getTime() > 60_000) await query("UPDATE sessions SET last_seen_at = now() WHERE id_hash = $1", [hash(sessionId)], db);
  return {
    user,
    memberships,
    company: current ? { id: current.companyId, name: current.companyName } : null,
    role: current?.role ?? null,
    behorigheter: current?.behorigheter ?? [],
    via: s.via,
    expiresAt: s.expires_at.toISOString(),
  };
}

/** Byter bolag i sessionen. Bara till ett bolag användaren är medlem i. */
export async function bytBolag(sessionId: string, companyId: string, db?: Db): Promise<boolean> {
  const rows = await query(
    `UPDATE sessions s SET company_id = $2 FROM memberships m
     WHERE s.id_hash = $1 AND s.expires_at > now() AND m.user_id = s.user_id AND m.company_id = $2 AND ${INTE_AVSTANGD}
     RETURNING s.id_hash`,
    [hash(sessionId), companyId],
    db,
  );
  return rows.length === 1;
}

export async function avslutaSession(sessionId: string, db?: Db) {
  await query("DELETE FROM sessions WHERE id_hash = $1", [hash(sessionId)], db);
}

/** Rensar utgångna sessioner och länkar. */
export async function rensa(db?: Db) {
  await query("DELETE FROM sessions WHERE expires_at < now() - interval '1 day'", [], db);
  await query("DELETE FROM login_links WHERE expires_at < now() - interval '1 day'", [], db);
}

// ── Inloggningslänkar ────────────────────────────────────────────────────────

/** Skapar en engångslänk för användaren. Ger nyckeln som ska stå i länken. */
export async function skapaLank(userId: string, next: string | null, ttlMs = LANK_TTL_MS, db?: Db): Promise<string> {
  const nyckel = slump(32);
  await query("INSERT INTO login_links (token_hash, user_id, next, expires_at) VALUES ($1, $2, $3, $4)", [hash(nyckel), userId, next, new Date(Date.now() + ttlMs)], db);
  return nyckel;
}

/**
 * Vem länken gäller, utan att använda den. Sidan bakom länken visar adressen och en knapp; först knappen loggar in,
 * eftersom e-postfilter (Outlooks länkskydd) öppnar länkar i mejl automatiskt.
 */
export async function lankensAnvandare(nyckel: string, db?: Db): Promise<Anvandare | null> {
  if (!/^[A-Za-z0-9_-]{20,}$/.test(nyckel)) return null;
  const [r] = await query<UserRow>("SELECT u.* FROM login_links l JOIN users u ON u.id = l.user_id WHERE l.token_hash = $1 AND l.used_at IS NULL AND l.expires_at > now()", [hash(nyckel)], db);
  return r ? toUser(r) : null;
}

/** Använder länken, en gång. Ger användaren och sidan att fortsätta till, eller null. */
export async function anvandLank(nyckel: string, db?: Db): Promise<{ userId: string; next: string | null } | null> {
  if (!/^[A-Za-z0-9_-]{20,}$/.test(nyckel)) return null;
  const [r] = await query<{ user_id: string; next: string | null }>(
    "UPDATE login_links SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id, next",
    [hash(nyckel)],
    db,
  );
  return r ? { userId: r.user_id, next: r.next } : null;
}

// ── Microsoft Entra ──────────────────────────────────────────────────────────

export async function anvandareMedIdentitet(issuer: string, subject: string, db?: Db): Promise<Anvandare | null> {
  const [r] = await query<UserRow>("SELECT u.* FROM external_identities e JOIN users u ON u.id = e.user_id WHERE e.issuer = $1 AND e.subject = $2", [issuer, subject], db);
  return r ? toUser(r) : null;
}

export async function kopplaIdentitet(issuer: string, subject: string, userId: string, db?: Db) {
  await query("INSERT INTO external_identities (issuer, subject, user_id) VALUES ($1, $2, $3) ON CONFLICT (issuer, subject) DO UPDATE SET user_id = EXCLUDED.user_id", [issuer, subject, userId], db);
}

export type EntraRoll = { value: string; companyId: string; role: Roll };

export async function entraRoller(db?: Db): Promise<EntraRoll[]> {
  const rows = await query<{ value: string; company_id: string; role: string }>("SELECT value, company_id, role FROM entra_roles ORDER BY company_id, value", [], db);
  return rows.filter((r) => isRoll(r.role)).map((r) => ({ value: r.value, companyId: r.company_id, role: r.role as Roll }));
}

/** Kopplar ett värde från Entra till en roll i bolaget. Ett värde som redan hör till ett annat bolag ändras inte; ger då false. */
export async function sattEntraRoll(value: string, companyId: string, role: Roll, db?: Db): Promise<boolean> {
  if (!isRoll(role)) throw new Error("Okänd roll");
  const rows = await query(
    "INSERT INTO entra_roles (value, company_id, role) VALUES ($1, $2, $3) ON CONFLICT (value) DO UPDATE SET role = EXCLUDED.role WHERE entra_roles.company_id = EXCLUDED.company_id RETURNING value",
    [value.trim(), companyId, role],
    db,
  );
  return rows.length === 1;
}

/** Tar bort kopplingen, bara om den hör till bolaget. */
export async function taBortEntraRoll(value: string, companyId: string, db?: Db) {
  await query("DELETE FROM entra_roles WHERE value = $1 AND company_id = $2", [value, companyId], db);
}

const RANG: Record<Roll, number> = { admin: 7, granskare: 6, designer: 5, saljare: 4, partner: 3, klubb: 2, lasare: 1 };

/**
 * Rollerna ur Entras approller och grupper. En approll som heter `<bolag>.<roll>` (t.ex. `craft.designer`) gäller
 * direkt; annars slås värdet upp i `entra_roles`. Ger flera värden samma bolag gäller den högsta rollen.
 */
export function rollerUrEntra(values: string[], tabell: EntraRoll[], bolag: string[]): Map<string, Roll> {
  const ut = new Map<string, Roll>();
  const ge = (companyId: string, role: Roll) => {
    const nu = ut.get(companyId);
    if (!nu || RANG[role] > RANG[nu]) ut.set(companyId, role);
  };
  for (const v of values) {
    const rad = tabell.find((t) => t.value === v);
    if (rad) {
      ge(rad.companyId, rad.role);
      continue;
    }
    const m = /^([a-z0-9-]+)\.([a-z]+)$/.exec(v);
    if (m && bolag.includes(m[1]) && isRoll(m[2])) ge(m[1], m[2]);
  }
  return ut;
}

/**
 * Ersätter användarens roller från Entra med dem inloggningen ger. Roller som en administratör har gett direkt
 * (`manuell`) lämnas orörda. Ger medlemskapen efteråt.
 */
export async function synkaEntra(userId: string, values: string[], db?: Db): Promise<Medlemskap[]> {
  const run = async (d: Db) => {
    const [tabell, alla] = await Promise.all([entraRoller(d), bolagen(d)]);
    const roller = rollerUrEntra(values, tabell, alla.map((b) => b.id));
    // Också där kontot är stängt av: annars skulle en roll som administratören gett skrivas över med Entras.
    const manuella = new Set((await medlemskap(userId, d, { avstangda: true })).filter((m) => m.source === "manuell").map((m) => m.companyId));
    await query("DELETE FROM memberships WHERE user_id = $1 AND source = 'entra'", [userId], d);
    for (const [companyId, role] of roller) if (!manuella.has(companyId)) await sattRoll(userId, companyId, role, "entra", d);
    return medlemskap(userId, d);
  };
  return db ? run(db) : tx(run);
}

// ── Klubbar per bolag ────────────────────────────────────────────────────────

export async function bolagetsKlubbar(companyId: string, db?: Db): Promise<string[]> {
  return (await query<{ club_id: string }>("SELECT club_id FROM company_clubs WHERE company_id = $1 ORDER BY club_id", [companyId], db)).map((r) => r.club_id);
}

/**
 * Klubbarna bolaget får arbeta med ur `clubIds`. Har bolaget ingen lista gäller alla klubbar – utom dem som ett annat
 * bolag har lagt till i klubbregistret: de är bara dess egna.
 */
export async function tillatnaKlubbar(companyId: string, clubIds: string[], db?: Db): Promise<string[]> {
  const set = new Set(await bolagetsKlubbar(companyId, db));
  const agda = await query<{ club_id: string; company_id: string }>("SELECT club_id, company_id FROM club_registry WHERE company_id IS NOT NULL AND club_id = ANY($1::text[])", [clubIds], db);
  const agare = new Map(agda.map((r) => [r.club_id, r.company_id]));
  return clubIds.filter((c) => (agare.has(c) ? agare.get(c) === companyId : !set.size || set.has(c)));
}

/**
 * Klubbarna användaren når i bolaget (för säljare, partner och klubbanvändare, lib/konto/roller.ts KLUBBSPARR). Hör
 * användaren till ett företag (lib/konto/kund.ts) gäller företagets klubbar, annars användarens egna. Företaget gäller
 * bara med rollen som passar det: en partner som blivit säljare når inte längre partnerns klubbar.
 */
export async function anvandarensKlubbar(userId: string, companyId: string, db?: Db): Promise<string[]> {
  const rader = await query<{ club_id: string }>(
    `WITH f AS (
       SELECT a.kund_id FROM kund_anvandare a JOIN kunder k ON k.id = a.kund_id
       JOIN memberships m ON m.user_id = a.user_id AND m.company_id = a.company_id AND m.role = k.typ
       WHERE a.user_id = $1 AND a.company_id = $2)
     SELECT club_id FROM kund_klubbar WHERE kund_id IN (SELECT kund_id FROM f)
     UNION SELECT club_id FROM user_clubs WHERE user_id = $1 AND company_id = $2 AND NOT EXISTS (SELECT 1 FROM f)
     ORDER BY club_id`,
    [userId, companyId],
    db,
  );
  return rader.map((r) => r.club_id);
}

export async function sattAnvandarensKlubbar(userId: string, companyId: string, clubIds: string[]) {
  await tx(async (d) => {
    await query("DELETE FROM user_clubs WHERE user_id = $1 AND company_id = $2", [userId, companyId], d);
    if (clubIds.length) await query("INSERT INTO user_clubs (user_id, company_id, club_id) SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING", [userId, companyId, [...new Set(clubIds)]], d);
  });
}

/**
 * Klubbarna en användare med en viss roll får arbeta med ur `clubIds`: för säljare, partner och klubbanvändare bara
 * deras egna (en spärr, inte ett filter), för personalen bolagets.
 */
export async function anvandarensTillatna(inne: { userId: string; companyId: string; roll: Roll | null }, clubIds: string[], db?: Db): Promise<string[]> {
  const bolagets = await tillatnaKlubbar(inne.companyId, clubIds, db);
  if (!inne.roll || !arKlubbsparr(inne.roll)) return bolagets;
  const egna = new Set(await anvandarensKlubbar(inne.userId, inne.companyId, db));
  return bolagets.filter((c) => egna.has(c));
}

export async function sattKlubbar(companyId: string, clubIds: string[], db?: Db) {
  const run = async (d: Db) => {
    await query("DELETE FROM company_clubs WHERE company_id = $1", [companyId], d);
    if (clubIds.length) await query("INSERT INTO company_clubs (company_id, club_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING", [companyId, [...new Set(clubIds)]], d);
  };
  return db ? run(db) : tx(run);
}

// ── Händelser ────────────────────────────────────────────────────────────────

export type Handelse = { userId: string | null; companyId: string | null; action: string; target?: string | null; detail?: Record<string, unknown> };

export async function logga(e: Handelse, db?: Db) {
  await query("INSERT INTO audit_events (user_id, company_id, action, target, detail) VALUES ($1, $2, $3, $4, $5)", [e.userId, e.companyId, e.action, e.target ?? null, JSON.stringify(e.detail ?? {})], db);
}

export async function senasteHandelser(companyId: string, limit = 50, db?: Db) {
  return query<{ id: string; at: Date; user_id: string | null; action: string; target: string | null; detail: Record<string, unknown>; email: string | null }>(
    "SELECT a.id, a.at, a.user_id, a.action, a.target, a.detail, u.email FROM audit_events a LEFT JOIN users u ON u.id = a.user_id WHERE a.company_id = $1 ORDER BY a.at DESC LIMIT $2",
    [companyId, limit],
    db,
  );
}
