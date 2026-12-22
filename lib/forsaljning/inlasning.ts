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

async function laggIn(db: Db, bolag: string, inlasning: string, omgang: string, rader: Saljrad[]) {
  for (let i = 0; i < rader.length; i += DEL) {
    const del = rader.slice(i, i + DEL);
    const k = <T>(v: (r: Saljrad) => T) => del.map(v);
    await query(
      `INSERT INTO salj_rader (company_id, inlasning_id, omgang, radnr, dag, ordernr, klubb_text, klubb_nyckel, artikel_text, artikel_nyckel, titel, storlek, farg, antal, belopp, avbruten)
       SELECT $1, $2, $3, * FROM unnest($4::int[], $5::date[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::int[], $15::numeric[], $16::boolean[])`,
      [bolag, inlasning, omgang, k((r) => r.radnr), k((r) => r.dag), k((r) => r.ordernr), k((r) => r.klubb), k((r) => klubbNyckel(r.klubb)), k((r) => r.artikel), k((r) => artikelNyckel(r.artikel)), k((r) => r.titel), k((r) => r.storlek), k((r) => r.farg), k((r) => r.antal), k((r) => r.belopp), k((r) => r.avbruten)],
      db,
    );
  }
}

type Val = { typ: "klubb" | "artikel"; nyckel: string; val: "par" | "egen" | "hoppa"; mal: string | null };

/**
 * Klubben och artikeln för texterna i raderna som `villkor` väljer (SQL om `s`, med parametrarna från $2). Alla
 * bolagets rader med samma text får samma svar, också äldre: annars skulle en klubb eller artikel som lagts till
 * efteråt ge samma rad två nycklar. Svarar med omgångarna där något ändrades, vars nycklar ska räknas om.
 */
async function paraRader(db: Db, bolag: string, villkor: string, param: unknown[]): Promise<string[]> {
  const [klubbar, artiklar, val] = await Promise.all([
    query<{ nyckel: string; text: string }>(`SELECT klubb_nyckel AS nyckel, min(klubb_text) AS text FROM salj_rader s WHERE company_id = $1 AND ${villkor} GROUP BY 1`, [bolag, ...param], db),
    query<{ nyckel: string; text: string; titel: string }>(`SELECT artikel_nyckel AS nyckel, min(artikel_text) AS text, min(titel) AS titel FROM salj_rader s WHERE company_id = $1 AND ${villkor} GROUP BY 1`, [bolag, ...param], db),
    query<Val>("SELECT typ, nyckel, val, mal FROM salj_par WHERE company_id = $1", [bolag], db),
  ]);
  const rattat = new Map(val.map((v) => [`${v.typ}|${v.nyckel}`, v]));
  const [kandidater, register] = [perNyckel(await klubbkandidater(bolag, db)), await artikelregister(bolag, db)];
  const k = klubbar.map((r) => {
    const v = rattat.get(`klubb|${r.nyckel}`);
    return { nyckel: r.nyckel, id: v ? (v.val === "par" ? v.mal : null) : (hittaKlubb(kandidater, r.text)?.id ?? null), hoppa: v?.val === "hoppa" };
  });
  const a = artiklar.map((r) => {
    const v = rattat.get(`artikel|${r.nyckel}`);
    const mal = v ? (v.val === "par" ? (register.perSku.get(artikelNyckel(v.mal ?? "")) ?? null) : null) : hittaArtikel(register, r.text, r.titel);
    return { nyckel: r.nyckel, sku: mal?.sku ?? null, namn: mal?.namn ?? null, hoppa: v?.val === "hoppa" };
  });
  const andrade = await query<{ omgang: string }>(
    `WITH u AS (UPDATE salj_rader s SET club_id = k.id, sku = a.sku, artikel_namn = a.namn, hoppad = k.hoppa OR a.hoppa
     FROM unnest($2::text[], $3::text[], $4::boolean[]) AS k(nyckel, id, hoppa), unnest($5::text[], $6::text[], $7::text[], $8::boolean[]) AS a(nyckel, sku, namn, hoppa)
     WHERE s.company_id = $1 AND k.nyckel = s.klubb_nyckel AND a.nyckel = s.artikel_nyckel
       AND (s.club_id IS DISTINCT FROM k.id OR s.sku IS DISTINCT FROM a.sku OR s.artikel_namn IS DISTINCT FROM a.namn OR s.hoppad <> (k.hoppa OR a.hoppa))
       RETURNING s.omgang) SELECT DISTINCT omgang FROM u`,
    [bolag, k.map((x) => x.nyckel), k.map((x) => x.id), k.map((x) => x.hoppa), a.map((x) => x.nyckel), a.map((x) => x.sku), a.map((x) => x.namn), a.map((x) => x.hoppa)],
    db,
  );
  return andrade.map((r) => r.omgang);
}

const unika = (...l: string[][]) => [...new Set(l.flat())];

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
/** Den senaste raden före den här med samma nyckel. */
const FORE = "LEFT JOIN LATERAL (SELECT f.*, i.kalla_id FROM salj_rader f JOIN salj_inlasningar i ON i.id = f.inlasning_id WHERE f.company_id = s.company_id AND f.nyckel = s.nyckel AND f.id < s.id ORDER BY f.id DESC LIMIT 1) f ON true";

async function resultatet(db: Db, bolag: string, omgang: string, avvisade: number): Promise<Resultat> {
  const [r] = await query<Omit<Resultat, "avvisade" | "utanKlubb" | "utanArtikel" | "belopp"> & { utan_klubb: number; utan_artikel: number; belopp: number | null }>(
    `SELECT count(*)::int AS rader, (count(*) FILTER (WHERE f.id IS NULL))::int AS nya, (count(*) FILTER (WHERE f.id IS NOT NULL AND NOT (${SAMMA})))::int AS uppdaterade, (count(*) FILTER (WHERE f.id IS NOT NULL AND ${SAMMA}))::int AS oforandrade,
       (count(*) FILTER (WHERE s.club_id IS NOT NULL AND ${REDAN_I_NEXT_WAVE}))::int AS redan,
       (count(*) FILTER (WHERE s.club_id IS NULL AND NOT s.hoppad))::int AS utan_klubb,
       (count(*) FILTER (WHERE s.sku IS NULL AND NOT s.hoppad AND NOT EXISTS (SELECT 1 FROM salj_par p WHERE p.company_id = s.company_id AND p.typ = 'artikel' AND p.nyckel = s.artikel_nyckel)))::int AS utan_artikel,
       min(s.dag)::text AS fran, max(s.dag)::text AS till, (sum(s.belopp) FILTER (WHERE NOT s.avbruten))::float8 AS belopp
     FROM salj_rader s ${FORE} WHERE s.company_id = $1 AND s.omgang = $2`,
    [bolag, omgang],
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
      await laggIn(db, bolag, id, id, rader);
      await query("ANALYZE salj_rader", [], db);
      await raknaNycklar(db, bolag, unika([id], await paraRader(db, bolag, "s.omgang = $2", [id])));
      const resultat = await resultatet(db, bolag, id, fel.length);
      if (prov) throw new Prov(resultat);
      await query("UPDATE salj_inlasningar SET resultat = $2 WHERE id = $1", [id, JSON.stringify(resultat)], db);
      return { id, resultat };
    });
  } catch (e) {
    if (e instanceof Prov) return { id: null, resultat: e.resultat };
    throw e;
  }
}

/**
 * Tar emot rader från ett anslutet system. Alla anrop samma dygn hör till en inläsning, så att listan går att läsa och
 * ett dygn går att ångra. Rader som redan kommit från samma system, likadana, sparas inte igen.
 */
export async function lasInAnrop(kalla: { id: string; companyId: string; namn: string }, rader: Saljrad[], avvisade: number): Promise<Resultat> {
  const bolag = kalla.companyId;
  return tx(async (db) => {
    await las(db, bolag);
    const [i] = await query<{ id: string }>(
      `INSERT INTO salj_inlasningar (id, company_id, kalla_id, namn, dag) VALUES ($1, $2, $3, $4, (now() AT TIME ZONE 'Europe/Stockholm')::date)
       ON CONFLICT (kalla_id, dag) WHERE kalla_id IS NOT NULL AND angrad_at IS NULL DO UPDATE SET updated_at = now() RETURNING id`,
      [newId("inl"), bolag, kalla.id, kalla.namn],
      db,
    );
    const omgang = newId("omg");
    await laggIn(db, bolag, i.id, omgang, rader);
    await raknaNycklar(db, bolag, unika([omgang], await paraRader(db, bolag, "s.omgang = $2", [omgang])));
    const r = await resultatet(db, bolag, omgang, avvisade);
    // Samma system har skickat samma rad igen: den gamla räcker.
    const bort = await query<{ nyckel: string }>(`DELETE FROM salj_rader WHERE id IN (SELECT s.id FROM salj_rader s ${FORE} WHERE s.company_id = $1 AND s.omgang = $2 AND f.kalla_id = $3 AND ${SAMMA}) RETURNING nyckel`, [bolag, omgang, kalla.id], db);
    await valjGallande(db, bolag, bort.map((b) => b.nyckel));
    // Dygnets summa: det som lagts till av varje anrop, och perioden för allt.
    await query(
      `UPDATE salj_inlasningar SET updated_at = now(), resultat = jsonb_build_object(
         'rader', coalesce((resultat->>'rader')::int, 0) + $2::int, 'nya', coalesce((resultat->>'nya')::int, 0) + $3::int, 'uppdaterade', coalesce((resultat->>'uppdaterade')::int, 0) + $4::int,
         'oforandrade', coalesce((resultat->>'oforandrade')::int, 0) + $5::int, 'redan', coalesce((resultat->>'redan')::int, 0) + $6::int, 'avvisade', coalesce((resultat->>'avvisade')::int, 0) + $7::int,
         'utanKlubb', coalesce((resultat->>'utanKlubb')::int, 0) + $8::int, 'utanArtikel', coalesce((resultat->>'utanArtikel')::int, 0) + $9::int,
         'fran', least(resultat->>'fran', $10::text), 'till', greatest(resultat->>'till', $11::text), 'belopp', coalesce((resultat->>'belopp')::float8, 0) + $12::float8) WHERE id = $1`,
      [i.id, r.rader, r.nya, r.uppdaterade, r.oforandrade, r.redan, r.avvisade, r.utanKlubb, r.utanArtikel, r.fran, r.till, r.belopp],
      db,
    );
    await query("UPDATE salj_kallor SET senast_at = now() WHERE id = $1", [kalla.id], db);
    return r;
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
    await raknaNycklar(db, bolag, await paraRader(db, bolag, `s.${kol} = $2`, [nyckel]));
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
    await raknaNycklar(db, bolag, await paraRader(db, bolag, VILLKOR, []));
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
