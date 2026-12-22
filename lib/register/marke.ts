import { createHash } from "node:crypto";
import { ConvertError } from "@/lib/newwave/wordmark/convert";
import { query, tx } from "@/lib/poc/db";
import { glomProfiler } from "./profil";
import { markeTillVektor, type VektorMarke } from "./vektor";

/**
 * Klubbmärkena som laddats upp i klubbregistret (New Waves krav U2 2.1 och U1 5.4.1/5.4.3): originalet, vektorn som
 * trycks (./vektor.ts, utan AI) och vem som bekräftade rätten att använda märket. Rätten bekräftas på servern: utan
 * `ratt` sparas ingenting. Ett märke används i flödet först när klubben är godkänd med det (./klubbar.ts godkannKlubb).
 *
 * Nyckeln är ett fingeravtryck av originalet, så ett märke ändras aldrig: en ny fil är ett nytt märke, och produkter
 * som ritats med det förra ritas likadant också sedan klubben fått ett nytt.
 */

export type Marke = {
  hash: string;
  clubId: string;
  /** Går att trycka: märket finns som vektor. */
  vektor: boolean;
  metod: "vektor" | "omritad" | "";
  avvikelse: number | null;
  farger: string[];
  /** Varför märket inte blev vektor. */
  problem?: string;
  rattAv: string;
  rattAt: string;
  godkantAv?: string;
  godkantAt?: string;
};

export const MAX_MARKE = 10_000_000;
export const RATT_KRAVS = "Bekräfta att klubben har gett er rätt att använda märket.";
const HASH = /^[0-9a-f]{16}$/;
export const arMarkesHash = (v: unknown): v is string => typeof v === "string" && HASH.test(v);

const typAv = (b: Buffer, uppgiven: string): string => {
  if (b.subarray(0, 4).toString("latin1") === "\x89PNG") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (b.subarray(0, 1024).includes("%PDF")) return "application/pdf";
  return /svg/.test(uppgiven) || b.subarray(0, 2000).includes("<svg") ? "image/svg+xml" : "application/octet-stream";
};

const tillMarke = (r: Record<string, unknown>): Marke => ({
  hash: String(r.hash),
  clubId: String(r.club_id),
  vektor: Boolean(r.vektor),
  metod: (r.method as Marke["metod"]) ?? "",
  avvikelse: r.mismatch === null || r.mismatch === undefined ? null : Number(r.mismatch),
  farger: Array.isArray(r.colors) ? (r.colors as string[]) : [],
  ...(r.problem ? { problem: String(r.problem) } : {}),
  rattAv: String(r.rights_by),
  rattAt: new Date(r.rights_at as string).toISOString(),
  ...(r.approved_by ? { godkantAv: String(r.approved_by) } : {}),
  ...(r.approved_at ? { godkantAt: new Date(r.approved_at as string).toISOString() } : {}),
});
const KOL = "hash, club_id, (svg IS NOT NULL) AS vektor, method, mismatch, colors, problem, rights_by, rights_at, approved_by, approved_at";

export type NyttMarke = { marke: Marke } | { fel: string };

/**
 * Lägger ett märke på klubben: vektoriserar det, sparar originalet och vektorn med vem som bekräftade rätten, och
 * lämnar klubben till granskning. Går filen att läsa men inte att göra till vektor sparas den ändå som bild, med
 * skälet – klubben går då inte att välja förrän den fått en bättre fil.
 */
export async function laggMarke(clubId: string, bytes: Buffer, uppgivenTyp: string, vem: { userId: string; ratt: boolean }): Promise<NyttMarke> {
  if (!vem.ratt) return { fel: RATT_KRAVS };
  if (!bytes.length) return { fel: "Välj en fil med märket." };
  if (bytes.length > MAX_MARKE) return { fel: "Märket är för stort (högst 10 MB)." };
  const typ = typAv(bytes, uppgivenTyp);
  let v: VektorMarke | null = null;
  let problem: string | null = null;
  try {
    v = await markeTillVektor(bytes);
  } catch (e) {
    if (!(e instanceof ConvertError)) console.error("register/marke", clubId, e instanceof Error ? e.message : e);
    problem = e instanceof ConvertError ? e.message : "Filen går inte att läsa. Välj SVG, PDF, PNG eller JPG.";
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(typ)) return { fel: problem };
  }
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  const svar = await tx(async (db) => {
    const [k] = await query<{ status: string; colors: unknown; reg_colors: unknown }>("SELECT status, colors, reg_colors FROM club_registry WHERE club_id = $1 FOR UPDATE", [clubId], db);
    if (!k) return null;
    await sparaGamlaBilden(clubId, db);
    const [r] = await query(
      `INSERT INTO club_marks (hash, club_id, original, original_type, svg, png, method, mismatch, colors, problem, rights_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
       ON CONFLICT (club_id, hash) DO UPDATE SET rights_by = EXCLUDED.rights_by, rights_at = now(),
         -- Samma fil igen: gick den inte att göra till vektor då men nu, sparas vektorn. En vektor som finns ändras aldrig.
         svg = coalesce(club_marks.svg, EXCLUDED.svg), png = CASE WHEN club_marks.svg IS NULL THEN EXCLUDED.png ELSE club_marks.png END,
         method = CASE WHEN club_marks.svg IS NULL THEN EXCLUDED.method ELSE club_marks.method END,
         mismatch = CASE WHEN club_marks.svg IS NULL THEN EXCLUDED.mismatch ELSE club_marks.mismatch END,
         colors = CASE WHEN club_marks.svg IS NULL THEN EXCLUDED.colors ELSE club_marks.colors END,
         problem = CASE WHEN club_marks.svg IS NULL THEN EXCLUDED.problem ELSE club_marks.problem END
       RETURNING ${KOL}`,
      [hash, clubId, bytes, typ, v?.svg ?? null, v?.png ?? null, v?.metod ?? "", v?.avvikelse ?? null, JSON.stringify(v?.farger ?? []), problem, vem.userId],
      db,
    );
    // En klubb utan färger får märkets, som förslag till den som granskar.
    const utanFarger = !(Array.isArray(k.colors) && k.colors.length) && !(Array.isArray(k.reg_colors) && k.reg_colors.length);
    const forslag = utanFarger && v ? await fargerUr(v) : [];
    await frysGodkant(clubId, db);
    await query(
      `UPDATE club_registry SET logo = $2, logo_type = $3, mark_hash = $4, mark_url = NULL, colors = coalesce($5::jsonb, colors),
         status = CASE WHEN status = 'godkand' THEN 'andrad' ELSE status END, updated_by = $6, updated_at = now() WHERE club_id = $1`,
      [clubId, /^image\//.test(typ) ? bytes : v!.png, /^image\//.test(typ) ? typ : "image/png", hash, forslag.length ? JSON.stringify(forslag) : null, vem.userId],
      db,
    );
    await query("INSERT INTO club_registry_log (club_id, action, user_id, changes) VALUES ($1, 'marke', $2, $3)", [clubId, vem.userId, JSON.stringify({ marke: hash, rattBekraftad: true, metod: v?.metod ?? "bild", ...(problem ? { problem } : {}) })], db);
    return tillMarke(r);
  });
  glomProfiler();
  minne.delete(`${clubId}/${hash}`);
  return svar ? { marke: svar } : { fel: "Klubben finns inte." };
}

/**
 * Märket för en ny kund i ett förslag (lib/forslag/nykund.ts), som inte finns i registret: samma omvandling och samma
 * bekräftelse av rätten. Det blir registrets först när kunden läggs in där, och då granskas det som andra märken.
 */
export async function laggKundmarke(kundId: string, bytes: Buffer, uppgivenTyp: string, vem: { userId: string; ratt: boolean }): Promise<{ hash: string; farger: string[] } | { fel: string }> {
  if (!vem.ratt) return { fel: RATT_KRAVS };
  if (!bytes.length) return { fel: "Välj en fil med märket." };
  if (bytes.length > MAX_MARKE) return { fel: "Märket är för stort (högst 10 MB)." };
  const typ = typAv(bytes, uppgivenTyp);
  let v: VektorMarke | null = null;
  let problem: string | null = null;
  try {
    v = await markeTillVektor(bytes);
  } catch (e) {
    problem = e instanceof ConvertError ? e.message : "Filen går inte att läsa. Välj SVG, PDF, PNG eller JPG.";
    if (!/^image\/(png|jpeg|webp)$/.test(typ)) return { fel: problem };
  }
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  await query(
    `INSERT INTO club_marks (hash, club_id, original, original_type, svg, png, method, mismatch, colors, problem, rights_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11) ON CONFLICT (club_id, hash) DO UPDATE SET rights_by = EXCLUDED.rights_by, rights_at = now()`,
    [hash, kundId, bytes, typ, v?.svg ?? null, v?.png ?? null, v?.metod ?? "", v?.avvikelse ?? null, JSON.stringify(v?.farger ?? []), problem, vem.userId],
  );
  return { hash, farger: v ? await fargerUr(v) : [] };
}

/** Originalet till kundens märke och vem som bekräftade rätten, när kunden läggs in i registret. */
export async function kundmarket(kundId: string, hash: string): Promise<{ bytes: Buffer; typ: string; rattAv: string } | null> {
  const [r] = await query<{ original: Buffer; original_type: string; rights_by: string }>("SELECT original, original_type, rights_by FROM club_marks WHERE club_id = $1 AND hash = $2", [kundId, hash]);
  return r ? { bytes: r.original, typ: r.original_type, rattAv: r.rights_by } : null;
}

/**
 * Ett märke som laddades upp innan märkena sparades för sig (club_marks) finns bara på raden. Det sparas som bild innan
 * det nya tar dess plats: är klubben godkänd med det fortsätter det att gälla tills det nya godkänns, och går att få tillbaka.
 */
async function sparaGamlaBilden(clubId: string, db: Parameters<typeof query>[2]) {
  const [r] = await query<{ logo: Buffer; logo_type: string }>("SELECT logo, logo_type FROM club_registry WHERE club_id = $1 AND mark_hash IS NULL AND logo IS NOT NULL AND logo_type IS NOT NULL", [clubId], db);
  if (!r) return;
  const hash = createHash("sha256").update(r.logo).digest("hex").slice(0, 16);
  await query(
    `INSERT INTO club_marks (hash, club_id, original, original_type, problem, rights_by, approved_by, approved_at)
     SELECT $2, club_id, logo, logo_type, 'Märket finns bara som bild.', coalesce(updated_by, ''), approved_by, approved_at FROM club_registry WHERE club_id = $1 ON CONFLICT (club_id, hash) DO NOTHING`,
    [clubId, hash],
    db,
  );
  await query(
    `UPDATE club_registry SET mark_hash = $2, approved = CASE WHEN approved->>'logga' = 'true' AND approved->>'marke' IS NULL THEN approved || jsonb_build_object('marke', $2::text) ELSE approved END WHERE club_id = $1`,
    [clubId, hash],
    db,
  );
}

/** Märkets färger som de står i vektorn, de största först, högst fyra – ett förslag när klubben saknar färger. */
async function fargerUr(v: VektorMarke): Promise<string[]> {
  const [{ crestColors, paletteOf }, { deltaE }] = await Promise.all([import("@/lib/scarfClub"), import("@/lib/scarf")]);
  const ut: string[] = [];
  for (const { hex } of paletteOf(await crestColors(v.png))) {
    const narmast = [...v.farger].sort((x, y) => deltaE(x, hex) - deltaE(y, hex))[0];
    if (narmast && deltaE(narmast, hex) < 14 && !ut.includes(narmast)) ut.push(narmast);
  }
  return ut.slice(0, 4);
}

/**
 * Sparar uppgifterna som gäller innan en godkänd klubb ändras, när de inte redan är sparade (klubbar som godkändes
 * innan `approved` fanns). Den godkända profilen fortsätter då att gälla medan ändringen väntar på granskning.
 */
export async function frysGodkant(clubId: string, db: Parameters<typeof query>[2]) {
  const { GODKANT_JSON } = await import("./profil");
  await query(`UPDATE club_registry SET approved = ${GODKANT_JSON} WHERE club_id = $1 AND status = 'godkand' AND approved IS NULL`, [clubId], db);
}

/** Märket med nyckeln, eller klubbens nuvarande (det senast uppladdade). */
export async function hamtaMarke(clubId: string, hash?: string): Promise<Marke | null> {
  const [r] = await query(`SELECT ${KOL} FROM club_marks WHERE club_id = $1 AND hash = coalesce($2, (SELECT mark_hash FROM club_registry WHERE club_id = $1))`, [clubId, hash ?? null]);
  return r ? tillMarke(r) : null;
}

type Filer = { svg: string | null; png: Buffer | null; original: Buffer; typ: string };
const minne = new Map<string, Promise<Filer | null>>();

/** Märkets filer. Ett märke ändras aldrig, så de senaste hålls i minnet åt mockuperna. */
export function markesFiler(clubId: string, hash: string): Promise<Filer | null> {
  const nyckel = `${clubId}/${hash}`;
  let hit = minne.get(nyckel);
  if (!hit) {
    hit = query<{ svg: string | null; png: Buffer | null; original: Buffer; original_type: string }>("SELECT svg, png, original, original_type FROM club_marks WHERE club_id = $1 AND hash = $2", [clubId, hash]).then(([r]) => (r ? { svg: r.svg, png: r.png, original: r.original, typ: r.original_type } : null));
    minne.set(nyckel, hit);
    if (minne.size > 60) minne.delete(minne.keys().next().value!);
    hit.then((v) => v ?? minne.delete(nyckel)).catch(() => minne.delete(nyckel));
  }
  return hit;
}
