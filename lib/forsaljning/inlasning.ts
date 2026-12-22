import { type Db, newId, query, tx } from "@/lib/poc/db";
import { artikelregister, hittaArtikel, hittaKlubb, klubbkandidater, perNyckel } from "./para";
import { REDAN_I_NEXT_WAVE } from "./rader";
import { artikelNyckel, type Beloppsval, type Falt, klubbNyckel, type Radfel, type Saljrad } from "./tolka";

/**
 * Inläsningen av försäljning, från en fil eller ett anslutet system (krav U2 13.3, 13.6). Samma väg för båda.
 *
 * En rad räknas aldrig två gånger. Varje rad får en nyckel av det som säger vilken rad det är: ordernumret, dagen,
 * klubben, artikeln och storleken, eller utan ordernummer dagen, klubben, artikeln, storleken, antalet och beloppet.
 * Finns samma nyckel redan gäller den senast inlästa raden, så att en rättad fil ersätter den gamla. Två likadana
 * rader i samma fil är två rader: de skiljs åt av sin plats bland de lika. Läses samma fil in en gång till blir alltså
 * inget nytt, och står ordern redan i Next Wave räknas den inte heller (lib/forsaljning/rader.ts).
 *
 * Paras en klubb eller artikel ihop på ett annat sätt, eller ångras en inläsning, räknas nycklarna om, och en rad som
 * ersatts gäller igen. Ett lås per bolag gör att två inläsningar inte går samtidigt.
 */

export type Resultat = {
  rader: number;
  nya: number;
  uppdaterade: number;
  oforandrade: number;
  /** Rader som inte räknas för att ordern redan finns i Next Wave. */
  redan: number;
  avvisade: number;
  /** Rader ett anslutet system tagit bort ur en order genom att skicka den på nytt utan dem. */
  borttagna?: number;
  utanKlubb: number;
  utanArtikel: number;
  fran: string | null;
  till: string | null;
  belopp: number;
};

const las = (db: Db, bolag: string) => query("SELECT pg_advisory_xact_lock(hashtextextended('salj:' || $1, 0))", [bolag], db);
const DEL = 5000;
/** Så många rader med fel sparas och visas. Antalet är alltid hela. */
export const MAX_FEL = 500;

type Val = { typ: "klubb" | "artikel"; nyckel: string; val: "par" | "egen" | "hoppa"; mal: string | null };
type Text = { nyckel: string; text: string; titel: string };
/** Vad klubbnamnen och artiklarna i raderna betyder. */
type Tolkning = { klubb: Map<string, { id: string | null; hoppa: boolean }>; artikel: Map<string, { sku: string | null; namn: string | null; hoppa: boolean }> };

async function tolkning(db: Db, bolag: string, klubbar: Text[], artiklar: Text[]): Promise<Tolkning> {
  const val = await query<Val>("SELECT typ, nyckel, val, mal FROM salj_par WHERE company_id = $1", [bolag], db);
  const rattat = new Map(val.map((v) => [`${v.typ}|${v.nyckel}`, v]));
  const kandidater = perNyckel(await klubbkandidater(bolag, db));
  const register = await artikelregister(bolag, db);
  return {
    klubb: new Map(
      klubbar.map((r) => {
        const v = rattat.get(`klubb|${r.nyckel}`);
        return [r.nyckel, { id: v ? (v.val === "par" ? v.mal : null) : (hittaKlubb(kandidater, r.text)?.id ?? null), hoppa: v?.val === "hoppa" }];
      }),
    ),
    artikel: new Map(
      artiklar.map((r) => {
        const v = rattat.get(`artikel|${r.nyckel}`);
        const mal = v ? (v.val === "par" ? (register.perSku.get(artikelNyckel(v.mal ?? "")) ?? null) : null) : hittaArtikel(register, r.text, r.titel);
        return [r.nyckel, { sku: mal?.sku ?? null, namn: mal?.namn ?? null, hoppa: v?.val === "hoppa" }];
      }),
    ),
  };
}

/**
 * Ger bolagets redan inlästa rader samma klubb och artikel som tolkningen säger. Alla rader med samma text får samma
 * svar, också äldre: annars skulle en klubb eller artikel som lagts till efteråt ge samma rad två nycklar. Svarar med
 * omgångarna där något ändrades, vars nycklar ska räknas om. Utan `artikel` ändras bara klubben, och tvärtom.
 */
async function paraRader(db: Db, bolag: string, t: Tolkning): Promise<string[]> {
  const [k, a] = [[...t.klubb], [...t.artikel]];
  const andrade = await query<{ omgang: string }>(
    `WITH u AS (UPDATE salj_rader s SET club_id = x.club_id, sku = x.sku, artikel_namn = x.namn, hoppad = x.hoppad FROM (
       SELECT r.id, CASE WHEN k.nyckel IS NULL THEN r.club_id ELSE k.id END AS club_id, CASE WHEN a.nyckel IS NULL THEN r.sku ELSE a.sku END AS sku, CASE WHEN a.nyckel IS NULL THEN r.artikel_namn ELSE a.namn END AS namn,
         coalesce(k.hoppa, EXISTS (SELECT 1 FROM salj_par p WHERE p.company_id = $1 AND p.typ = 'klubb' AND p.nyckel = r.klubb_nyckel AND p.val = 'hoppa'))
           OR coalesce(a.hoppa, EXISTS (SELECT 1 FROM salj_par p WHERE p.company_id = $1 AND p.typ = 'artikel' AND p.nyckel = r.artikel_nyckel AND p.val = 'hoppa')) AS hoppad
       FROM salj_rader r LEFT JOIN unnest($2::text[], $3::text[], $4::boolean[]) AS k(nyckel, id, hoppa) ON k.nyckel = r.klubb_nyckel
         LEFT JOIN unnest($5::text[], $6::text[], $7::text[], $8::boolean[]) AS a(nyckel, sku, namn, hoppa) ON a.nyckel = r.artikel_nyckel
       WHERE r.company_id = $1 AND (k.nyckel IS NOT NULL OR a.nyckel IS NOT NULL)) x
     WHERE s.id = x.id AND (s.club_id IS DISTINCT FROM x.club_id OR s.sku IS DISTINCT FROM x.sku OR s.artikel_namn IS DISTINCT FROM x.namn OR s.hoppad <> x.hoppad)
     RETURNING s.omgang) SELECT DISTINCT omgang FROM u`,
    [bolag, k.map(([n]) => n), k.map(([, x]) => x.id), k.map(([, x]) => x.hoppa), a.map(([n]) => n), a.map(([, x]) => x.sku), a.map(([, x]) => x.namn), a.map(([, x]) => x.hoppa)],
    db,
  );
  return andrade.map((r) => r.omgang);
}

/** Texterna i de inlästa raderna som `villkor` väljer (SQL om `s`, med parametrarna från $2). */
const texterna = (db: Db, bolag: string, vad: "klubb" | "artikel", villkor: string, param: unknown[] = []) =>
  query<Text>(`SELECT ${vad}_nyckel AS nyckel, min(${vad}_text) AS text, min(titel) AS titel FROM salj_rader s WHERE company_id = $1 AND ${villkor} GROUP BY 1`, [bolag, ...param], db);

/** Det som säger vilken rad det är. `chr(31)` skiljer delarna åt, så att "1" + "23" aldrig blir "12" + "3". */
const BAS = `md5(concat_ws(chr(31),
  coalesce('o:' || s.ordernr, 'x'), s.dag::text, coalesce('k:' || s.club_id, 't:' || s.klubb_nyckel), coalesce('s:' || s.sku, 't:' || s.artikel_nyckel), lower(coalesce(s.storlek, '')),
  CASE WHEN s.ordernr IS NULL THEN s.antal::text || '/' || coalesce(s.belopp::text, '-') ELSE sign(s.antal)::text END))`;

/** Vilka rader som gäller bland dem med de här nycklarna: den senast inlästa per nyckel. */
async function valjGallande(db: Db, bolag: string, nycklar: string[]) {
  if (!nycklar.length) return;
  await query("UPDATE salj_rader SET aktiv = false WHERE company_id = $1 AND nyckel = ANY($2::text[]) AND aktiv", [bolag, nycklar], db);
  await query("UPDATE salj_rader SET aktiv = true WHERE id IN (SELECT max(id) FROM salj_rader WHERE company_id = $1 AND nyckel = ANY($2::text[]) GROUP BY nyckel)", [bolag, nycklar], db);
}

/** Räknar om nycklarna för alla rader i omgångarna, och vilka som gäller. */
async function raknaNycklar(db: Db, bolag: string, omgangar: string[]): Promise<void> {
  if (!omgangar.length) return;
  const gamla = await query<{ nyckel: string }>("SELECT DISTINCT nyckel FROM salj_rader WHERE company_id = $1 AND omgang = ANY($2::text[]) AND nyckel <> ''", [bolag, omgangar], db);
  // Raderna ur spel medan nycklarna byts: indexet tillåter bara en gällande rad per nyckel.
  await query("UPDATE salj_rader SET aktiv = false WHERE company_id = $1 AND omgang = ANY($2::text[]) AND aktiv", [bolag, omgangar], db);
  await query(
    `UPDATE salj_rader r SET nyckel = x.ny FROM (
       SELECT id, bas || ':' || row_number() OVER (PARTITION BY omgang, bas ORDER BY radnr, id) AS ny FROM (SELECT s.id, s.omgang, s.radnr, ${BAS} AS bas FROM salj_rader s WHERE s.company_id = $1 AND s.omgang = ANY($2::text[])) b) x
     WHERE r.id = x.id AND r.nyckel <> x.ny`,
    [bolag, omgangar],
    db,
  );
  const nya = await query<{ nyckel: string }>("SELECT DISTINCT nyckel FROM salj_rader WHERE company_id = $1 AND omgang = ANY($2::text[])", [bolag, omgangar], db);
  await valjGallande(db, bolag, [...new Set([...gamla, ...nya].map((r) => r.nyckel))]);
}

const SAMMA = "f.antal = s.antal AND f.belopp IS NOT DISTINCT FROM s.belopp AND f.avbruten = s.avbruten AND f.farg IS NOT DISTINCT FROM s.farg";
/** Raden som gäller nu för samma nyckel. Indexet ger högst en. */
const FORE = "LEFT JOIN salj_rader f ON f.company_id = s.company_id AND f.nyckel = s.nyckel AND f.aktiv";
const KOLUMNER = "company_id, radnr, dag, ordernr, klubb_text, klubb_nyckel, artikel_text, artikel_nyckel, titel, storlek, farg, antal, belopp, avbruten, club_id, sku, artikel_namn, hoppad, nyckel";

/**
 * Raderna i en egen tabell som bara finns i den här transaktionen, tolkade och med sina nycklar. Allt som går att räkna
 * görs där, och de skrivs sedan en gång bland de andra: en fil med hundratusen rader ska ta sekunder.
 */
async function forbered(db: Db, bolag: string, rader: Saljrad[]): Promise<void> {
  const texter = { klubb: new Map<string, Text>(), artikel: new Map<string, Text>() };
  const lagg = (m: Map<string, Text>, nyckel: string, text: string, titel: string) => {
    const t = m.get(nyckel);
    if (!t) m.set(nyckel, { nyckel, text, titel });
    else if (titel < t.titel) t.titel = titel;
  };
  const med = rader.map((r) => ({ ...r, k: klubbNyckel(r.klubb), a: artikelNyckel(r.artikel) }));
  for (const r of med) lagg(texter.klubb, r.k, r.klubb, ""), lagg(texter.artikel, r.a, r.artikel, r.titel);
  const t = await tolkning(db, bolag, [...texter.klubb.values()], [...texter.artikel.values()]);
  await raknaNycklar(db, bolag, await paraRader(db, bolag, t));

  await query(`CREATE TEMP TABLE salj_ny ON COMMIT DROP AS SELECT id, ${KOLUMNER} FROM salj_rader WITH NO DATA`, [], db);
  for (let i = 0; i < med.length; i += DEL) {
    const del = med.slice(i, i + DEL);
    const v = <T>(f: (r: (typeof med)[number]) => T) => del.map(f);
    await query(
      `INSERT INTO salj_ny (company_id, id, radnr, dag, ordernr, klubb_text, klubb_nyckel, artikel_text, artikel_nyckel, titel, storlek, farg, antal, belopp, avbruten, club_id, sku, artikel_namn, hoppad)
       SELECT $1, * FROM unnest($2::bigint[], $3::int[], $4::date[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[], $12::text[], $13::int[], $14::numeric[], $15::boolean[], $16::text[], $17::text[], $18::text[], $19::boolean[])`,
      [
        bolag,
        del.map((_, j) => i + j),
        v((r) => r.radnr),
        v((r) => r.dag),
        v((r) => r.ordernr),
        v((r) => r.klubb),
        v((r) => r.k),
        v((r) => r.artikel),
        v((r) => r.a),
        v((r) => r.titel),
        v((r) => r.storlek),
        v((r) => r.farg),
        v((r) => r.antal),
        v((r) => r.belopp),
        v((r) => r.avbruten),
        v((r) => t.klubb.get(r.k)!.id),
        v((r) => t.artikel.get(r.a)!.sku),
        v((r) => t.artikel.get(r.a)!.namn),
        v((r) => t.klubb.get(r.k)!.hoppa || t.artikel.get(r.a)!.hoppa),
      ],
      db,
    );
  }
  await query(`UPDATE salj_ny n SET nyckel = x.ny FROM (SELECT id, bas || ':' || row_number() OVER (PARTITION BY bas ORDER BY radnr, id) AS ny FROM (SELECT s.id, s.radnr, ${BAS} AS bas FROM salj_ny s) b) x WHERE n.id = x.id`, [], db);
  await query("ANALYZE salj_ny", [], db);
}

/** Skriver de förberedda raderna. De är senast inlästa, så de gäller i stället för de äldre med samma nyckel. */
async function skriv(db: Db, inlasning: string, omgang: string) {
  await query("UPDATE salj_rader r SET aktiv = false FROM salj_ny s WHERE r.company_id = s.company_id AND r.nyckel = s.nyckel AND r.aktiv", [], db);
  await query(`INSERT INTO salj_rader (inlasning_id, omgang, aktiv, ${KOLUMNER}) SELECT $1, $2, true, ${KOLUMNER} FROM salj_ny ORDER BY id`, [inlasning, omgang], db);
}

/** Vad de förberedda raderna ger, mot det som redan gäller. */
async function resultatet(db: Db, avvisade: number): Promise<Resultat> {
  const [r] = await query<Omit<Resultat, "avvisade" | "utanKlubb" | "utanArtikel" | "belopp"> & { utan_klubb: number; utan_artikel: number; belopp: number | null }>(
    `SELECT count(*)::int AS rader, (count(*) FILTER (WHERE f.id IS NULL))::int AS nya, (count(*) FILTER (WHERE f.id IS NOT NULL AND NOT (${SAMMA})))::int AS uppdaterade, (count(*) FILTER (WHERE f.id IS NOT NULL AND ${SAMMA}))::int AS oforandrade,
       (count(*) FILTER (WHERE s.club_id IS NOT NULL AND ${REDAN_I_NEXT_WAVE}))::int AS redan,
       (count(*) FILTER (WHERE s.club_id IS NULL AND NOT s.hoppad))::int AS utan_klubb,
       (count(*) FILTER (WHERE s.sku IS NULL AND NOT s.hoppad AND NOT EXISTS (SELECT 1 FROM salj_par p WHERE p.company_id = s.company_id AND p.typ = 'artikel' AND p.nyckel = s.artikel_nyckel)))::int AS utan_artikel,
       min(s.dag)::text AS fran, max(s.dag)::text AS till, (sum(s.belopp) FILTER (WHERE NOT s.avbruten))::float8 AS belopp
     FROM salj_ny s ${FORE}`,
    [],
    db,
  );
  return { rader: r.rader, nya: r.nya, uppdaterade: r.uppdaterade, oforandrade: r.oforandrade, redan: r.redan, avvisade, utanKlubb: r.utan_klubb, utanArtikel: r.utan_artikel, fran: r.fran, till: r.till, belopp: Math.round((r.belopp ?? 0) * 100) / 100 };
}

class Prov extends Error {
  constructor(public resultat: Resultat) {
    super("prov");
  }
}

export type Fil = { namn: string; rubriker?: string[]; kolumner?: Partial<Record<Falt, number>>; belopp?: Beloppsval; av: string | null };

/** Läser in en fils rader. Med `prov` görs allt utom att spara: svaret är exakt vad inläsningen skulle ge. */
export async function lasInFil(bolag: string, fil: Fil, rader: Saljrad[], fel: Radfel[], prov: boolean): Promise<{ id: string | null; resultat: Resultat }> {
  try {
    return await tx(async (db) => {
      await las(db, bolag);
      const id = newId("inl");
      await query("INSERT INTO salj_inlasningar (id, company_id, namn, rubriker, kolumner, fel, skapad_av) VALUES ($1, $2, $3, $4, $5, $6, $7)", [id, bolag, fil.namn.slice(0, 200), fil.rubriker ? rubriknyckel(fil.rubriker) : null, JSON.stringify({ kolumner: fil.kolumner ?? {}, belopp: fil.belopp ?? null }), JSON.stringify(fel.slice(0, MAX_FEL)), fil.av], db);
      await forbered(db, bolag, rader);
      const resultat = await resultatet(db, fel.length);
      if (prov) throw new Prov(resultat);
      await skriv(db, id, id);
      await query("UPDATE salj_inlasningar SET resultat = $2 WHERE id = $1", [id, JSON.stringify(resultat)], db);
      return { id, resultat };
    });
  } catch (e) {
    if (e instanceof Prov) return { id: null, resultat: e.resultat };
    throw e;
  }
}

/**
 * Systemet skickar alltid hela ordern (docs/forsaljningsdata.md). En rad som fanns i ordern förut men inte står med nu
 * är borttagen, eller har bytt storlek, artikel eller dag: utan det här skulle den räknas bredvid den nya. Den skrivs
 * som avbruten bland de nya raderna, så att den kommer tillbaka om dygnet ångras. Ordern är numret hos samma klubb,
 * eftersom två klubbars shoppar kan ha samma nummer. Har någon av orderns rader avvisats rörs ordern inte.
 */
async function taBortSaknade(db: Db, kalla: string, ofullstandiga: string[]): Promise<number> {
  const kol = KOLUMNER.split(", ");
  const varde = (k: string) => (k === "avbruten" ? "true" : k === "radnr" ? "(SELECT max(radnr) FROM salj_ny) + x.plats" : `x.${k}`);
  const nya = await query(
    `INSERT INTO salj_ny (id, ${KOLUMNER})
     SELECT (SELECT max(id) FROM salj_ny) + x.plats, ${kol.map(varde).join(", ")} FROM (
       SELECT f.*, (row_number() OVER (ORDER BY f.ordernr, split_part(f.nyckel, ':', 2)::int, f.id))::int AS plats
       FROM salj_rader f JOIN salj_inlasningar i ON i.id = f.inlasning_id AND i.kalla_id = $1
       WHERE f.aktiv AND NOT f.avbruten AND f.ordernr IS NOT NULL AND NOT (f.ordernr = ANY($2::text[]))
         AND EXISTS (SELECT 1 FROM salj_ny n WHERE n.company_id = f.company_id AND n.ordernr = f.ordernr AND (n.klubb_nyckel = f.klubb_nyckel OR n.club_id = f.club_id))
         AND NOT EXISTS (SELECT 1 FROM salj_ny n WHERE n.nyckel = f.nyckel)) x
     RETURNING id`,
    [kalla, ofullstandiga],
    db,
  );
  return nya.length;
}

/** En rad i ett anrop som inte gick att läsa, och ordern den hörde till när den går att utläsa. */
export type Anropsfel = Radfel & { ordernr: string | null };

/**
 * Tar emot rader från ett anslutet system. Alla anrop samma dygn hör till en inläsning, så att listan går att läsa och
 * ett dygn går att ångra. Rader som redan kommit från samma system, likadana, sparas inte igen, och de som inte längre
 * står i ordern räknas inte.
 */
export async function lasInAnrop(kalla: { id: string; companyId: string; namn: string }, rader: Saljrad[], avvisade: Anropsfel[] = []): Promise<Resultat & { borttagna: number }> {
  const bolag = kalla.companyId;
  return tx(async (db) => {
    await las(db, bolag);
    const [i] = await query<{ id: string; fel: Radfel[] }>(
      `INSERT INTO salj_inlasningar (id, company_id, kalla_id, namn, dag) VALUES ($1, $2, $3, $4, (now() AT TIME ZONE 'Europe/Stockholm')::date)
       ON CONFLICT (kalla_id, dag) WHERE kalla_id IS NOT NULL AND angrad_at IS NULL DO UPDATE SET updated_at = now() RETURNING id, fel`,
      [newId("inl"), bolag, kalla.id, kalla.namn],
      db,
    );
    const omgang = newId("omg");
    await forbered(db, bolag, rader);
    const r = await resultatet(db, avvisade.length);
    // En avvisad rad utan ordernummer kan höra till vilken order som helst: då tas inget bort.
    const borttagna = avvisade.some((f) => !f.ordernr) ? 0 : await taBortSaknade(db, kalla.id, avvisade.map((f) => f.ordernr!));
    // Har samma system redan skickat raden, likadan, räcker den som finns.
    await query(`DELETE FROM salj_ny s USING salj_rader f, salj_inlasningar i WHERE f.company_id = s.company_id AND f.nyckel = s.nyckel AND f.aktiv AND i.id = f.inlasning_id AND i.kalla_id = $1 AND ${SAMMA}`, [kalla.id], db);
    await skriv(db, i.id, omgang);
    // Dygnets summa: det som lagts till av varje anrop, och perioden för allt.
    await query(
      `UPDATE salj_inlasningar SET updated_at = now(), resultat = jsonb_build_object(
         'rader', coalesce((resultat->>'rader')::int, 0) + $2::int, 'nya', coalesce((resultat->>'nya')::int, 0) + $3::int, 'uppdaterade', coalesce((resultat->>'uppdaterade')::int, 0) + $4::int,
         'oforandrade', coalesce((resultat->>'oforandrade')::int, 0) + $5::int, 'redan', coalesce((resultat->>'redan')::int, 0) + $6::int, 'avvisade', coalesce((resultat->>'avvisade')::int, 0) + $7::int,
         'utanKlubb', coalesce((resultat->>'utanKlubb')::int, 0) + $8::int, 'utanArtikel', coalesce((resultat->>'utanArtikel')::int, 0) + $9::int,
         'fran', least(resultat->>'fran', $10::text), 'till', greatest(resultat->>'till', $11::text), 'belopp', coalesce((resultat->>'belopp')::float8, 0) + $12::float8, 'borttagna', coalesce((resultat->>'borttagna')::int, 0) + $13::int), fel = $14 WHERE id = $1`,
      [i.id, r.rader, r.nya, r.uppdaterade, r.oforandrade, r.redan, r.avvisade, r.utanKlubb, r.utanArtikel, r.fran, r.till, r.belopp, borttagna, JSON.stringify([...avvisade.map(({ rad, text, ordernr }) => ({ rad, text: ordernr ? `order ${ordernr.slice(0, 40)}, ${text}` : text })), ...(i.fel ?? [])].slice(0, MAX_FEL))],
      db,
    );
    await query("UPDATE salj_kallor SET senast_at = now() WHERE id = $1", [kalla.id], db);
    return { ...r, borttagna };
  });
}

/** Ångrar en inläsning: raderna tas bort, och det de ersatte gäller igen. Inläsningen står kvar i listan som ångrad. */
export async function angraInlasning(bolag: string, id: string, av: string | null): Promise<boolean> {
  return tx(async (db) => {
    await las(db, bolag);
    const [i] = await query("UPDATE salj_inlasningar SET angrad_at = now(), angrad_av = $3 WHERE id = $1 AND company_id = $2 AND angrad_at IS NULL RETURNING id", [id, bolag, av], db);
    if (!i) return false;
    const bort = await query<{ nyckel: string }>("DELETE FROM salj_rader WHERE inlasning_id = $1 AND company_id = $2 RETURNING nyckel", [id, bolag], db);
    await valjGallande(db, bolag, [...new Set(bort.map((b) => b.nyckel))]);
    return true;
  });
}

export class RattaFel extends Error {}

/** Säger vad ett klubbnamn eller en artikel i det inlästa betyder. Gäller alla rader med samma text, nu och framöver. `val` null tar bort valet. */
export async function ratta(bolag: string, typ: "klubb" | "artikel", nyckel: string, val: "par" | "egen" | "hoppa" | null, mal: string | null, av: string | null): Promise<number> {
  return tx(async (db) => {
    await las(db, bolag);
    const kol = typ === "klubb" ? "klubb_nyckel" : "artikel_nyckel";
    const [r] = await query<{ text: string; n: number }>(`SELECT min(${typ === "klubb" ? "klubb_text" : "artikel_text"}) AS text, count(*)::int AS n FROM salj_rader WHERE company_id = $1 AND ${kol} = $2`, [bolag, nyckel], db);
    if (val === null) await query("DELETE FROM salj_par WHERE company_id = $1 AND typ = $2 AND nyckel = $3", [bolag, typ, nyckel], db);
    else {
      if (typ === "klubb" && val === "egen") throw new RattaFel("En klubb måste paras ihop eller hoppas över.");
      if (val === "par") {
        const finns = typ === "klubb" ? (await klubbkandidater(bolag, db)).some((k) => k.id === mal) : (await artikelregister(bolag, db)).perSku.has(artikelNyckel(mal ?? ""));
        if (!finns) throw new RattaFel(typ === "klubb" ? "Klubben finns inte i bolaget." : "Artikeln finns inte.");
      }
      if (!r?.text) throw new RattaFel("Raderna finns inte längre.");
      await query(
        `INSERT INTO salj_par (company_id, typ, nyckel, text, val, mal, satt_av) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, typ, nyckel) DO UPDATE SET val = EXCLUDED.val, mal = EXCLUDED.mal, satt_av = EXCLUDED.satt_av, updated_at = now()`,
        [bolag, typ, nyckel, r.text, val, val === "par" ? mal : null, av],
        db,
      );
    }
    if (!r?.n) return 0;
    const rader = await texterna(db, bolag, typ, `s.${kol} = $2`, [nyckel]);
    await raknaNycklar(db, bolag, await paraRader(db, bolag, await tolkning(db, bolag, typ === "klubb" ? rader : [], typ === "artikel" ? rader : [])));
    return r.n;
  });
}

/** Paras om allt ohopparat: en klubb eller artikel som lagts till efteråt hittar sina rader. Ger antalet rader som fick en klubb eller artikel. */
export async function paraOm(bolag: string): Promise<number> {
  return tx(async (db) => {
    await las(db, bolag);
    const VILLKOR = "(s.club_id IS NULL OR s.sku IS NULL) AND NOT s.hoppad";
    const antal = async () => (await query<{ n: number }>(`SELECT count(*)::int AS n FROM salj_rader s WHERE company_id = $1 AND ${VILLKOR}`, [bolag], db))[0].n;
    const fore = await antal();
    if (!fore) return 0;
    const [klubbar, artiklar] = [await texterna(db, bolag, "klubb", "s.club_id IS NULL AND NOT s.hoppad"), await texterna(db, bolag, "artikel", "s.sku IS NULL AND NOT s.hoppad")];
    await raknaNycklar(db, bolag, await paraRader(db, bolag, await tolkning(db, bolag, klubbar, artiklar)));
    return fore - (await antal());
  });
}

/** Rubrikerna som en text, för att känna igen nästa fil från samma system. */
export const rubriknyckel = (rubriker: string[]) => rubriker.map((r) => r.trim().toLowerCase()).join("|").slice(0, 4000);

/** Kopplingen av kolumnerna från den senaste filen med samma rubriker. */
export async function sparadKoppling(bolag: string, rubriker: string[]): Promise<{ kolumner: Partial<Record<Falt, number>>; belopp: Beloppsval | null } | null> {
  const [r] = await query<{ kolumner: { kolumner: Partial<Record<Falt, number>>; belopp: Beloppsval | null } }>("SELECT kolumner FROM salj_inlasningar WHERE company_id = $1 AND rubriker = $2 AND kalla_id IS NULL ORDER BY created_at DESC LIMIT 1", [bolag, rubriknyckel(rubriker)]);
  return r?.kolumner?.kolumner ? r.kolumner : null;
}
