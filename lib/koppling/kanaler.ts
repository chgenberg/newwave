import { createHash } from "node:crypto";
import { STANDARD_BUTIK } from "@/lib/nwg/config";
import { newId, newToken, query, tx } from "@/lib/poc/db";

/**
 * Försäljningskanalerna: vart bolagets godkända produkter går, och vilken adress som ställs ut för klubbens shop.
 *
 * - `newwave`: en butik hos New Wave (`shop` i deras API). Utan kanal används den butik som står i miljön
 *   (`NWG_SHOP_ID`), precis som förut. En kanal som gäller alla kampanjer ersätter den för bolaget, och en kanal där
 *   kampanjen är vald går före.
 * - `flode`: ett produktflöde som en annan webbshop hämtar, som JSON med kanalens egen nyckel eller som en CSV-fil i
 *   Shopifys format (lib/koppling/flode.ts).
 *
 * Kanalens adress (`lank`) är mönstret för klubbens shop, till exempel `https://shop.exempel.se/{klubb}`; en klubb kan ha
 * en egen adress. QR-koderna och länkarna i klubbens material använder den. Utan kanal med adress gäller dagens adress.
 *
 * Nyckeln sparas bara som hash. Den visas en gång, när den skapas.
 */

export type KanalTyp = "newwave" | "flode";
export const KANALTYPER = ["newwave", "flode"] as const;

export type Kanal = {
  id: string;
  companyId: string;
  namn: string;
  typ: KanalTyp;
  /** Butikens id och namn hos New Wave (`newwave`). */
  butikId: string | null;
  butikNamn: string | null;
  /** Gäller alla bolagets kampanjer, inte bara de valda. */
  alla: boolean;
  aktiv: boolean;
  lank: string | null;
  /** Nyckelns fyra sista tecken, när kanalen har en nyckel. */
  nyckelSlut: string | null;
  hamtadAt: string | null;
  designer: string[];
  /** Egna adresser per klubb: klubbens id → adress. */
  lankar: Record<string, string>;
};

/** Ett fel som ska visas för den som ändrar kanalen. */
export class KanalFel extends Error {}

const nyckelHash = (nyckel: string) => createHash("sha256").update(`nw-kanal:${nyckel}`).digest("hex");

const RAD = `k.*, COALESCE((SELECT array_agg(d.design_id ORDER BY d.created_at, d.design_id) FROM kanal_designer d WHERE d.kanal_id = k.id), '{}') AS designer,
  COALESCE((SELECT jsonb_object_agg(l.club_id, l.url) FROM kanal_lankar l WHERE l.kanal_id = k.id), '{}') AS lankar`;

const tillKanal = (r: Record<string, unknown>): Kanal => ({
  id: String(r.id),
  companyId: String(r.company_id),
  namn: String(r.namn),
  typ: r.typ as KanalTyp,
  butikId: (r.butik_id as string | null) ?? null,
  butikNamn: (r.butik_namn as string | null) ?? null,
  alla: Boolean(r.alla),
  aktiv: Boolean(r.aktiv),
  lank: (r.lank as string | null) ?? null,
  nyckelSlut: (r.nyckel_slut as string | null) ?? null,
  hamtadAt: r.hamtad_at ? new Date(r.hamtad_at as Date).toISOString() : null,
  designer: (r.designer as string[]) ?? [],
  lankar: (r.lankar as Record<string, string>) ?? {},
});

export async function kanaler(bolag: string): Promise<Kanal[]> {
  return (await query(`SELECT ${RAD} FROM kanaler k WHERE k.company_id = $1 ORDER BY k.created_at, k.id`, [bolag])).map(tillKanal);
}

export async function kanal(id: string, bolag: string): Promise<Kanal | null> {
  const [r] = await query(`SELECT ${RAD} FROM kanaler k WHERE k.id = $1 AND k.company_id = $2`, [id, bolag]);
  return r ? tillKanal(r) : null;
}

// ── Kontrollen av det som skrivs in ─────────────────────────────────────────

/** Butikens id hos New Wave: bara a–z och siffror, som alla id:n i deras produktträd (NWG_ID i lib/nwg/mappning.ts). */
const BUTIK = /^[a-z0-9]{1,60}$/;

/** En https-adress. Mönstret för alla klubbar ska ha `{klubb}` i sig, annars leder alla klubbars koder till samma sida. */
export function kontrolleraLank(raw: unknown, monster: boolean): string | null {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v.replaceAll("{klubb}", "klubb"));
  } catch {
    throw new KanalFel("Skriv hela adressen, med https:// först.");
  }
  if (u.protocol !== "https:" || u.username || u.password || v.length > 400 || /[\s"'<>\\]/.test(v)) throw new KanalFel("Skriv hela adressen, med https:// först.");
  if (/[{}]/.test(v.replaceAll("{klubb}", ""))) throw new KanalFel("Bara {klubb} går att använda i adressen.");
  if (monster && !v.includes("{klubb}")) throw new KanalFel("Adressen behöver {klubb}, där klubbens id ska stå.");
  if (!monster && v.includes("{klubb}")) throw new KanalFel("Klubbens egen adress ska vara hel, utan {klubb}.");
  return v;
}

export type KanalAndring = { namn?: string; butikId?: string | null; butikNamn?: string | null; alla?: boolean; aktiv?: boolean; lank?: string | null; designer?: string[]; lankar?: Record<string, string> };

function rensa(typ: KanalTyp, a: KanalAndring): KanalAndring {
  const ut: KanalAndring = {};
  if (a.namn !== undefined) {
    const namn = a.namn.trim().slice(0, 80);
    if (!namn) throw new KanalFel("Skriv ett namn på kanalen.");
    ut.namn = namn;
  }
  if (a.butikId !== undefined || a.butikNamn !== undefined) {
    if (typ !== "newwave") throw new KanalFel("Bara en butik hos New Wave har ett butiks-id.");
    if (a.butikId !== undefined) {
      const id = String(a.butikId ?? "").trim().toLowerCase();
      if (!BUTIK.test(id)) throw new KanalFel("Butikens id: bara a–z och siffror, högst 60 tecken.");
      ut.butikId = id;
    }
    if (a.butikNamn !== undefined) ut.butikNamn = String(a.butikNamn ?? "").trim().slice(0, 80) || null;
  }
  if (a.alla !== undefined) ut.alla = Boolean(a.alla);
  if (a.aktiv !== undefined) ut.aktiv = Boolean(a.aktiv);
  if (a.lank !== undefined) ut.lank = kontrolleraLank(a.lank, true);
  if (a.designer !== undefined) ut.designer = [...new Set(a.designer.map(String))].slice(0, 500);
  if (a.lankar !== undefined) {
    const lankar: Record<string, string> = {};
    for (const [klubb, url] of Object.entries(a.lankar).slice(0, 5000)) {
      if (!/^[a-z0-9-]{1,120}$/.test(klubb)) continue;
      const v = kontrolleraLank(url, false);
      if (v) lankar[klubb] = v;
    }
    ut.lankar = lankar;
  }
  return ut;
}

/** Samma butik hos New Wave får inte användas av två bolag: då blandas deras produkter. */
async function butikLedig(butikId: string, bolag: string) {
  if (butikId === STANDARD_BUTIK) return;
  const [annan] = await query("SELECT 1 FROM kanaler WHERE typ = 'newwave' AND butik_id = $1 AND company_id <> $2 LIMIT 1", [butikId, bolag]);
  if (annan) throw new KanalFel("Butikens id används redan av ett annat bolag.");
}

export async function skapaKanal(bolag: string, typ: KanalTyp, a: KanalAndring & { namn: string }, vem: string): Promise<{ kanal: Kanal; nyckel: string | null }> {
  if (!KANALTYPER.includes(typ)) throw new KanalFel("Okänd kanal.");
  const v = rensa(typ, a);
  if (typ === "newwave") {
    if (!v.butikId) throw new KanalFel("Skriv butikens id hos New Wave.");
    await butikLedig(v.butikId, bolag);
  }
  const id = newId("kan");
  const nyckel = typ === "flode" ? nyKod() : null;
  await tx(async (db) => {
    await query("INSERT INTO kanaler (id, company_id, namn, typ, butik_id, butik_namn, alla, lank, nyckel_hash, nyckel_slut, skapad_av) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)", [id, bolag, v.namn, typ, v.butikId ?? null, v.butikNamn ?? null, v.alla ?? false, v.lank ?? null, nyckel ? nyckelHash(nyckel) : null, nyckel?.slice(-4) ?? null, vem], db);
    await sparaVal(db, id, bolag, v);
  });
  return { kanal: (await kanal(id, bolag))!, nyckel };
}

type Db = Parameters<Parameters<typeof tx>[0]>[0];

/** Kampanjerna och klubbarnas adresser. Bara bolagets egna kampanjer går att välja. */
async function sparaVal(db: Db, id: string, bolag: string, v: KanalAndring) {
  if (v.designer) {
    await query("DELETE FROM kanal_designer WHERE kanal_id = $1 AND NOT (design_id = ANY($2))", [id, v.designer], db);
    await query("INSERT INTO kanal_designer (kanal_id, design_id) SELECT $1, id FROM designs WHERE id = ANY($2) AND company_id = $3 ON CONFLICT DO NOTHING", [id, v.designer, bolag], db);
  }
  if (v.lankar) {
    await query("DELETE FROM kanal_lankar WHERE kanal_id = $1", [id], db);
    const klubbar = Object.keys(v.lankar);
    if (klubbar.length) await query("INSERT INTO kanal_lankar (kanal_id, club_id, url) SELECT $1, k, u FROM unnest($2::text[], $3::text[]) AS t(k, u)", [id, klubbar, klubbar.map((k) => v.lankar![k])], db);
  }
}

export async function andraKanal(id: string, bolag: string, a: KanalAndring): Promise<Kanal | null> {
  const nu = await kanal(id, bolag);
  if (!nu) return null;
  const v = rensa(nu.typ, a);
  if (v.butikId) await butikLedig(v.butikId, bolag);
  const har = (k: keyof KanalAndring) => v[k] !== undefined;
  await tx(async (db) => {
    await query(
      `UPDATE kanaler SET namn = COALESCE($3, namn), butik_id = COALESCE($4, butik_id), butik_namn = CASE WHEN $5 THEN $6 ELSE butik_namn END,
         alla = COALESCE($7, alla), aktiv = COALESCE($8, aktiv), lank = CASE WHEN $9 THEN $10 ELSE lank END, updated_at = now()
       WHERE id = $1 AND company_id = $2`,
      [id, bolag, v.namn ?? null, v.butikId ?? null, har("butikNamn"), v.butikNamn ?? null, v.alla ?? null, v.aktiv ?? null, har("lank"), v.lank ?? null],
      db,
    );
    await sparaVal(db, id, bolag, v);
  });
  return kanal(id, bolag);
}

export async function taBortKanal(id: string, bolag: string): Promise<boolean> {
  // En kanal som har tagit emot ordrar stängs av i stället: ordrarna ska gå att följa till sin kanal.
  const [order] = await query("SELECT 1 FROM orders WHERE channel = $1 AND company_id = $2 LIMIT 1", [id, bolag]);
  if (order) throw new KanalFel("Kanalen har ordrar. Stäng av den i stället.");
  return (await query("DELETE FROM kanaler WHERE id = $1 AND company_id = $2 RETURNING id", [id, bolag])).length > 0;
}

// ── Nyckeln ─────────────────────────────────────────────────────────────────

const nyKod = () => `nwk_${newToken()}${newToken()}`;

/** En ny nyckel till flödet; den gamla slutar gälla direkt. */
export async function nyKanalnyckel(id: string, bolag: string): Promise<string | null> {
  const nyckel = nyKod();
  const rader = await query("UPDATE kanaler SET nyckel_hash = $3, nyckel_slut = $4, updated_at = now() WHERE id = $1 AND company_id = $2 AND typ = 'flode' RETURNING id", [id, bolag, nyckelHash(nyckel), nyckel.slice(-4)]);
  return rader.length ? nyckel : null;
}

/** Kanalen som nyckeln hör till, om den är påslagen. */
export async function kanalMedNyckel(nyckel: string | null | undefined): Promise<Kanal | null> {
  if (!nyckel || !/^nwk_[\w-]{20,100}$/.test(nyckel)) return null;
  const [r] = await query(`SELECT ${RAD} FROM kanaler k WHERE k.nyckel_hash = $1 AND k.aktiv AND k.typ = 'flode'`, [nyckelHash(nyckel)]);
  return r ? tillKanal(r) : null;
}

/** Kanalens nyckel ur anropet: `x-api-key` eller `Authorization: Bearer`. */
export const nyckelUr = (req: Request): string | null => req.headers.get("x-api-key") ?? /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;

/**
 * Hör kampanjen till kanalen? Med `alla` gäller bolagets alla kampanjer utom de som skapats i demoläget; en vald
 * kampanj gäller alltid. Parametern är tabellens namn för `designs` (`d`) och kanalens id, bolag och `alla` i ordning.
 */
export const iKanal = (n: { id: number; bolag: number; alla: number }, d = "d") =>
  `(${d}.company_id = $${n.bolag} AND (EXISTS (SELECT 1 FROM kanal_designer kd WHERE kd.kanal_id = $${n.id} AND kd.design_id = ${d}.id) OR ($${n.alla} AND ${d}.source->>'demo' IS DISTINCT FROM 'true')))`;

/** Klubbprodukterna (bland `ids`) som kanalen får visa och sälja: publicerade och i kanalens kampanjer. */
export async function kanalensProdukter(k: Kanal, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rader = await query<{ id: string }>(`SELECT c.id FROM club_products c JOIN designs d ON d.id = c.design_id WHERE c.id = ANY($4) AND c.status = 'publicerad' AND ${iKanal({ id: 1, bolag: 2, alla: 3 })}`, [k.id, k.companyId, k.alla, ids]);
  return new Set(rader.map((r) => r.id));
}

// ── Butiken hos New Wave ────────────────────────────────────────────────────

/** Butiken hos New Wave för kampanjen: kampanjens egen kanal, annars bolagets, annars miljöns (`standard`). */
export async function nwgButikFor(designId: string, standard: string): Promise<{ id: string; namn: string | null; kanalId: string | null }> {
  const [r] = await query<{ id: string; butik_id: string; butik_namn: string | null }>(
    `SELECT k.id, k.butik_id, k.butik_namn FROM kanaler k JOIN designs d ON d.company_id = k.company_id AND d.id = $1
     WHERE k.typ = 'newwave' AND k.aktiv AND k.butik_id IS NOT NULL AND (k.alla OR EXISTS (SELECT 1 FROM kanal_designer kd WHERE kd.kanal_id = k.id AND kd.design_id = d.id))
     ORDER BY EXISTS (SELECT 1 FROM kanal_designer kd WHERE kd.kanal_id = k.id AND kd.design_id = d.id) DESC, k.created_at LIMIT 1`,
    [designId],
  );
  return r ? { id: r.butik_id, namn: r.butik_namn, kanalId: r.id } : { id: standard, namn: null, kanalId: null };
}

/** Alla butiker hos New Wave som är i bruk, för avstämningen mot deras katalog, och bolaget vars kanal butiken är. */
export async function nwgButiker(standard: string): Promise<{ id: string; companyId: string | null }[]> {
  const rader = await query<{ butik_id: string; company_id: string }>("SELECT DISTINCT ON (butik_id) butik_id, company_id FROM kanaler WHERE typ = 'newwave' AND butik_id IS NOT NULL ORDER BY butik_id, created_at");
  return [{ id: standard, companyId: null }, ...rader.filter((r) => r.butik_id !== standard).map((r) => ({ id: r.butik_id, companyId: r.company_id }))];
}

// ── Klubbens shop ───────────────────────────────────────────────────────────

/** Adressen till klubbens shop enligt kanalerna, eller null när ingen är inställd (då gäller dagens adress). */
export function lankUr(lista: Pick<Kanal, "aktiv" | "alla" | "designer" | "lank" | "lankar">[], designId: string, clubId: string): string | null {
  const galler = lista.filter((k) => k.aktiv && (k.alla || k.designer.includes(designId))).sort((a, b) => Number(b.designer.includes(designId)) - Number(a.designer.includes(designId)));
  return galler.find((k) => k.lankar[clubId])?.lankar[clubId] ?? galler.find((k) => k.lank)?.lank?.replaceAll("{klubb}", encodeURIComponent(clubId)) ?? null;
}
