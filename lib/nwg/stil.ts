import { medAi } from "@/lib/ai/logg";
import { logga, NEW_WAVE, SYSTEMET } from "@/lib/handelser/logg";
import JSZip from "jszip";
import { pocClub, readSpec, type GarmentSpec } from "@/lib/poc/build";
import { baseById } from "@/lib/poc/catalog";
import { query, tx } from "@/lib/poc/db";
import { type Bolag, designensBolag, getClubProduct, getDesign, listClubProducts } from "@/lib/poc/store";
import type { ClubProduct } from "@/lib/poc/types";
import { isNwgBase } from "./bas";
import { iSammanhang } from "./anropslogg";
import { MAX_FORSOK, NwgFel, nwgGet, nwgPutStyle, nwgSetActive, type Raknare } from "./client";
import { nwgLage } from "./config";
import { nwgUnderlag, sha256, type NwgUnderlag } from "./filer";
import { granskaZon } from "./granska";
import { kontrolleraData, NWG_BUTIKSNAMN, nwgFelrader, nwgIdn, nwgNekadISvar, nwgReferens, REFERENS, stilData } from "./mappning";
import { pausKvar } from "./paus";
import { nwgPlagg } from "./sortiment";
import { fargtext } from "./tryckfarger";
import { tillval } from "@/lib/koppling/tillval";
import { nwgButiker, nwgButikFor } from "@/lib/koppling/kanaler";
import { larma, larmKlart } from "@/lib/koppling/larm";

/**
 * Stilarna: klubbprodukterna på New Waves blankplagg, förberedda för `PUT /styles/{referens}/{produktnummer}`.
 *
 * Att förbereda en stil är att bygga allt som skulle skickas – tryckfilen, placeringsbilden, produktbilden och
 * JSON:en – och kontrollera det. Resultatet sparas här, med ett fingeravtryck av innehållet. Filerna själva sparas
 * inte: de byggs om ur klubbproduktens specifikation när de behövs.
 *
 * Tabellen är också sanningen om vad som ligger hos New Wave. En avstängd produkt syns inte i New Waves katalog,
 * inte heller för oss, och det finns inget sätt att radera: en rad som en gång laddats upp tas aldrig bort.
 *
 * Det som skickas till New Wave – kontroll (`dryRun`, inget sparas där), uppladdning, avstängning och påslagning –
 * begärs uttryckligen för en kollektion eller en produkt (`begar`) och utförs av kön (`korBegarda`), några åt gången
 * med lås och nya försök. Ingenting begärs av sig självt, utom att en produkt som tagits ur shoppen stängs av.
 * Inget lämnar oss så länge NWG_SEND inte är satt (lib/nwg/client.ts).
 */

/**
 * Ökas när det som byggs för New Wave ändras – JSON:ens form, filerna eller färgerna. Stilar byggda med en äldre
 * version räknas som inte förberedda, och kön bygger om dem.
 */
export const NWG_VERSION = 9;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS nwg_styles (
  club_product_id text PRIMARY KEY,
  referens text NOT NULL,
  produktnummer text NOT NULL,
  club_id text NOT NULL,
  design_id text NOT NULL,
  status text NOT NULL,
  problem jsonb NOT NULL DEFAULT '[]',
  data jsonb,
  filer jsonb NOT NULL DEFAULT '[]',
  matt jsonb,
  fingeravtryck text,
  prepared_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  svar jsonb
);
CREATE INDEX IF NOT EXISTS nwg_styles_design ON nwg_styles (design_id);
CREATE INDEX IF NOT EXISTS nwg_styles_club ON nwg_styles (club_id);

-- Versionen av översättningen som stilen byggdes med (rader från före 2 december 2026 har 1).
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS version int NOT NULL DEFAULT 1;
-- Avtrycket av produktens beskrivning (spec) som stilen byggdes av: ändras produkten (till exempel trycket) byggs stilen om.
-- Saknas i rader från före 21 december 2026; för dem avgör tiderna.
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS spec_finger text;
-- New Waves kontroll (dryRun): om den gick igenom, för vilket innehåll, och svaret.
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS kontroll_ok boolean;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS kontroll_finger text;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS kontroll_at timestamptz;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS kontroll_svar jsonb;
-- Uppladdningen: innehållet som laddades upp, och om produkten är aktiv hos New Wave.
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS sent_finger text;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS aktiv boolean;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS aktiv_at timestamptz;
-- Varför den är avstängd: 'ny' (uppladdad avstängd och aldrig påslagen), 'craft' (stängd för hand), 'borttagen' (tagen ur
-- shoppen) eller 'misslyckad' (gick inte att stänga).
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS av_skal text;
-- Produktens id:n hos New Wave: styleId är produktnumret följt av configId, som är detsamma för hela referensen.
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS style_id text;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS config_id text;
-- New Waves senaste feltext för stilen.
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS nw_fel text;
-- Det som är begärt och väntar på kön: 'kontroll', 'uppladdning', 'av' eller 'pa'.
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS begard text;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS begard_at timestamptz;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS forsok int NOT NULL DEFAULT 0;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS nasta_at timestamptz;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS last_till timestamptz;
-- Vem som begärde det, för anropsloggen (lib/nwg/anropslogg.ts).
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS begard_av text;
-- Läget som det senast lästes hos New Wave (deras katalog): syns produkten där, och när det lästes.
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS nw_aktiv boolean;
ALTER TABLE nwg_styles ADD COLUMN IF NOT EXISTS nw_last_at timestamptz;
CREATE INDEX IF NOT EXISTS nwg_styles_begard ON nwg_styles (begard_at) WHERE begard IS NOT NULL;
CREATE INDEX IF NOT EXISTS nwg_styles_adress ON nwg_styles (referens, produktnummer);

-- Klubbens id:n i New Waves produktträd, sparade vid första uppladdningen. De får aldrig ändras efteråt.
CREATE TABLE IF NOT EXISTS nwg_lag (
  club_id text PRIMARY KEY,
  team_id text NOT NULL UNIQUE,
  team_name text NOT NULL,
  league_id text NOT NULL,
  league_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
`;
const g = globalThis as unknown as { nwgStilSchema?: { sql: string; ready: Promise<void> } };
/** Tabellerna finns (för den som läser `nwg_styles` utan att gå via modulen, t.ex. översikten). */
export const nwgSchemaKlar = (): Promise<void> => ready();

function ready(): Promise<void> {
  if (g.nwgStilSchema?.sql !== SCHEMA) {
    const run = tx(async (db) => {
      await query("SELECT pg_advisory_xact_lock(4711020)", [], db);
      await query(SCHEMA, [], db);
    });
    g.nwgStilSchema = { sql: SCHEMA, ready: run };
    run.catch(() => {
      if (g.nwgStilSchema?.ready === run) g.nwgStilSchema = undefined;
    });
  }
  return g.nwgStilSchema!.ready;
}
const q = async (sql: string, params: unknown[] = []) => {
  await ready();
  return query(sql, params);
};

/** Byggets status. "förberedd": allt är byggt och kontrollerat hos oss. "anmärkning": byggt, men kontrollen har något att säga. "fel": gick inte att bygga. */
export type StilStatus = "förberedd" | "anmärkning" | "fel" | "uppladdad";

/**
 * Stilens läge mot New Wave:
 * - "fel" och "anmärkning": som byggets status – stilen skickas inte.
 * - "förberedd": byggd utan anmärkning, inte kontrollerad hos New Wave.
 * - "kontrollerad": New Waves kontroll (dryRun) gick igenom för just det här innehållet.
 * - "nekad": New Waves kontroll sa nej. Deras text står i `nwFel`.
 * - "uppladdad": ligger hos New Wave och är aktiv – säljbar hos Intersport.
 * - "ändrad": ligger hos New Wave, men innehållet har ändrats sedan dess och behöver laddas upp igen.
 * - "avstängd": ligger hos New Wave men är avstängd, och syns inte i katalogen.
 */
export type StilLage = "fel" | "anmärkning" | "förberedd" | "nekad" | "kontrollerad" | "uppladdad" | "ändrad" | "avstängd";

/** Det som går att begära hos New Wave för en stil. */
export type Begaran = "kontroll" | "uppladdning" | "av" | "pa";
export const BEGARAN = ["kontroll", "uppladdning", "av", "pa"] as const;

/** Läget räknat i databasen, så att listor och summor säger samma sak. Översikten (lib/oversikt) läser samma uttryck. */
export const LAGE_SQL = `CASE
  WHEN sent_at IS NOT NULL AND aktiv = false THEN 'avstängd'
  WHEN sent_at IS NOT NULL AND sent_finger IS NOT DISTINCT FROM fingeravtryck THEN 'uppladdad'
  WHEN sent_at IS NOT NULL THEN 'ändrad'
  WHEN status IN ('fel', 'anmärkning') THEN status
  WHEN kontroll_finger IS NOT NULL AND kontroll_finger = fingeravtryck THEN CASE WHEN kontroll_ok THEN 'kontrollerad' ELSE 'nekad' END
  ELSE 'förberedd' END`;
/**
 * Skiljer sig läget hos New Wave från vårt? Null när det inte är läst sedan vi själva senast ändrade det, eller när
 * produkten saknar känt id hos dem.
 */
export const SKILLNAD_SQL = `CASE WHEN sent_at IS NULL OR nw_aktiv IS NULL OR nw_last_at IS NULL OR nw_last_at < GREATEST(aktiv_at, sent_at) THEN NULL ELSE nw_aktiv IS DISTINCT FROM (aktiv IS DISTINCT FROM false) END`;
const RAD = `*, ${LAGE_SQL} AS lage, ${SKILLNAD_SQL} AS skillnad`;

export type StilFil = { namn: string; etikett: string; typ: string; bytes: number; sha256: string };
export type NwgStil = {
  clubProductId: string;
  referens: string;
  produktnummer: string;
  clubId: string;
  designId: string;
  status: StilStatus;
  lage: StilLage;
  problem: string[];
  data: Record<string, unknown> | null;
  filer: StilFil[];
  matt: { breddCm: number; hojdCm: number; yta: string; farg: string; fargkod: string; vektor: boolean; granskad: string; marke?: string; version?: number; farger?: { hex: string; pms: string }[] } | null;
  preparedAt: string;
  /** När New Wave senast kontrollerade stilen, och om det gällde det innehåll den har nu. */
  kontroll?: { ok: boolean; at: string; aktuell: boolean };
  sentAt?: string;
  /** Aktiv hos New Wave. Saknas för en stil som aldrig laddats upp. */
  aktiv?: boolean;
  /** Varför den är avstängd: "ny" är uppladdad avstängd och aldrig påslagen. */
  avSkal?: "ny" | "craft" | "borttagen" | "misslyckad";
  /** Produktens id i New Waves katalog: produktnumret följt av referensens configId. */
  styleId?: string;
  /** New Waves senaste feltext för stilen. */
  nwFel?: string;
  /** Det som är begärt och väntar på kön. */
  begard?: Begaran;
  /** Läget läst ur New Waves katalog: syns produkten där, när det lästes, och om det skiljer sig från vårt. */
  hosNw?: { aktiv: boolean; at: string; skiljer: boolean };
};

const iso = (v: unknown) => new Date(v as string).toISOString();
const toStil = (r: Record<string, unknown>): NwgStil => ({
  clubProductId: String(r.club_product_id),
  referens: String(r.referens),
  produktnummer: String(r.produktnummer),
  clubId: String(r.club_id),
  designId: String(r.design_id),
  status: r.status as StilStatus,
  lage: (r.lage as StilLage) ?? "förberedd",
  problem: (r.problem as string[]) ?? [],
  data: (r.data as Record<string, unknown>) ?? null,
  filer: (r.filer as StilFil[]) ?? [],
  matt: (r.matt as NwgStil["matt"]) ?? null,
  preparedAt: iso(r.prepared_at),
  ...(r.kontroll_at ? { kontroll: { ok: Boolean(r.kontroll_ok), at: iso(r.kontroll_at), aktuell: Boolean(r.kontroll_finger) && r.kontroll_finger === r.fingeravtryck } } : {}),
  ...(r.sent_at ? { sentAt: iso(r.sent_at), aktiv: r.aktiv !== false } : {}),
  ...(r.sent_at && r.aktiv === false && r.av_skal ? { avSkal: r.av_skal as NwgStil["avSkal"] } : {}),
  ...(r.style_id ? { styleId: String(r.style_id) } : {}),
  ...(r.nw_fel ? { nwFel: String(r.nw_fel) } : {}),
  ...(r.begard ? { begard: r.begard as Begaran } : {}),
  ...(typeof r.nw_aktiv === "boolean" && r.nw_last_at ? { hosNw: { aktiv: r.nw_aktiv, at: iso(r.nw_last_at), skiljer: r.skillnad === true } } : {}),
});

/** Klubbprodukten ligger på ett av New Waves blankplagg. */
/** Raden (med kolumnen `design_id`, eventuellt med prefix) hör till bolaget i parametern med numret `n`. */
const iBolag = (n: number, kol = "design_id") => `($${n}::text IS NULL OR ${kol} IN (SELECT id FROM designs WHERE company_id = $${n}))`;

export function arNwgProdukt(p: Pick<ClubProduct, "kind" | "spec">): GarmentSpec | null {
  const spec = p.kind === "plagg" ? readSpec(p.spec) : null;
  if (!spec || spec.kind !== "plagg") return null;
  const base = baseById(spec.product.baseId);
  return base && isNwgBase(base) ? spec : null;
}

/** Publicerade klubbprodukter på New Waves blankplagg, som de står i databasen. */
const NWG_PRODUKT = `c.status = 'publicerad' AND c.kind = 'plagg' AND c.spec->'product'->>'baseId' LIKE 'nwg-%'`;

/** Produkten (`c`) saknar en stil byggd med den nuvarande översättningen och av produkten som den är nu. */
const VANTAR = `NOT EXISTS (SELECT 1 FROM nwg_styles s WHERE s.club_product_id = c.id AND s.version >= ${NWG_VERSION}
  AND CASE WHEN s.spec_finger IS NULL THEN s.prepared_at >= c.updated_at ELSE s.spec_finger = md5(c.spec::text) END)`;

// ── Bygget ──────────────────────────────────────────────────────────────────

type Byggd = { designId: string; underlag: NwgUnderlag; referens: string; data: ReturnType<typeof stilData>; problem: string[]; granskad: string; fingeravtryck: string };

/** Klubbens sparade id:n i New Waves produktträd, om något av klubbens plagg har laddats upp. */
async function sparatLag(clubId: string): Promise<{ teamId: string; leagueId: string; leagueName: string } | undefined> {
  const [r] = await q("SELECT team_id, league_id, league_name FROM nwg_lag WHERE club_id = $1", [clubId]);
  return r ? { teamId: String(r.team_id), leagueId: String(r.league_id), leagueName: String(r.league_name) } : undefined;
}

/** Bygger allt som skulle skickas för klubbprodukten, och kontrollerar det. */
async function bygg(p: ClubProduct, spec: GarmentSpec): Promise<Byggd> {
  const underlag = await nwgUnderlag(spec);
  const plagg = nwgPlagg(underlag.nr)!;
  const club = await pocClub(p.clubId);
  const referens = nwgReferens(p.clubId, p.designId, p.variant);
  const problem = [...underlag.kontroll.problem];
  if (!REFERENS.test(referens) || referens.length > 100) problem.push(`Referensen ${referens} följer inte New Waves regler`);
  // Bildgranskaren tittar på ytan i just den här färgens foto. Utan besked gäller ytans grundgranskning.
  // Ett stopp som en person har hävt med en motivering stoppar inte underlaget heller.
  const havd = spec.review?.havd;
  const gr = await medAi({ companyId: await designensBolag(p.designId), vem: SYSTEMET, designId: p.designId, clubId: p.clubId, clubProductId: p.id }, () => granskaZon(underlag.nr, underlag.farg.kod, underlag.tryck.zon), { sparat: false });
  if (gr && !gr.godkand && !havd) problem.push(`Bildgranskningen stoppar ytan i ${underlag.farg.namn}: ${gr.motivering}`);
  const granskad = havd ? `stoppet hävt av ${havd.av}` : gr ? (gr.godkand ? "godkänd i färgen" : "stoppad i färgen") : underlag.tryck.zon.granskad ? "godkänd på grundfotot" : "inte bildgranskad";
  const namn = (typ: string) => underlag.filer.filter((f) => f.typ === typ).map((f) => f.namn);
  const lag = await sparatLag(p.clubId);
  // Kollektionen är designen: trädet hos New Wave blir idrott → klubb → kollektion. Utan namn används id:t som namn där.
  const design = await getDesign(p.designId, null);
  const butik = await nwgButikFor(p.designId, nwgLage().butik);
  const data = stilData({
    butik: butik.id,
    butiksnamn: butik.namn,
    // Namnet som det står på produkten: rättas klubben i registret ändras det först när produkten görs om.
    klubb: { id: p.clubId, namn: spec.club.name || club?.name || p.clubId, idrott: club?.sport ?? "" },
    ...(lag ? { lag } : {}),
    kollektion: { id: p.designId, namn: design?.name.trim() || p.designId },
    plagg,
    farg: underlag.farg,
    tryckfil: namn("tryck")[0],
    placeringsfil: namn("placering")[0],
    produktbilder: namn("produktbild"),
    breddCm: underlag.breddCm,
    hojdCm: underlag.hojdCm,
  });
  if (!data.skus.length) problem.push(`Färgen ${underlag.farg.namn} finns inte i någon storlek hos New Wave`);
  problem.push(...kontrolleraData(data));
  // Två klubbar får aldrig dela nod hos New Wave: lag-id:t ska vara ledigt eller klubbens eget.
  const [annan] = await q("SELECT club_id FROM nwg_lag WHERE team_id = $1 AND club_id <> $2", [data.shop.teamId, p.clubId]);
  if (annan) problem.push(`Lag-id:t ${data.shop.teamId} används redan hos New Wave av en annan klubb`);
  const fingeravtryck = sha256(Buffer.from(JSON.stringify([data, underlag.motiv])));
  return { designId: p.designId, underlag, referens, data, problem, granskad, fingeravtryck };
}

/**
 * New Waves nyckel är referensen och produktnumret. Finns en äldre rad med samma nyckel under ett annat produkt-id
 * (klubbprodukten togs bort och skapades på nytt) följer den med till den nya produkten, så att det som en gång
 * laddats upp inte tappas bort. En rad som aldrig laddats upp tas bort.
 */
async function taOver(clubProductId: string, referens: string, produktnummer: string): Promise<void> {
  const andra = await q("SELECT club_product_id, sent_at FROM nwg_styles WHERE referens = $1 AND produktnummer = $2 AND club_product_id <> $3 ORDER BY sent_at NULLS LAST", [referens, produktnummer, clubProductId]);
  if (!andra.length) return;
  const [egen] = await q("SELECT sent_at FROM nwg_styles WHERE club_product_id = $1", [clubProductId]);
  for (const [i, r] of andra.entries()) {
    if (r.sent_at && i === 0 && !egen) await q("UPDATE nwg_styles SET club_product_id = $2 WHERE club_product_id = $1", [r.club_product_id, clubProductId]);
    else if (!r.sent_at) await q("DELETE FROM nwg_styles WHERE club_product_id = $1 AND sent_at IS NULL", [r.club_product_id]);
  }
}

/** Bygger stilen och sparar resultatet. Kastar inte: ett fel blir stilens status. `byggd` saknas när den inte gick att bygga. */
async function forbered(p: ClubProduct): Promise<{ stil: NwgStil; byggd: Byggd | null } | null> {
  const spec = arNwgProdukt(p);
  let row: unknown[];
  let byggd: Byggd | null = null;
  if (!spec) {
    // Plagget finns inte kvar i sortimentet hos oss: raden sparas som fel, så att kön inte tar den om och om igen.
    const s = p.kind === "plagg" ? readSpec(p.spec) : null;
    if (!s || s.kind !== "plagg" || !s.product.baseId.startsWith("nwg-")) return null;
    row = [p.id, nwgReferens(p.clubId, p.designId, p.variant), s.product.sku, p.clubId, p.designId, "fel", JSON.stringify([`Plagget ${s.product.sku} finns inte i New Waves sortiment hos oss`]), null, "[]", null, null];
  } else {
    try {
      const b = await bygg(p, spec);
      byggd = b;
      const filer: StilFil[] = b.underlag.filer.map((f) => ({ namn: f.namn, etikett: f.etikett, typ: f.typ, bytes: f.data.length, sha256: sha256(f.data) }));
      const matt = { breddCm: b.underlag.breddCm, hojdCm: b.underlag.hojdCm, yta: b.underlag.tryck.zon.yta, farg: b.underlag.farg.namn, fargkod: b.underlag.farg.kod, vektor: b.underlag.vektor, granskad: b.granskad, marke: b.underlag.marke ? (b.underlag.marke.typ === "vektor" ? "märket som vektor" : `märket som bild, ${b.underlag.marke.dpi} dpi`) : "", version: b.underlag.version, farger: b.underlag.farger.map(({ hex, pms }) => ({ hex, pms })) };
      row = [p.id, b.referens, b.underlag.nr, p.clubId, p.designId, b.problem.length ? "anmärkning" : "förberedd", JSON.stringify(b.problem), JSON.stringify(b.data), JSON.stringify(filer), JSON.stringify(matt), b.fingeravtryck];
    } catch (e) {
      const text = e instanceof Error ? e.message : "Okänt fel";
      console.error(`nwg/stil ${p.id}: gick inte att förbereda –`, text);
      row = [p.id, nwgReferens(p.clubId, p.designId, p.variant), spec.product.sku, p.clubId, p.designId, "fel", JSON.stringify([text.slice(0, 300)]), null, "[]", null, null];
    }
  }
  await larmaOmBygget(p, row[5] === "fel" ? String((JSON.parse(String(row[6])) as string[])[0] ?? "") : null);
  await taOver(String(row[0]), String(row[1]), String(row[2]));
  const [r] = await q(
    `INSERT INTO nwg_styles (club_product_id, referens, produktnummer, club_id, design_id, status, problem, data, filer, matt, fingeravtryck, prepared_at, version, spec_finger)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11, now(), $12, md5($13::jsonb::text))
     ON CONFLICT (club_product_id) DO UPDATE SET referens = EXCLUDED.referens, produktnummer = EXCLUDED.produktnummer, status = EXCLUDED.status, problem = EXCLUDED.problem,
       data = EXCLUDED.data, filer = EXCLUDED.filer, matt = EXCLUDED.matt, fingeravtryck = EXCLUDED.fingeravtryck, prepared_at = now(), version = EXCLUDED.version, spec_finger = EXCLUDED.spec_finger
     RETURNING ${RAD}`,
    [...row, NWG_VERSION, JSON.stringify(p.spec)],
  );
  return { stil: toStil(r), byggd };
}

/** Underlaget gick inte att bygga: ett larm i appen, som försvinner när det går igen. */
async function larmaOmBygget(p: ClubProduct, fel: string | null): Promise<void> {
  const nyckel = `nwg-underlag:${p.id}`;
  if (fel === null) return larmKlart(nyckel);
  const [d] = await q("SELECT company_id FROM designs WHERE id = $1", [p.designId]);
  await larma(nyckel, `Underlaget till New Wave gick inte att bygga för ${p.title}: ${fel}`, { companyId: d ? String(d.company_id) : null, lank: `/newwave/craft/integration?design=${p.designId}` });
}

/** Förbereder klubbprodukten för New Wave och sparar resultatet. Kastar inte: ett fel blir stilens status. */
export async function forberedStil(p: ClubProduct): Promise<NwgStil | null> {
  return (await forbered(p))?.stil ?? null;
}

/**
 * Förbereder de publicerade klubbprodukterna på New Waves blankplagg, högst `max` åt gången och några i taget
 * (varje stil ritar en PDF och flera bilder). Med `bara: "nya"` hoppas de över som redan är förberedda med den
 * nuvarande versionen av översättningen och inte har ändrats sedan dess.
 */
export async function forberedPublicerade(f: { bolag: Bolag; designId?: string; clubId?: string; max?: number; bara?: "nya" | "alla" }): Promise<{ gjorda: number; kvar: number; forberedda: number; anmarkningar: number; fel: number }> {
  const max = Math.max(1, Math.min(f.max ?? 12, 60));
  const ny = f.bara === "alla" ? "" : `AND ${VANTAR}`;
  const urval = `FROM club_products c WHERE ${NWG_PRODUKT} AND ($1::text IS NULL OR c.design_id = $1) AND ($2::text IS NULL OR c.club_id = $2) AND ${iBolag(3, "c.design_id")} ${ny}`;
  const [{ n }] = await q(`SELECT count(*)::int AS n ${urval}`, [f.designId ?? null, f.clubId ?? null, f.bolag]);
  const ids = (await q(`SELECT c.id ${urval} ORDER BY c.updated_at, c.id LIMIT $4`, [f.designId ?? null, f.clubId ?? null, f.bolag, max])).map((r) => String(r.id));
  const nu = ids.length ? await listClubProducts({ ids, bolag: f.bolag }) : [];
  const out: NwgStil[] = [];
  for (let i = 0; i < nu.length; i += 3) out.push(...(await Promise.all(nu.slice(i, i + 3).map((p) => forberedStil(p)))).flatMap((s) => (s ? [s] : [])));
  const antal = (s: StilStatus) => out.filter((x) => x.status === s).length;
  return { gjorda: out.length, kvar: Math.max(0, Number(n) - nu.length), forberedda: antal("förberedd"), anmarkningar: antal("anmärkning"), fel: antal("fel") };
}

/**
 * Kampanjernas butik hos New Wave har ändrats (lib/koppling/kanaler.ts): stilarna som är byggda för en annan butik, eller
 * med ett annat butiksnamn, byggs om av kön. Ger hur många. Stilar vars butik är densamma rörs inte.
 */
export async function byggOmForNyButik(bolag: string): Promise<number> {
  const rader = await q("SELECT DISTINCT s.design_id FROM nwg_styles s JOIN designs d ON d.id = s.design_id WHERE d.company_id = $1 AND s.data IS NOT NULL", [bolag]);
  let antal = 0;
  for (const { design_id } of rader) {
    const b = await nwgButikFor(String(design_id), nwgLage().butik);
    antal += (
      await q(
        `UPDATE nwg_styles SET spec_finger = '' WHERE design_id = $1 AND data IS NOT NULL
           AND (data->'shop'->>'shopId' IS DISTINCT FROM $2 OR data->'shop'->>'shopName' IS DISTINCT FROM $3) RETURNING club_product_id`,
        [design_id, b.id, b.namn || NWG_BUTIKSNAMN],
      )
    ).length;
  }
  return antal;
}

export async function stil(clubProductId: string): Promise<NwgStil | null> {
  const [r] = await q(`SELECT ${RAD} FROM nwg_styles WHERE club_product_id = $1`, [clubProductId]);
  return r ? toStil(r) : null;
}

export async function stilar(f: { bolag: Bolag; designId?: string; designIds?: string[]; clubId?: string; limit?: number }): Promise<NwgStil[]> {
  const designer = f.designIds?.length ? f.designIds : f.designId ? [f.designId] : null;
  const rows = await q(`SELECT ${RAD} FROM nwg_styles WHERE ($1::text[] IS NULL OR design_id = ANY($1)) AND ($2::text IS NULL OR club_id = $2) AND ${iBolag(4)} ORDER BY prepared_at DESC, club_product_id LIMIT $3`, [designer, f.clubId ?? null, Math.min(f.limit ?? 50, 500), f.bolag]);
  return rows.map(toStil);
}

export type StilSummor = {
  /** Byggda utan anmärkning och inte uppladdade: förberedda, kontrollerade och nekade. */
  forberedda: number;
  kontrollerade: number;
  nekade: number;
  /** Aktiva hos New Wave, med samma innehåll som hos oss. */
  uppladdade: number;
  /** Hos New Wave, men ändrade hos oss sedan dess. */
  andrade: number;
  avstangda: number;
  /** Av de avstängda: uppladdade avstängda och aldrig påslagna. */
  ejPaslagna: number;
  /** Av de avstängda: ändrade hos oss sedan uppladdningen. */
  avstangdaAndrade: number;
  anmarkningar: number;
  fel: number;
  /** Publicerade plagg som inte är förberedda med den nuvarande versionen, eller som har ändrats sedan dess. */
  vantar: number;
  /** Begärt hos New Wave och inte utfört än. */
  begarda: number;
};

/** Hur många stilar som står i varje läge, för bolagets alla designer eller för några av dem. */
export async function stilLage(bolag: Bolag, designIds?: string[]): Promise<StilSummor> {
  const d = designIds?.length ? designIds : null;
  const rows = await q(
    `SELECT ${LAGE_SQL} AS lage, count(*)::int AS n, (count(*) FILTER (WHERE begard IS NOT NULL))::int AS b,
       (count(*) FILTER (WHERE av_skal = 'ny'))::int AS ny, (count(*) FILTER (WHERE sent_finger IS DISTINCT FROM fingeravtryck))::int AS andrad
     FROM nwg_styles WHERE ($1::text[] IS NULL OR design_id = ANY($1)) AND ${iBolag(2)} GROUP BY 1`,
    [d, bolag],
  );
  const av = rows.find((r) => r.lage === "avstängd");
  const n = (l: StilLage) => Number(rows.find((r) => r.lage === l)?.n ?? 0);
  const [{ vantar }] = await q(`SELECT count(*)::int AS vantar FROM club_products c WHERE ${NWG_PRODUKT} AND ($1::text[] IS NULL OR c.design_id = ANY($1)) AND ${iBolag(2, "c.design_id")} AND ${VANTAR}`, [d, bolag]);
  return {
    forberedda: n("förberedd") + n("kontrollerad") + n("nekad"),
    kontrollerade: n("kontrollerad"),
    nekade: n("nekad"),
    uppladdade: n("uppladdad"),
    andrade: n("ändrad"),
    avstangda: n("avstängd"),
    ejPaslagna: Number(av?.ny ?? 0),
    avstangdaAndrade: Number(av?.andrad ?? 0),
    anmarkningar: n("anmärkning"),
    fel: n("fel"),
    vantar: Number(vantar),
    begarda: rows.reduce((s, r) => s + Number(r.b), 0),
  };
}

/**
 * Anropets data med designens version och tryckets färger. De hör inte till det som New Wave har beskrivit och är inte
 * med i fingeravtrycket: en uppladdad produkt räknas inte som ändrad för deras skull.
 */
const medExtrafalt = (b: Pick<Byggd, "data" | "underlag">) => ({
  ...b.data,
  design: { id: b.data.shop.collectionId, name: b.data.shop.collectionName, version: b.underlag.version },
  prints: b.data.prints.map((p) => ({ ...p, colors: b.underlag.farger.map(({ hex, pms }) => ({ hex, pms })) })),
});

/** Har kampanjens bolag slagit på att de fälten följer med i anropet? */
async function medExtra(designId: string): Promise<boolean> {
  const [d] = await q("SELECT company_id FROM designs WHERE id = $1", [designId]);
  return d ? (await tillval(String(d.company_id))).extrafalt : false;
}

/** Allt som skulle skickas för klubbprodukten, byggt på nytt: JSON:en och filerna. */
export async function stilUnderlag(clubProductId: string, bolag: Bolag): Promise<(Byggd & { produkt: ClubProduct }) | null> {
  const p = await getClubProduct(clubProductId, bolag);
  const spec = p ? arNwgProdukt(p) : null;
  return p && spec ? { ...(await bygg(p, spec)), produkt: p } : null;
}

/** Paketet att titta på: precis det som skulle gå i anropet, som en zip med en förklaring. */
export async function stilPaket(clubProductId: string, bolag: Bolag): Promise<{ namn: string; data: Buffer } | null> {
  const b = await stilUnderlag(clubProductId, bolag);
  if (!b) return null;
  const zip = new JSZip();
  const extrafalt = await medExtra(b.designId);
  zip.file("data.json", JSON.stringify(medExtrafalt(b), null, 2));
  for (const f of b.underlag.filer) zip.file(f.namn, f.data);
  zip.file(
    "LAS-MIG.txt",
    [
      `${b.produkt.title}`,
      "",
      `Det här är allt som skickas till New Wave för produkten.`,
      `Anropet: PUT /styles/${b.referens}/${b.underlag.nr} som multipart/form-data, med data.json i fältet "data" och filerna bredvid.`,
      "",
      `Tryck: ${b.underlag.tryck.zon.yta.toLowerCase()}, ${b.underlag.breddCm.toLocaleString("sv-SE")} × ${b.underlag.hojdCm.toLocaleString("sv-SE")} cm, ${b.underlag.vektor ? "vektor" : "bild"}.`,
      `Plagg: ${b.underlag.nr}, färg ${b.underlag.farg.kod} ${b.underlag.farg.namn}.`,
      `Tryckets färger: ${fargtext(b.underlag.farger) || "inga"}.`,
      `Design: ${b.data.shop.collectionName ?? b.produkt.designId}, version ${b.underlag.version}.`,
      `Bildgranskning: ${b.granskad}.`,
      "",
      b.problem.length ? `Kontrollen har ${b.problem.length} anmärkning${b.problem.length === 1 ? "" : "ar"}:` : "Kontrollen har inga anmärkningar.",
      ...b.problem.map((x) => `- ${x}`),
      "",
      extrafalt ? "Fälten design och prints.colors i data.json följer med i anropet." : "Fälten design och prints.colors i data.json är till för den som läser underlaget. De följer med i anropet först när det slås på under Integration.",
    ].join("\n"),
  );
  return { namn: `${b.referens}-${b.underlag.nr}.zip`, data: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) };
}

// ── Anropen till New Wave ───────────────────────────────────────────────────

/** `nekad`: New Wave har tittat på stilen och sagt nej. `igen`: felet kan gå över av sig självt. */
type Utfall = { ok: true; status: number; svar: unknown } | { ok: false; nekad: boolean; igen: boolean; status?: number; text: string; svar?: unknown; pausMs?: number };

/**
 * En sändnings försök, över alla kön gör: `kvar` är de som återstår av de fyra som felet får innan det läggs fram,
 * `pausMs` väntetiden som New Wave har bett om.
 */
type Forsok = Raknare & { pausMs?: number };

/**
 * Läget en stil laddas upp med. En ny produkt laddas upp avstängd (`"active": false`): den sparas hos New Wave med
 * sina filer men syns inte i katalogen förrän den slås på. En som redan ligger där får det läge vår tabell har, så
 * att en ny uppladdning aldrig ändrar om den syns.
 */
async function aktivVidUppladdning(clubProductId: string): Promise<boolean> {
  const [r] = await q("SELECT sent_at, aktiv FROM nwg_styles WHERE club_product_id = $1", [clubProductId]);
  return r?.sent_at ? r.aktiv !== false : false;
}

/**
 * Skickar stilen, eller låter New Wave kontrollera den med `dryRun`. `aktiv` följer med som `active` i JSON:en – också
 * i kontrollen, så att New Wave ser precis det som sedan laddas upp. Den hör inte till stilens innehåll och är inte
 * med i fingeravtrycket. Kastar inte för fel från New Wave.
 */
async function skicka(b: Byggd, dryRun: boolean, aktiv: boolean, r: Forsok): Promise<Utfall> {
  const form = new FormData();
  form.append("data", JSON.stringify({ ...((await medExtra(b.designId)) ? medExtrafalt(b) : b.data), active: aktiv }));
  for (const f of b.underlag.filer) form.append(f.namn, new Blob([new Uint8Array(f.data)], { type: f.mime }), f.namn);
  try {
    const s = await nwgPutStyle(b.referens, b.underlag.nr, form, { dryRun, raknare: r });
    // Ett svar med 2xx kan ändå säga nej, med felen i kroppen.
    if (nwgNekadISvar(s.body)) return { ok: false, nekad: true, igen: false, status: s.status, text: nwgFelrader(s.body).join(" · ") || "New Wave godkände inte stilen", svar: s.body };
    return { ok: true, status: s.status, svar: s.body };
  } catch (e) {
    if (!(e instanceof NwgFel)) throw e;
    r.pausMs = e.pausMs;
    // 4xx är New Waves nej till just den här stilen – utom 401 och 403, som gäller vår åtkomst.
    const nekad = e.status !== undefined && e.status >= 400 && e.status < 500 && !e.igen && e.status !== 401 && e.status !== 403;
    return { ok: false, nekad, igen: e.igen, status: e.status, text: (nekad ? nwgFelrader(e.svar).join(" · ") : "") || e.message, svar: e.svar };
  }
}

const jsonb = (v: unknown) => JSON.stringify(v ?? null);
type Klar = "klar" | "igen";

/** Sparar New Waves besked efter en kontroll. Ett tillfälligt fel (nätet, 5xx) ändrar inte beskedet, bara feltexten. */
async function sparaKontroll(id: string, finger: string, u: Utfall): Promise<void> {
  if (u.ok) await q("UPDATE nwg_styles SET kontroll_ok = true, kontroll_finger = $2, kontroll_at = now(), kontroll_svar = $3::jsonb, nw_fel = NULL WHERE club_product_id = $1", [id, finger, jsonb(u.svar)]);
  else if (u.nekad) await q("UPDATE nwg_styles SET kontroll_ok = false, kontroll_finger = $2, kontroll_at = now(), kontroll_svar = $3::jsonb, nw_fel = $4 WHERE club_product_id = $1", [id, finger, jsonb(u.svar), u.text.slice(0, 1000)]);
  else await q("UPDATE nwg_styles SET nw_fel = $2 WHERE club_product_id = $1", [id, u.text.slice(0, 1000)]);
}

/** Bygger stilen och låter New Wave kontrollera den (dryRun). Inget sparas hos New Wave. */
async function kontrollera(p: ClubProduct, r: Forsok): Promise<{ klar: Klar; stil: NwgStil | null; byggd: Byggd | null; ok: boolean }> {
  const f = await forbered(p);
  // En stil med anmärkning eller som inte gick att bygga skickas aldrig.
  if (!f?.byggd || f.stil.status !== "förberedd") return { klar: "klar", stil: f?.stil ?? null, byggd: null, ok: false };
  const u = await skicka(f.byggd, true, await aktivVidUppladdning(p.id), r);
  await sparaKontroll(p.id, f.byggd.fingeravtryck, u);
  return { klar: u.ok || u.nekad || !u.igen ? "klar" : "igen", stil: await stil(p.id), byggd: f.byggd, ok: u.ok };
}

/**
 * Låter New Wave kontrollera stilen (dryRun) och sparar beskedet. Inget sparas hos New Wave. Kräver att kontrollen
 * är påslagen (`NWG_SEND=dryrun` eller `1`); annars står skälet i stilens `nwFel`.
 */
export async function kontrolleraStil(clubProductId: string): Promise<NwgStil | null> {
  const p = await getClubProduct(clubProductId, null);
  return p ? (await kontrollera(p, { kvar: MAX_FORSOK })).stil : null;
}

/**
 * Produktens id:n hos New Wave efter en uppladdning. Svaret har dem i `items` när produkten är påslagen. För en
 * avstängd produkt är `items` tomt: då räknas id:t ur referensens `configId` om ett annat plagg under samma referens
 * redan har det, och annars frågar vi med en avstängning som inte ändrar något – svaret på den har `styleId`.
 * Ett fel här stoppar inte uppladdningen: id:t fylls i nästa gång produkten stängs av eller slås på.
 */
async function idnEfterUppladdning(clubProductId: string, referens: string, produktnummer: string, svar: unknown, aktiv: boolean): Promise<{ styleId: string; configId: string } | null> {
  const iSvaret = nwgIdn(svar, produktnummer);
  if (iSvaret) return iSvaret;
  const [kand] = await q("SELECT config_id FROM nwg_styles WHERE referens = $1 AND config_id IS NOT NULL LIMIT 1", [referens]);
  if (kand?.config_id) return { styleId: `${produktnummer}${String(kand.config_id)}`, configId: String(kand.config_id) };
  if (aktiv) return null;
  try {
    return nwgIdn((await nwgSetActive(referens, produktnummer, false)).body, produktnummer);
  } catch (e) {
    console.error(`nwg/stil ${clubProductId}: uppladdad, men id:t hos New Wave gick inte att hämta –`, e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Laddar upp stilen till New Wave: först kontrollen (dryRun), sedan det riktiga anropet med samma filer. En ny produkt
 * laddas upp avstängd och syns inte hos Intersport förrän den slås på; en som redan ligger där behåller sitt läge.
 * Kräver `NWG_SEND=1`.
 */
async function laddaUpp(p: ClubProduct, r: Forsok): Promise<Klar> {
  if (!nwgLage().skickar) {
    await q("UPDATE nwg_styles SET nw_fel = $2 WHERE club_product_id = $1", [p.id, "Uppladdningen till New Wave är avstängd."]);
    return "klar";
  }
  const aktiv = await aktivVidUppladdning(p.id);
  const k = await kontrollera(p, r);
  if (!k.ok || !k.byggd) return k.klar;
  const u = await skicka(k.byggd, false, aktiv, r);
  if (!u.ok) {
    await q("UPDATE nwg_styles SET nw_fel = $2 WHERE club_product_id = $1", [p.id, u.text.slice(0, 1000)]);
    await logga({ handelse: u.nekad ? "nwg_nekad" : "nwg_fel", vem: NEW_WAVE, clubProductId: p.id, detalj: { status: u.status ?? null, svar: u.text.slice(0, 500) } });
    return u.nekad || !u.igen ? "klar" : "igen";
  }
  // Läget sparas först: från och med nu ligger produkten hos New Wave, vad som än händer sedan.
  await q(
    `UPDATE nwg_styles SET av_skal = CASE WHEN sent_at IS NULL AND NOT $4 THEN 'ny' ELSE av_skal END, aktiv = $4, aktiv_at = COALESCE(aktiv_at, now()),
       sent_at = now(), sent_finger = $2, svar = $3::jsonb, nw_fel = NULL WHERE club_product_id = $1`,
    [p.id, k.byggd.fingeravtryck, jsonb(u.svar), aktiv],
  );
  // Klubbens id:n hos New Wave ligger fast från och med nu. Namnet får följa med om klubben byter namn.
  const s = k.byggd.data.shop;
  await q("INSERT INTO nwg_lag (club_id, team_id, team_name, league_id, league_name) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (club_id) DO UPDATE SET team_name = EXCLUDED.team_name", [p.clubId, s.teamId, s.teamName, s.leagueId, s.leagueName]);
  const idn = await idnEfterUppladdning(p.id, k.byggd.referens, k.byggd.underlag.nr, u.svar, aktiv);
  if (idn) await q("UPDATE nwg_styles SET style_id = $2, config_id = $3 WHERE club_product_id = $1", [p.id, idn.styleId, idn.configId]);
  await logga({ handelse: "nwg_mottagen", vem: NEW_WAVE, clubProductId: p.id, detalj: { referens: k.byggd.referens, aktiv, ...(idn ? { styleId: idn.styleId } : {}) } });
  return "klar";
}

/** Stänger av eller slår på en uppladdad stil hos New Wave. Raden behöver inte ha kvar sin klubbprodukt. */
async function sattAktiv(clubProductId: string, aktiv: boolean, f: Forsok): Promise<Klar> {
  const [r] = await q("SELECT referens, produktnummer, sent_at FROM nwg_styles WHERE club_product_id = $1", [clubProductId]);
  if (!r?.sent_at) return "klar";
  try {
    const svar = await nwgSetActive(String(r.referens), String(r.produktnummer), aktiv, f);
    // Svaret har produktens styleId, också för en produkt som aldrig varit påslagen.
    const idn = nwgIdn(svar.body, String(r.produktnummer));
    await q(
      `UPDATE nwg_styles SET aktiv = $2, aktiv_at = now(), nw_fel = NULL, av_skal = CASE WHEN $2 THEN NULL ELSE av_skal END,
         style_id = COALESCE($3, style_id), config_id = COALESCE($4, config_id) WHERE club_product_id = $1`,
      [clubProductId, aktiv, idn?.styleId ?? null, idn?.configId ?? null],
    );
    await logga({ handelse: aktiv ? "nwg_aktiv" : "nwg_avstangd", vem: NEW_WAVE, clubProductId });
    return "klar";
  } catch (e) {
    if (!(e instanceof NwgFel)) throw e;
    f.pausMs = e.pausMs;
    const text = (nwgFelrader(e.svar).join(" · ") || e.message).slice(0, 1000);
    // En avstängning som följde av att produkten togs ur shoppen och inte gick igenom begärs inte om i all evighet.
    await q("UPDATE nwg_styles SET nw_fel = $2, av_skal = CASE WHEN $3 AND av_skal = 'borttagen' THEN 'misslyckad' ELSE av_skal END WHERE club_product_id = $1", [clubProductId, text, !aktiv && !e.igen]);
    return e.igen ? "igen" : "klar";
  }
}

// ── Begäran och kön ─────────────────────────────────────────────────────────

/** En begäran som inte blivit utförd på så här länge släpps, så att inget gammalt skickas när uppladdningen slås på igen. */
const GAMMAL_H = 24;
/** Så länge är en stil låst av den som arbetar med den. */
const LAS_MIN = 10;

/**
 * Begär kontroll, uppladdning, avstängning eller påslagning för designernas stilar, eller för enstaka stilar. Kön
 * utför det. Kontroll och uppladdning gäller bara stilar som är byggda utan anmärkning och vars produkt är
 * publicerad – och bara dem det finns något att göra för: en stil som New Wave redan godkänt med samma innehåll
 * kontrolleras inte igen, och en som redan ligger där med samma innehåll laddas inte upp igen. Avstängning och
 * påslagning gäller bara stilar som ligger hos New Wave. Utan urval begärs ingenting.
 */
export async function begar(f: { bolag: Bolag; designIds?: string[]; ids?: string[]; vem?: string }, vad: Begaran): Promise<{ begarda: number; skal?: string }> {
  const lage = nwgLage();
  if (vad === "kontroll" ? !lage.kontrollerar : !lage.skickar) return { begarda: 0, skal: vad === "kontroll" ? "Kontrollen hos New Wave är avstängd." : "Uppladdningen till New Wave är avstängd." };
  const [designer, ids] = [f.designIds?.length ? f.designIds : null, f.ids?.length ? f.ids : null];
  if (!designer && !ids) return { begarda: 0, skal: "Välj en kollektion eller en produkt." };
  const villkor =
    vad === "av"
      ? "sent_at IS NOT NULL AND aktiv IS DISTINCT FROM false"
      : vad === "pa"
        ? "sent_at IS NOT NULL AND aktiv = false"
        : `status = 'förberedd' AND version >= ${NWG_VERSION} AND EXISTS (SELECT 1 FROM club_products c WHERE c.id = nwg_styles.club_product_id AND c.status = 'publicerad') AND ${
            vad === "kontroll" ? "NOT (kontroll_ok IS TRUE AND kontroll_finger IS NOT DISTINCT FROM fingeravtryck)" : "NOT (sent_at IS NOT NULL AND sent_finger IS NOT DISTINCT FROM fingeravtryck)"
          }`;
  const rows = await q(
    `UPDATE nwg_styles SET begard = $3, begard_at = now(), begard_av = $5, forsok = 0, nasta_at = NULL, last_till = NULL, av_skal = CASE WHEN $3 = 'av' THEN 'craft' ELSE av_skal END
     WHERE ($1::text[] IS NULL OR design_id = ANY($1)) AND ($2::text[] IS NULL OR club_product_id = ANY($2)) AND ${villkor} AND ${iBolag(4)} RETURNING club_product_id`,
    [designer, ids, vad, f.bolag, f.vem?.slice(0, 120) ?? null],
  );
  return { begarda: rows.length };
}

/** Avbryter det som är begärt och inte utfört för designerna eller stilarna. */
export async function avbrytBegarda(f: { bolag: Bolag; designIds?: string[]; ids?: string[] }): Promise<number> {
  const [designer, ids] = [f.designIds?.length ? f.designIds : null, f.ids?.length ? f.ids : null];
  if (!designer && !ids) return 0;
  return (await q(`UPDATE nwg_styles SET begard = NULL, nasta_at = NULL, last_till = NULL, forsok = 0 WHERE begard IS NOT NULL AND ($1::text[] IS NULL OR design_id = ANY($1)) AND ($2::text[] IS NULL OR club_product_id = ANY($2)) AND ${iBolag(3)} RETURNING club_product_id`, [designer, ids, f.bolag])).length;
}

/**
 * En produkt som tagits ur shoppen (eller vars design dragits tillbaka) stängs av hos New Wave, och slås på igen om
 * den publiceras på nytt. En produkt som Craft stängt av för hand rörs inte. Bara med uppladdningen påslagen.
 */
async function foljShoppen(): Promise<void> {
  if (!nwgLage().skickar) return;
  const finns = `EXISTS (SELECT 1 FROM club_products c WHERE c.id = s.club_product_id AND c.status = 'publicerad')`;
  await q(`UPDATE nwg_styles s SET begard = 'av', begard_at = now(), begard_av = 'Plattformen', forsok = 0, nasta_at = NULL, av_skal = 'borttagen' WHERE s.sent_at IS NOT NULL AND s.aktiv IS DISTINCT FROM false AND s.begard IS NULL AND s.av_skal IS DISTINCT FROM 'misslyckad' AND NOT ${finns}`);
  await q(`UPDATE nwg_styles s SET begard = 'pa', begard_at = now(), begard_av = 'Plattformen', forsok = 0, nasta_at = NULL WHERE s.sent_at IS NOT NULL AND s.aktiv = false AND s.av_skal = 'borttagen' AND s.begard IS NULL AND ${finns}
    AND NOT EXISTS (SELECT 1 FROM designs d JOIN bolag_publicering p ON p.company_id = d.company_id WHERE d.id = s.design_id AND p.kanal = 'newwave' AND NOT p.pa)`);
}

/** Utför en begäran för en stil och bokför utfallet: klar, eller ett nytt försök senare. */
async function utfor(clubProductId: string, vad: Begaran): Promise<void> {
  const [rad] = await q("SELECT s.forsok, s.begard_av, d.company_id FROM nwg_styles s LEFT JOIN designs d ON d.id = s.design_id WHERE s.club_product_id = $1", [clubProductId]);
  const r: Forsok = { kvar: Math.max(1, MAX_FORSOK - Number(rad?.forsok ?? 0)) };
  const companyId = rad?.company_id ? String(rad.company_id) : undefined;
  await iSammanhang({ vem: rad?.begard_av ? String(rad.begard_av) : "Plattformen", anledning: ANLEDNING[vad], companyId, clubProductId }, () => utforMed(clubProductId, vad, r, companyId));
}

const ANLEDNING: Record<Begaran, string> = { kontroll: "Kontroll", uppladdning: "Uppladdning", av: "Avstängning", pa: "Påslagning" };

async function utforMed(clubProductId: string, vad: Begaran, r: Forsok, companyId?: string): Promise<void> {
  let klar: Klar;
  try {
    if (vad === "av" || vad === "pa") klar = await sattAktiv(clubProductId, vad === "pa", r);
    else {
      const p = await getClubProduct(clubProductId, null);
      // Produkten finns inte kvar eller är inte publicerad längre: det finns inget att kontrollera eller ladda upp.
      if (!p || p.status !== "publicerad") klar = "klar";
      else klar = vad === "kontroll" ? (await kontrollera(p, r)).klar : await laddaUpp(p, r);
    }
  } catch (e) {
    const text = e instanceof Error ? e.message : "Okänt fel";
    console.error(`nwg/stil ${clubProductId}: ${vad} misslyckades –`, text);
    await q("UPDATE nwg_styles SET nw_fel = $2 WHERE club_product_id = $1", [clubProductId, text.slice(0, 1000)]);
    r.kvar--;
    klar = "igen";
  }
  const larmnyckel = `nwg-sandning:${clubProductId}`;
  if (klar === "klar") {
    await q("UPDATE nwg_styles SET begard = NULL, begard_av = NULL, forsok = 0, nasta_at = NULL, last_till = NULL WHERE club_product_id = $1", [clubProductId]);
    return larmKlart(larmnyckel);
  }
  // Nytt försök om 2, 4 eller 8 minuter, och aldrig innan New Waves väntetid är ute. Efter fyra försök, inräknat dem
  // som gjordes direkt, ges det upp: felet står kvar på stilen och läggs fram som ett larm.
  const forsok = MAX_FORSOK - Math.max(0, r.kvar);
  if (r.kvar > 0) {
    const vantaMs = Math.max(forsok ? 2 ** forsok * 60_000 : 0, r.pausMs ?? 0, 1000);
    await q("UPDATE nwg_styles SET forsok = $2, last_till = NULL, nasta_at = now() + make_interval(secs => $3) WHERE club_product_id = $1", [clubProductId, forsok, Math.ceil(vantaMs / 1000)]);
    return;
  }
  const [gav] = await q("UPDATE nwg_styles SET forsok = $2, last_till = NULL, begard = NULL, begard_av = NULL, nasta_at = NULL WHERE club_product_id = $1 RETURNING nw_fel, design_id", [clubProductId, forsok]);
  await larma(larmnyckel, `${ANLEDNING[vad]} hos New Wave gick inte igenom efter ${MAX_FORSOK} försök: ${String(gav?.nw_fel ?? "okänt fel")}`, { companyId, lank: `/newwave/craft/integration?design=${String(gav?.design_id ?? "")}` });
}

type Korning = { gjorda: number; kvar: number };
const pagar = globalThis as unknown as { nwgBegarda?: Promise<Korning> | null };

/**
 * Kön: utför det som är begärt hos New Wave, två stilar åt gången, tills tiden är slut. Varje stil låses medan den
 * arbetas med, så att två processer inte skickar samma. En körning åt gången per process: den som kommer medan en
 * körning pågår får samma resultat.
 */
export function korBegarda(o: { maxMs?: number } = {}): Promise<Korning> {
  pagar.nwgBegarda ??= kor(o).finally(() => (pagar.nwgBegarda = null));
  return pagar.nwgBegarda;
}

async function kor(o: { maxMs?: number }): Promise<Korning> {
  const slut = Date.now() + (o.maxMs ?? 25_000);
  // En begäran som väntat för att New Wave bett oss vänta släpps inte: den ska hinna göras när väntetiden är ute.
  await q(
    `UPDATE nwg_styles SET begard = NULL, nasta_at = NULL, last_till = NULL, forsok = 0 WHERE begard IS NOT NULL AND begard_at < now() - make_interval(hours => $1)
       AND NOT EXISTS (SELECT 1 FROM koppling_lage WHERE nyckel = 'nwg-paus:api' AND to_timestamp((varde->>'till')::bigint / 1000.0) > now() - interval '1 hour')`,
    [GAMMAL_H],
  );
  await foljShoppen();
  let gjorda = 0;
  // Utan kontrollen påslagen görs ingenting: det begärda ligger kvar tills det släpps som gammalt.
  // Har New Wave bett oss vänta längre än ett anrop väntar vilar hela kön tills tiden är ute.
  while (nwgLage().kontrollerar && Date.now() < slut && (await pausKvar("api")) <= 60_000) {
    const rader = await q(
      `UPDATE nwg_styles SET last_till = now() + make_interval(mins => $2) WHERE club_product_id IN (
         SELECT club_product_id FROM nwg_styles
         WHERE begard IS NOT NULL AND (nasta_at IS NULL OR nasta_at <= now()) AND (last_till IS NULL OR last_till < now())
         ORDER BY begard_at, club_product_id LIMIT $1 FOR UPDATE SKIP LOCKED)
       RETURNING club_product_id, begard`,
      [2, LAS_MIN],
    );
    if (!rader.length) break;
    await Promise.all(rader.map((r) => utfor(String(r.club_product_id), r.begard as Begaran)));
    gjorda += rader.length;
  }
  const [{ n }] = await q("SELECT count(*)::int AS n FROM nwg_styles WHERE begard IS NOT NULL");
  return { gjorda, kvar: Number(n) };
}

// ── Avstämningen mot katalogen ──────────────────────────────────────────────

export type AvstamdRad = { clubProductId: string; referens: string; produktnummer: string; styleId?: string };
export type Avstamning = {
  /** Produkter i New Waves katalog för butiken, alla källor. */
  iKatalogen: number;
  /** Våra uppladdade stilar, och hur många av dem som ligger som vår tabell säger. */
  uppladdade: number;
  stammer: number;
  /** Påslagna enligt vår tabell, men inte i katalogen. */
  saknas: AvstamdRad[];
  /** Avstängda enligt vår tabell, men synliga i katalogen. */
  synliga: AvstamdRad[];
  /** Uppladdade utan känt id hos New Wave: går inte att stämma av förrän de stängts av eller slagits på en gång. */
  utanId: AvstamdRad[];
  /** I katalogen under en av våra klubbar, men okända i vår tabell. */
  okanda: { styleId: string; klubb: string }[];
  /** Kanalernas butiker vars katalog inte gick att läsa. */
  olasta: string[];
};

/** Butikens hela katalog hos New Wave: stilens id → klubbens id. */
async function lasKatalogen(butik: string): Promise<Map<string, string>> {
  const ut = new Map<string, string>();
  for (let sida = 1; sida <= 2000; sida++) {
    const svar = await nwgGet<{ totalPages?: number; items?: { styleId?: unknown; hierarchy?: { club?: { id?: unknown } } }[] }>(`/catalog/products?shop=${encodeURIComponent(butik)}&page=${sida}&pageSize=100`);
    for (const it of svar.items ?? []) if (typeof it.styleId === "string" && it.styleId) ut.set(it.styleId, typeof it.hierarchy?.club?.id === "string" ? it.hierarchy.club.id : "");
    if (!svar.items?.length || sida >= (svar.totalPages ?? 1)) break;
  }
  return ut;
}

/**
 * Stämmer av vår tabell mot New Waves katalog (`GET /catalog/products`, bara läsning – går också med uppladdningen
 * avstängd). Katalogen visar bara påslagna produkter, och det finns inget anrop som listar de avstängda: en avstängd
 * produkt stämmer alltså när den inte finns där. En produkt känns igen på `styleId`.
 *
 * Med `bolag` läses och räknas bara bolagets butiker och produkter; utan gäller det alla (den dagliga avläsningen).
 * Går en kanals butik inte att läsa lämnas dess produkter som de var, och de andra stäms av ändå. Går miljöns egen
 * butik inte att läsa kastas felet.
 */
export async function stamAvKatalogen(bolag: string | null = null): Promise<Avstamning> {
  // Databasens klocka före läsningen: en produkt som slås av eller på medan katalogen läses ska inte flaggas.
  const [{ fran }] = await q("SELECT now()::text AS fran");
  const standard = nwgLage().butik;
  const katalog = new Map<string, string>();
  const olasta: string[] = [];
  for (const butik of await nwgButiker(standard)) {
    if (bolag && butik.companyId && butik.companyId !== bolag) continue;
    try {
      const sidor = await iSammanhang(butik.companyId ? { companyId: butik.companyId } : {}, () => lasKatalogen(butik.id));
      for (const [styleId, klubb] of sidor) katalog.set(styleId, klubb);
    } catch (e) {
      if (butik.id === standard || (e instanceof NwgFel && e.vilar)) throw e;
      console.error("nwg/avstämning", butik.id, e instanceof Error ? e.message : e);
      olasta.push(butik.id);
    }
  }
  // Produkterna i en butik som inte gick att läsa vet vi inget nytt om, om de inte syntes i en annan.
  const kant = "(NOT (COALESCE(s.data->'shop'->>'shopId', '') = ANY($2)) OR s.style_id = ANY($3))";
  const rader = await q(
    `SELECT s.club_product_id, s.referens, s.produktnummer, s.style_id, s.aktiv FROM nwg_styles s JOIN designs d ON d.id = s.design_id
     WHERE s.sent_at IS NOT NULL AND ($1::text IS NULL OR d.company_id = $1) AND ${kant} ORDER BY s.referens, s.produktnummer`,
    [bolag, olasta, [...katalog.keys()]],
  );
  const rad = (r: Record<string, unknown>): AvstamdRad => ({ clubProductId: String(r.club_product_id), referens: String(r.referens), produktnummer: String(r.produktnummer), ...(r.style_id ? { styleId: String(r.style_id) } : {}) });
  const ut: Avstamning = { iKatalogen: katalog.size, uppladdade: rader.length, stammer: 0, saknas: [], synliga: [], utanId: [], okanda: [], olasta };
  // Alla bolags stilar är kända, också när bara det egna bolaget stäms av.
  const vara = new Set((await q("SELECT style_id FROM nwg_styles WHERE style_id IS NOT NULL")).map((r) => String(r.style_id)));
  // Det lästa läget sparas per stil, så att skillnaden mot vårt syns i översikten utan ett nytt anrop.
  await q("UPDATE nwg_styles SET nw_aktiv = CASE WHEN style_id IS NULL THEN NULL ELSE style_id = ANY($1) END, nw_last_at = $3::timestamptz WHERE club_product_id = ANY($2) AND sent_at IS NOT NULL", [[...katalog.keys()], rader.map((r) => String(r.club_product_id)), fran]);
  for (const r of rader) {
    if (!r.style_id) {
      ut.utanId.push(rad(r));
      continue;
    }
    const finns = katalog.has(String(r.style_id));
    if (finns === (r.aktiv !== false)) ut.stammer++;
    else (finns ? ut.synliga : ut.saknas).push(rad(r));
  }
  const lag = new Set((await q("SELECT team_id FROM nwg_lag")).map((r) => String(r.team_id)));
  for (const [styleId, klubb] of katalog) if (klubb && lag.has(klubb) && !vara.has(styleId)) ut.okanda.push({ styleId, klubb });
  return ut;
}
