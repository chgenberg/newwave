import { randomBytes } from "node:crypto";
import { registerIndex } from "@/lib/newwave/clubRegistry";
import { readPrefs } from "@/lib/newwave/wordmark/clubPrefs";
import { type Db, query, tx } from "@/lib/poc/db";
import { frysGodkant } from "./marke";
import { GODKANT_JSON, glomProfiler } from "./profil";
import { isLand, isTyp, type Land, type RegKlubb, type RegStatus, STATUSAR, type Typ } from "./typer";

/**
 * Klubbregistret i databasen (schema i ./schema.ts). Synken läser registrets index och lägger in varje klubb med sina
 * grunduppgifter; granskningen, ändringarna och klubbarna som läggs till för hand eller importeras görs här.
 */

export * from "./typer";

const HEX = /^#[0-9a-f]{6}$/i;
const rensaFarger = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && HEX.test(x)).map((x) => x.toUpperCase()).slice(0, 8) : []);
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : undefined);
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function tillKlubb(r: Record<string, unknown>): RegKlubb {
  const farger = rensaFarger(r.colors ?? r.reg_colors);
  return {
    id: String(r.club_id),
    source: r.source as RegKlubb["source"],
    typ: (r.kind as Typ) ?? "klubb",
    namn: text(r.name) ?? text(r.reg_name) ?? String(r.club_id),
    ...(text(r.nickname) ? { smeknamn: text(r.nickname) } : {}),
    ...(text(r.short_name) ? { kortnamn: text(r.short_name) } : {}),
    land: (r.country as Land) ?? "SE",
    ...(text(r.sport) ?? text(r.reg_sport) ? { sport: text(r.sport) ?? text(r.reg_sport) } : {}),
    ...(text(r.city) ?? text(r.reg_municipality) ? { ort: text(r.city) ?? text(r.reg_municipality) } : {}),
    ...(text(r.reg_county) ? { lan: text(r.reg_county) } : {}),
    ...(text(r.website) ?? (text(r.reg_host) ? `https://${text(r.reg_host)}` : undefined) ? { webb: text(r.website) ?? `https://${text(r.reg_host)}` } : {}),
    farger,
    ...(r.fonts ? { typsnitt: r.fonts as RegKlubb["typsnitt"] } : {}),
    harLogga: Boolean(r.har_logga),
    ...(text(r.note) ? { anteckning: text(r.note) } : {}),
    status: r.status as RegStatus,
    ...(r.approved_by ? { godkandAv: String(r.approved_by) } : {}),
    ...(r.approved_at ? { godkandAt: iso(r.approved_at) } : {}),
    uppdateradAt: iso(r.updated_at) ?? "",
  };
}

const KOLUMNER = `club_id, source, reg_name, reg_sport, reg_county, reg_municipality, reg_host, reg_colors, kind, name, nickname, short_name, country, sport, city, website, colors, fonts, note, status, approved_by, approved_at, updated_at, (logo IS NOT NULL) AS har_logga`;

/**
 * Synkar registrets index till databasen när indexet är nytt: nya klubbar läggs in som "ny", grunduppgifterna
 * uppdateras för alla. Granskade uppgifter rörs aldrig. Svarar med antalet klubbar i indexet, eller null utan index.
 */
export async function synkaRegister(opts: { tvinga?: boolean } = {}): Promise<number | null> {
  const index = await registerIndex();
  if (!index) return null;
  const [meta] = await query<{ value: string }>("SELECT value FROM register_meta WHERE key = 'index'");
  if (!opts.tvinga && meta?.value === index.builtAt) return index.items.length;
  await tx(async (db) => {
    for (let i = 0; i < index.items.length; i += 1000) {
      const del = index.items.slice(i, i + 1000);
      await query(
        `INSERT INTO club_registry (club_id, reg_name, reg_sport, reg_county, reg_municipality, reg_host, reg_colors)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::jsonb[])
         ON CONFLICT (club_id) DO UPDATE SET reg_name = EXCLUDED.reg_name, reg_sport = EXCLUDED.reg_sport, reg_county = EXCLUDED.reg_county,
           reg_municipality = EXCLUDED.reg_municipality, reg_host = EXCLUDED.reg_host, reg_colors = EXCLUDED.reg_colors`,
        [
          del.map((c) => c.id),
          del.map((c) => c.name),
          del.map((c) => c.sport || null),
          del.map((c) => c.county || null),
          del.map((c) => c.municipality || null),
          del.map((c) => c.host || null),
          del.map((c) => JSON.stringify(c.colors ?? [])),
        ],
        db,
      );
    }
    await query("INSERT INTO register_meta (key, value) VALUES ('index', $1) ON CONFLICT (key) DO UPDATE SET value = $1, at = now()", [index.builtAt], db);
  });
  return index.items.length;
}

export type RegFilter = { q?: string; typ?: Typ; land?: Land; status?: RegStatus; limit?: number; offset?: number };
export type RegLista = { klubbar: RegKlubb[]; totalt: number; perStatus: Record<RegStatus, number>; perLand: Partial<Record<Land, number>>; perTyp: Partial<Record<Typ, number>> };

const NAMN = "coalesce(name, reg_name, club_id)";

/** Registret med filter. Summorna per läge räknas utan lägesfiltret, så att flikarna visar vad ett klick ger. */
export async function listaRegister(f: RegFilter): Promise<RegLista> {
  const limit = Math.min(Math.max(1, f.limit ?? 50), 500);
  const offset = Math.max(0, f.offset ?? 0);
  const sok = f.q?.trim() ? `%${f.q.trim().toLowerCase()}%` : null;
  const villkor = `($1::text IS NULL OR lower(${NAMN}) LIKE $1 OR lower(coalesce(nickname, '')) LIKE $1 OR lower(coalesce(city, reg_municipality, '')) LIKE $1 OR club_id LIKE $1)
    AND ($2::text IS NULL OR kind = $2) AND ($3::text IS NULL OR country = $3)`;
  const p = [sok, f.typ ?? null, f.land ?? null];
  const [rader, status, land, typ] = await Promise.all([
    query(
      `SELECT ${KOLUMNER}, count(*) OVER () AS totalt FROM club_registry WHERE ${villkor} AND ($4::text IS NULL OR status = $4)
       ORDER BY (status = 'andrad') DESC, (source <> 'register') DESC, lower(${NAMN}) LIMIT ${limit} OFFSET ${offset}`,
      [...p, f.status ?? null],
    ),
    query<{ status: RegStatus; n: string }>(`SELECT status, count(*) AS n FROM club_registry WHERE ${villkor} GROUP BY status`, p),
    query<{ country: Land; n: string }>(`SELECT country, count(*) AS n FROM club_registry WHERE ($1::text IS NULL OR lower(${NAMN}) LIKE $1) GROUP BY country`, [sok]),
    query<{ kind: Typ; n: string }>(`SELECT kind, count(*) AS n FROM club_registry WHERE ($1::text IS NULL OR lower(${NAMN}) LIKE $1) AND ($2::text IS NULL OR country = $2) GROUP BY kind`, [sok, f.land ?? null]),
  ]);
  const perStatus = Object.fromEntries(STATUSAR.map((s) => [s, 0])) as Record<RegStatus, number>;
  for (const r of status) perStatus[r.status] = Number(r.n);
  return {
    klubbar: rader.map(tillKlubb),
    totalt: Number(rader[0]?.totalt ?? 0),
    perStatus,
    perLand: Object.fromEntries(land.map((r) => [r.country, Number(r.n)])),
    perTyp: Object.fromEntries(typ.map((r) => [r.kind, Number(r.n)])),
  };
}

export async function regKlubb(id: string, db?: Db): Promise<RegKlubb | null> {
  const [r] = await query(`SELECT ${KOLUMNER} FROM club_registry WHERE club_id = $1`, [id], db);
  return r ? tillKlubb(r) : null;
}

export async function historik(id: string, limit = 20) {
  return query<{ id: string; action: string; user_id: string | null; changes: Record<string, unknown> | null; at: Date; email: string | null }>(
    "SELECT l.id, l.action, l.user_id, l.changes, l.at, u.email FROM club_registry_log l LEFT JOIN users u ON u.id::text = l.user_id WHERE l.club_id = $1 ORDER BY l.at DESC, l.id DESC LIMIT $2",
    [id, limit],
  );
}

/** Det som går att ändra på en klubb. Tomt fält tar bort ändringen (registrets uppgift gäller igen). */
export type Andring = Partial<{ typ: Typ; namn: string; smeknamn: string; kortnamn: string; land: Land; sport: string; ort: string; webb: string; farger: string[]; typsnitt: { heading?: string; body?: string } | null; anteckning: string }>;

const FALT: Record<keyof Andring, string> = {
  typ: "kind",
  namn: "name",
  smeknamn: "nickname",
  kortnamn: "short_name",
  land: "country",
  sport: "sport",
  ort: "city",
  webb: "website",
  farger: "colors",
  typsnitt: "fonts",
  anteckning: "note",
};

function rensa(a: Andring): Record<string, unknown> {
  const ut: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a) as [keyof Andring, unknown][]) {
    if (v === undefined) continue;
    if (k === "typ") ut.kind = isTyp(v) ? v : "klubb";
    else if (k === "land") ut.country = isLand(v) ? v : "SE";
    else if (k === "farger") ut.colors = rensaFarger(v).length ? JSON.stringify(rensaFarger(v)) : null;
    else if (k === "typsnitt") ut.fonts = v && typeof v === "object" ? JSON.stringify(v) : null;
    else if (k === "webb") ut.website = typeof v === "string" && /^https?:\/\/[^\s"<>]{3,300}$/i.test(v.trim()) ? v.trim() : null;
    else ut[FALT[k]] = typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null;
  }
  return ut;
}

/**
 * Ändrar en klubb. En godkänd klubb blir "andrad" och behöver granskas igen; en ny eller avvisad står kvar som den är.
 * Ändringen loggas med vem som gjorde den.
 */
export async function sparaKlubb(id: string, andring: Andring, anvandare: string): Promise<RegKlubb | null> {
  const ut = rensa(andring);
  const kol = Object.keys(ut);
  if (!kol.length) return regKlubb(id);
  const svar = await tx(async (db) => {
    const [fore] = await query<{ status: RegStatus }>("SELECT status FROM club_registry WHERE club_id = $1 FOR UPDATE", [id], db);
    if (!fore) return null;
    await frysGodkant(id, db);
    const satt = kol.map((k, i) => `${k} = $${i + 2}${["colors", "fonts"].includes(k) ? "::jsonb" : ""}`).join(", ");
    const status = fore.status === "godkand" ? "andrad" : fore.status;
    await query(`UPDATE club_registry SET ${satt}, status = $${kol.length + 2}, updated_by = $${kol.length + 3}, updated_at = now() WHERE club_id = $1`, [id, ...kol.map((k) => ut[k]), status, anvandare], db);
    await query("INSERT INTO club_registry_log (club_id, action, user_id, changes) VALUES ($1, 'andrad', $2, $3)", [id, anvandare, JSON.stringify(andring)], db);
    return regKlubb(id, db);
  });
  glomProfiler();
  return svar;
}

/**
 * Godkänner klubbens uppgifter som de ser ut nu, och märket som hör till dem. Uppgifterna sparas som den godkända
 * profilen (./profil.ts), som gäller för allt som skapas från och med nu. `sedd` är när uppgifterna senast ändrades när
 * granskaren öppnade dem: har någon ändrat dem sedan dess godkänns ingenting.
 */
export async function godkannKlubb(id: string, anvandare: string, sedd?: string): Promise<boolean> {
  // Klubbens egna rättelser i klubbportalen sparas med profilen: det senaste av dem och godkännandet gäller.
  const egna = await readPrefs(id).catch(() => null);
  const vid = egna?.colors || egna?.names ? { ...(egna.colors ? { colors: egna.colors } : {}), ...(egna.names ? { names: egna.names } : {}) } : null;
  const svar = await tx(async (db) => {
    const r = await query<{ mark_hash: string | null }>(
      `UPDATE club_registry SET status = 'godkand', approved_by = $2, approved_at = now(), updated_at = now(),
         approved = ${GODKANT_JSON} || jsonb_build_object('vid', $3::jsonb)
       WHERE club_id = $1 AND ($4::timestamptz IS NULL OR date_trunc('milliseconds', updated_at) = $4) RETURNING mark_hash`,
      [id, anvandare, vid ? JSON.stringify(vid) : null, sedd ?? null],
      db,
    );
    if (!r.length) return false;
    if (r[0].mark_hash) await query("UPDATE club_marks SET approved_by = $3, approved_at = now() WHERE club_id = $1 AND hash = $2", [id, r[0].mark_hash, anvandare], db);
    await query("INSERT INTO club_registry_log (club_id, action, user_id) VALUES ($1, 'godkand', $2)", [id, anvandare], db);
    return true;
  });
  glomProfiler();
  return svar;
}

/** Tar bort ändringarna som väntar på granskning: klubben får tillbaka uppgifterna som godkändes senast. */
export async function angraAndring(id: string, anvandare: string): Promise<boolean> {
  const svar = await tx(async (db) => {
    const r = await query(
      `UPDATE club_registry r SET kind = coalesce(approved->>'typ', kind), name = approved->>'namn', nickname = approved->>'smeknamn', short_name = approved->>'kortnamn',
         country = coalesce(approved->>'land', country), sport = approved->>'sport', city = approved->>'ort',
         colors = nullif(approved->'farger', 'null'::jsonb), fonts = nullif(approved->'typsnitt', 'null'::jsonb), mark_hash = approved->>'marke',
         logo = CASE WHEN mark_hash IS DISTINCT FROM approved->>'marke' THEN (SELECT coalesce(m.png, m.original) FROM club_marks m WHERE m.club_id = r.club_id AND m.hash = r.approved->>'marke') ELSE logo END,
         logo_type = CASE WHEN mark_hash IS DISTINCT FROM approved->>'marke' THEN (SELECT CASE WHEN m.png IS NULL THEN m.original_type ELSE 'image/png' END FROM club_marks m WHERE m.club_id = r.club_id AND m.hash = r.approved->>'marke') ELSE logo_type END,
         status = 'godkand', updated_by = $2, updated_at = now()
       WHERE club_id = $1 AND status = 'andrad' AND approved IS NOT NULL RETURNING club_id`,
      [id, anvandare],
      db,
    );
    if (!r.length) return false;
    await query("INSERT INTO club_registry_log (club_id, action, user_id) VALUES ($1, 'angrad', $2)", [id, anvandare], db);
    return true;
  });
  glomProfiler();
  return svar;
}

/** Avvisar klubben (t.ex. fel märke eller inte en förening), med en anteckning om varför. */
export async function avvisaKlubb(id: string, anvandare: string, skal?: string): Promise<boolean> {
  const svar = await tx(async (db) => {
    const r = await query("UPDATE club_registry SET status = 'avvisad', note = coalesce($3, note), approved_by = NULL, approved_at = NULL, updated_by = $2, updated_at = now() WHERE club_id = $1 RETURNING club_id", [id, anvandare, text(skal) ?? null], db);
    if (!r.length) return false;
    await query("INSERT INTO club_registry_log (club_id, action, user_id, changes) VALUES ($1, 'avvisad', $2, $3)", [id, anvandare, JSON.stringify({ skal: text(skal) ?? null })], db);
    return true;
  });
  glomProfiler();
  return svar;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "klubb";

/** Lägger till en klubb, ett lag, ett förbund eller ett event som inte finns i registrets index. */
export async function laggTillKlubb(ny: Andring & { namn: string }, anvandare: string, source: "manuell" | "import" = "manuell", db?: Db): Promise<RegKlubb> {
  const run = async (d: Db) => {
    const land = isLand(ny.land) ? ny.land : "SE";
    const id = `${land === "SE" ? "" : `${land.toLowerCase()}-`}${slug(ny.namn)}-${randomBytes(3).toString("hex")}`;
    await query("INSERT INTO club_registry (club_id, source, name, updated_by) VALUES ($1, $2, $3, $4)", [id, source, ny.namn.trim().slice(0, 200), anvandare], d);
    const ut = rensa(ny);
    delete ut.name;
    const kol = Object.keys(ut);
    if (kol.length) await query(`UPDATE club_registry SET ${kol.map((k, i) => `${k} = $${i + 2}${["colors", "fonts"].includes(k) ? "::jsonb" : ""}`).join(", ")} WHERE club_id = $1`, [id, ...kol.map((k) => ut[k])], d);
    await query("INSERT INTO club_registry_log (club_id, action, user_id, changes) VALUES ($1, $2, $3, $4)", [id, source === "import" ? "importerad" : "tillagd", anvandare, JSON.stringify(ny)], d);
    return (await regKlubb(id, d))!;
  };
  return db ? run(db) : tx(run);
}

/** Klubbens egna märke, uppladdat för hand (PNG, JPG, WEBP eller SVG). */
export async function sparaLogga(id: string, bytes: Buffer, typ: string, anvandare: string): Promise<boolean> {
  if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(typ) || bytes.length > 4_000_000) return false;
  const svar = await tx(async (db) => {
    await frysGodkant(id, db);
    const r = await query("UPDATE club_registry SET logo = $2, logo_type = $3, mark_hash = NULL, status = CASE WHEN status = 'godkand' THEN 'andrad' ELSE status END, updated_by = $4, updated_at = now() WHERE club_id = $1 RETURNING club_id", [id, bytes, typ, anvandare], db);
    if (!r.length) return false;
    await query("INSERT INTO club_registry_log (club_id, action, user_id) VALUES ($1, 'logga', $2)", [id, anvandare], db);
    return true;
  });
  glomProfiler();
  return svar;
}

export async function logga(id: string): Promise<{ bytes: Buffer; typ: string } | null> {
  const [r] = await query<{ logo: Buffer | null; logo_type: string | null }>("SELECT logo, logo_type FROM club_registry WHERE club_id = $1", [id]);
  return r?.logo && r.logo_type ? { bytes: r.logo, typ: r.logo_type } : null;
}

/**
 * Importerar klubbar ur en CSV (krav 2.2, t.ex. tyska klubbar): rubrikraden namnger kolumnerna namn, typ, smeknamn,
 * land, sport, ort, webb och färger (färgerna som #RRGGBB med mellanslag eller | emellan). Semikolon eller komma som
 * avgränsare. Rader utan namn hoppas över. Allt i en transaktion: ett fel och inget läggs in.
 */
export async function importeraCsv(csv: string, anvandare: string): Promise<{ inlagda: number; hoppade: number }> {
  const rader = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((r) => r.trim());
  if (rader.length < 2) return { inlagda: 0, hoppade: 0 };
  const sep = rader[0].includes(";") ? ";" : ",";
  const delar = (r: string) => r.split(sep).map((x) => x.trim().replace(/^"|"$/g, ""));
  const huvud = delar(rader[0]).map((h) => h.toLowerCase());
  const col = (namn: string) => huvud.indexOf(namn);
  let inlagda = 0;
  let hoppade = 0;
  await tx(async (db) => {
    for (const r of rader.slice(1, 5001)) {
      const v = delar(r);
      const namn = v[col("namn")];
      if (!namn) {
        hoppade++;
        continue;
      }
      const get = (k: string) => (col(k) >= 0 ? v[col(k)] : undefined);
      await laggTillKlubb(
        {
          namn,
          typ: isTyp(get("typ")) ? (get("typ") as Typ) : "klubb",
          smeknamn: get("smeknamn"),
          land: isLand(get("land")?.toUpperCase()) ? (get("land")!.toUpperCase() as Land) : "SE",
          sport: get("sport"),
          ort: get("ort"),
          webb: get("webb"),
          farger: get("färger")?.split(/[\s|]+/).filter(Boolean) ?? get("farger")?.split(/[\s|]+/).filter(Boolean),
        },
        anvandare,
        "import",
        db,
      );
      inlagda++;
    }
  });
  return { inlagda, hoppade };
}
