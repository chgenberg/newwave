import sharp from "sharp";
import { z } from "zod";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { glomDesigner, scarfPackage, scarfSpecFor, scarfYta, type ScarfSpec, stickkontroll } from "@/lib/poc/build";
import { type Db, newId, query } from "@/lib/poc/db";
import { getDesign, insertDesign } from "@/lib/poc/store";
import type { Design } from "@/lib/poc/types";
import { nyVersion } from "@/lib/poc/versioner";
import { CELLS } from "@/lib/scarf";
import { iDemominnet } from "@/lib/scarfDemoMinne";
import { deleteFile } from "@/lib/store";
import { type AgentHalsduk, AgentSchema, klubbensNamn, packa, saknadeFiler, type SparadHalsduk, StudioSchema } from "./sparad";

/**
 * Halsdukarna som bolaget sparat ur halsduksagenten och halsduksgeneratorn (krav U1 2.4). De ligger på servern under
 * bolaget: alla i bolaget ser samma lista, och en halsduk går att öppna, ändra, döpa om, kopiera och ta bort. Varje
 * ändring av halsduken är en ny version av den.
 *
 * För att säljas görs halsduken till en design i klubbflödet (`kopplaHalsduk`). Designen och klubbprodukterna bär
 * halsduken som den var då: en senare ändring rör inte det som redan är publicerat förrän någon uppdaterar shopparna.
 */

/** Det som skickas in: agentens halsduk som den är, eller generatorns med maskorna som de skickas till dess stickfil. */
export const HalsdukIn = z.discriminatedUnion("sort", [AgentSchema, StudioSchema.omit({ rutor: true }).extend({ rutor: z.string().max(Math.ceil(CELLS / 3) * 4 + 8) })]);
/** Generatorns foto till porträttet ligger i utkastet: så här stort får hela halsduken vara. */
export const MAX_HALSDUK = 2_500_000;

export type Rapport = { ok: boolean; skal?: string; garner: { hex: string }[]; garnerPerVarv: number };
export type SparadRad = {
  id: string;
  namn: string;
  klubb: string;
  klubbNamn: string;
  sort: SparadHalsduk["sort"];
  version: number;
  rapport: Rapport | null;
  andradAv: string | null;
  updatedAt: string;
  /** Designen i klubbflödet: om den är gjord av halsdukens senaste version, och klubbarna som har någon version av den i sin shop. */
  koppling: { designId: string; aktuell: boolean; klubbar: number; /** Klubbar som har en äldre version än halsduken nu. */ gamla: number } | null;
  /** Halsduken i webbläsarens lista som den sparades från. */
  kalla?: string;
};
export type Fel = { fel: string; status: number };
export const arFel = (x: unknown): x is Fel => Boolean(x && typeof x === "object" && "fel" in x);

const SAKNAS: Fel = { fel: "Halsduken finns inte längre.", status: 404 };
const TAK = 2000;

const RAD = `h.id, h.namn, h.klubb, h.klubb_namn, h.data->>'sort' AS sort, h.data->>'kalla' AS kalla, h.version, h.rapport, h.updated_at, h.design_id, h.design_version, coalesce(u.name, u.email) AS vem, d.name AS design_namn,
  (SELECT count(DISTINCT p.club_id)::int FROM club_products p JOIN designs x ON x.id = p.design_id WHERE p.status = 'publicerad' AND d.id IS NOT NULL AND (x.id = coalesce(d.parent_id, d.id) OR x.parent_id = coalesce(d.parent_id, d.id))) AS klubbar,
  (SELECT count(DISTINCT p.club_id)::int FROM club_products p JOIN designs x ON x.id = p.design_id WHERE p.status = 'publicerad' AND d.id IS NOT NULL AND (x.id = coalesce(d.parent_id, d.id) OR x.parent_id = coalesce(d.parent_id, d.id)) AND NOT (x.id = d.id AND h.design_version = h.version)) AS gamla`;
const FRAN = "halsdukar h LEFT JOIN users u ON u.id = h.andrad_av LEFT JOIN designs d ON d.id = h.design_id AND d.company_id = h.company_id";

const tillRad = (r: Record<string, unknown>): SparadRad => ({
  id: String(r.id),
  namn: String(r.namn),
  klubb: String(r.klubb),
  klubbNamn: String(r.klubb_namn),
  sort: r.sort === "studio" ? "studio" : "agent",
  version: Number(r.version),
  rapport: (r.rapport as Rapport | null) ?? null,
  andradAv: r.vem ? String(r.vem) : null,
  updatedAt: new Date(r.updated_at as string).toISOString(),
  koppling: r.design_namn == null ? null : { designId: String(r.design_id), aktuell: Number(r.design_version) === Number(r.version), klubbar: Number(r.klubbar), gamla: Number(r.gamla) },
  ...(r.kalla ? { kalla: String(r.kalla) } : {}),
});

export async function halsdukar(bolag: string): Promise<SparadRad[]> {
  return (await query(`SELECT ${RAD} FROM ${FRAN} WHERE h.company_id = $1 ORDER BY h.updated_at DESC, h.id LIMIT ${TAK}`, [bolag])).map(tillRad);
}

export async function halsduken(id: string, bolag: string): Promise<(SparadRad & { data: SparadHalsduk }) | null> {
  const [r] = await query(`SELECT ${RAD}, h.data FROM ${FRAN} WHERE h.id = $1 AND h.company_id = $2`, [id, bolag]);
  return r ? { ...tillRad(r), data: r.data as SparadHalsduk } : null;
}

export async function halsduksbild(id: string, bolag: string, sida: 0 | 1): Promise<Buffer | null> {
  const [r] = await query<{ bild: Buffer | null }>(`SELECT ${sida ? "baksida" : "framsida"} AS bild FROM halsdukar WHERE id = $1 AND company_id = $2`, [id, bolag]);
  return r?.bild ?? null;
}

/** Halsduken i den form som lagras: generatorns maskor packade, och bara det som hör till halsduken. */
function lagras(h: z.infer<typeof HalsdukIn>): SparadHalsduk | Fel {
  if (h.sort === "agent") return h as AgentHalsduk;
  const maskor = Buffer.from(h.rutor, "base64");
  if (maskor.length !== CELLS || maskor.some((v) => v >= h.palette.length)) return { fel: "Halsdukens maskor går inte att läsa.", status: 400 };
  return { ...h, palette: h.palette.map((c) => c.toUpperCase()), rutor: packa(new Uint8Array(maskor)) };
}

/** Specifikationen som halsduken stickas efter, samma som klubbens produkt får (lib/poc/build.ts). */
async function specFor(namn: string, h: SparadHalsduk, klubbNamn: string): Promise<ScarfSpec> {
  const klubb = { id: h.klubb.replace(/^\w+:/, ""), name: klubbNamn, colors: h.sort === "studio" ? h.palette : [h.idea.colors.ground, h.idea.colors.ink, h.idea.colors.accent], logo: "", county: "", municipality: "", sport: "", registry: h.klubb.startsWith("reg:") };
  return scarfSpecFor({ id: "", name: namn, source: { type: "fil", artUrl: "", halsduk: h }, createdAt: "" }, klubb);
}

/** Stickar halsduken: stickeriets kontroll, och bilderna av de två sidorna. */
async function sticka(namn: string, h: SparadHalsduk, klubbNamn: string): Promise<{ rapport: Rapport; framsida: Buffer; baksida: Buffer } | Fel> {
  if (h.sort === "agent") {
    const saknas = await saknadeFiler(h);
    if (saknas.length) return { fel: `Halsduken saknar ${saknas.join(" och ")}. Gör om den i halsduksagenten.`, status: 409 };
  }
  const spec = await specFor(namn, h, klubbNamn);
  const k = await stickkontroll(spec);
  const [framsida, baksida] = await Promise.all(([0, 1] as const).map(async (sida) => sharp(await scarfYta(spec, 1600, sida)).png({ palette: true, colours: 128 }).toBuffer()));
  return { rapport: { ok: k.ok, ...(k.skal ? { skal: k.skal } : {}), garner: k.garner.map((g) => ({ hex: g.hex })), garnerPerVarv: k.garnerPerVarv }, framsida, baksida };
}

/** Klubbens namn, om halsdukens klubb finns och bolaget får arbeta med den. */
async function klubben(ref: string, bolag: string): Promise<string | Fel> {
  const reg = /^reg:(.+)$/.exec(ref)?.[1];
  if (reg && !(await tillatnaKlubbar(bolag, [reg])).length) return { fel: "Klubben hör inte till bolaget.", status: 403 };
  return (await klubbensNamn(ref)) ?? { fel: "Halsdukens klubb finns inte.", status: 404 };
}

const rensaNamn = (namn: string) => namn.replace(/\s+/g, " ").trim().slice(0, 60);

export async function sparaHalsduk(bolag: string, vem: string, namn: string, inne: z.infer<typeof HalsdukIn>): Promise<SparadRad | Fel> {
  const h = lagras(inne);
  if (arFel(h)) return h;
  const klubbNamn = await klubben(h.klubb, bolag);
  if (arFel(klubbNamn)) return klubbNamn;
  const [{ antal }] = await query<{ antal: number }>("SELECT count(*)::int AS antal FROM halsdukar WHERE company_id = $1", [bolag]);
  if (antal >= TAK) return { fel: "Listan är full. Ta bort halsdukar som inte behövs.", status: 409 };
  const s = await sticka(namn, h, klubbNamn);
  if (arFel(s)) return s;
  const id = newId("hd");
  await query(
    `INSERT INTO halsdukar (id, company_id, namn, klubb, klubb_namn, data, rapport, framsida, baksida, skapad_av, andrad_av)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, (SELECT id FROM users WHERE id = $10), (SELECT id FROM users WHERE id = $10))`,
    [id, bolag, rensaNamn(namn) || klubbNamn, h.klubb, klubbNamn, JSON.stringify(h), JSON.stringify(s.rapport), s.framsida, s.baksida, vem],
  );
  return (await halsduken(id, bolag)) ?? SAKNAS;
}

/**
 * Ändrar namnet, eller halsduken själv: då stickas och kontrolleras den på nytt och får nästa versionsnummer. `version`
 * är versionen som ändringen gjordes på; har någon annan hunnit före sägs det i stället för att skriva över.
 */
export async function andraHalsduk(id: string, bolag: string, vem: string, andring: { namn?: string; halsduk?: z.infer<typeof HalsdukIn>; version?: number }): Promise<SparadRad | Fel> {
  const nu = await halsduken(id, bolag);
  if (!nu) return SAKNAS;
  const namn = andring.namn !== undefined ? rensaNamn(andring.namn) : nu.namn;
  if (!namn) return { fel: "Skriv ett namn.", status: 400 };
  if (!andring.halsduk) {
    await query("UPDATE halsdukar SET namn = $3, andrad_av = (SELECT id FROM users WHERE id = $4), updated_at = now() WHERE id = $1 AND company_id = $2", [id, bolag, namn, vem]);
    return (await halsduken(id, bolag)) ?? SAKNAS;
  }
  const h = lagras(andring.halsduk);
  if (arFel(h)) return h;
  if (h.klubb !== nu.klubb || h.sort !== nu.sort) return { fel: "Halsduken är gjord för en annan klubb.", status: 400 };
  const { kalla } = nu;
  const nya = h.sort === "agent" && kalla ? { ...h, kalla } : h;
  const s = await sticka(namn, nya, nu.klubbNamn);
  if (arFel(s)) return s;
  const [r] = await query(
    `UPDATE halsdukar SET namn = $3, data = $4, rapport = $5, framsida = $6, baksida = $7, version = version + 1, andrad_av = (SELECT id FROM users WHERE id = $8), updated_at = now()
     WHERE id = $1 AND company_id = $2 AND version = $9 RETURNING id`,
    [id, bolag, namn, JSON.stringify(nya), JSON.stringify(s.rapport), s.framsida, s.baksida, vem, andring.version ?? nu.version],
  );
  return r ? ((await halsduken(id, bolag)) ?? SAKNAS) : { fel: "Någon annan har ändrat halsduken. Öppna den igen.", status: 409 };
}

export async function kopieraHalsduk(id: string, bolag: string, vem: string): Promise<SparadRad | Fel> {
  const ny = newId("hd");
  const [r] = await query(
    `INSERT INTO halsdukar (id, company_id, namn, klubb, klubb_namn, data, rapport, framsida, baksida, skapad_av, andrad_av)
     SELECT $3, company_id, left(namn, 52) || ' (kopia)', klubb, klubb_namn, data - 'kalla', rapport, framsida, baksida, (SELECT id FROM users WHERE id = $4), (SELECT id FROM users WHERE id = $4)
     FROM halsdukar WHERE id = $1 AND company_id = $2 RETURNING id`,
    [id, bolag, ny, vem],
  );
  return r ? ((await halsduken(ny, bolag)) ?? SAKNAS) : SAKNAS;
}

/** Tar bort halsduken ur listan. Designen och produkterna som gjorts av den står kvar: de bär sin egen halsduk. */
export async function taBortHalsduk(id: string, bolag: string, db?: Db): Promise<boolean> {
  return (await query("DELETE FROM halsdukar WHERE id = $1 AND company_id = $2 RETURNING id", [id, bolag], db)).length > 0;
}

/** Halsdukens stickfiler, som en zip ur agenten eller generatorn: samma BMP, korrektur, stickorder och garnlista. */
export async function halsdukensStickfiler(id: string, bolag: string): Promise<{ namn: string; filer: { name: string; data: Buffer }[] } | null> {
  const h = await halsduken(id, bolag);
  if (!h) return null;
  const { pack } = await scarfPackage(await specFor(h.namn, h.data, h.klubbNamn), new Date().toISOString().slice(0, 10));
  return { namn: pack.base, filer: pack.files.map((f) => ({ name: f.name, data: Buffer.from(f.data) })) };
}

/**
 * Designen som halsduken publiceras med i klubbflödet. Första gången blir den en ny design; har halsduken ändrats sedan
 * dess blir den en ny version i samma kedja, så att shopparna kan byta till den. Annars används designen som finns.
 */
export async function kopplaHalsduk(id: string, bolag: string): Promise<{ design: Design; ny: boolean } | Fel> {
  const h = await halsduken(id, bolag);
  if (!h) return SAKNAS;
  if (h.rapport && !h.rapport.ok) return { fel: `Halsduken går inte att sticka. ${h.rapport.skal ?? ""}`.trim(), status: 409 };
  const forra = h.koppling ? await getDesign(h.koppling.designId, bolag) : null;
  if (forra && h.koppling?.aktuell) {
    if (forra.name === h.namn) return { design: forra, ny: false };
    // Bara namnet är ändrat, och ingen produkt bär det gamla: designen döps om.
    const [r] = await query("UPDATE designs SET name = $3 WHERE id = $1 AND company_id = $2 AND NOT EXISTS (SELECT 1 FROM club_products WHERE design_id = $1) RETURNING id", [forra.id, bolag, h.namn]);
    if (r) {
      glomDesigner();
      return { design: { ...forra, name: h.namn }, ny: false };
    }
  }
  const bild = await halsduksbild(id, bolag, 0);
  if (!bild) return SAKNAS;
  const { kalla: _kalla, ...halsduk } = h.data as SparadHalsduk & { kalla?: string };
  void _kalla;
  const source: Design["source"] = { type: "fil", artUrl: `data:image/png;base64,${bild.toString("base64")}`, halsduk: utanUtkast(halsduk as SparadHalsduk) };
  const design = forra ? await nyVersion(forra.id, bolag, { name: h.namn, source }) : await insertDesign({ name: h.namn, source, companyId: bolag });
  if (!design) return SAKNAS;
  await query("UPDATE halsdukar SET design_id = $3, design_version = $4 WHERE id = $1 AND company_id = $2", [id, bolag, design.id, h.version]);
  return { design, ny: true };
}

/** Generatorns egna val (med fotot till ett porträtt) behövs bara för att öppna halsduken igen, inte i designen. */
function utanUtkast(h: SparadHalsduk): SparadHalsduk {
  if (h.sort !== "studio") return h;
  const { utkast: _utkast, ...rest } = h;
  void _utkast;
  return rest;
}

const klubbens = (klubb: string | null) => (klubb ? [klubb, `reg:${klubb}`] : null);

/** Fotot, namnteckningarna och motivet som laddats upp till en halsduk i agenten. */
const uppladdat = (h: unknown): string[] => {
  const { photoFile, signFile, artFile } = (h ?? {}) as { photoFile?: string | null; signFile?: string | null; artFile?: string | null };
  return [photoFile, signFile, artFile].filter((f): f is string => Boolean(f));
};

/**
 * Det en radering av klubbens uppgifter tar bort av halsdukarna, utan klubb alla bolagets: de sparade halsdukarna, och
 * klubbens designer som är gjorda av en halsduk och som inga kvarvarande produkter (`utom` räknas bort) eller inget
 * material behöver.
 */
export async function halsdukarAttRadera(bolag: string, klubb: string | null, utom: string[], db?: Db): Promise<{ halsdukar: string[]; designer: string[] }> {
  const [h, d] = await Promise.all([
    query<{ id: string }>("SELECT id FROM halsdukar WHERE company_id = $1 AND ($2::text[] IS NULL OR klubb = ANY($2))", [bolag, klubbens(klubb)], db),
    klubb
      ? query<{ id: string }>(
          `SELECT id FROM designs d WHERE company_id = $1 AND source->'halsduk'->>'klubb' = ANY($2)
             AND NOT EXISTS (SELECT 1 FROM club_products p WHERE p.design_id = d.id AND NOT (p.id = ANY($3)))
             AND NOT EXISTS (SELECT 1 FROM poc_content_drafts u WHERE u.design_id = d.id AND u.club_id <> $4)`,
          [bolag, klubbens(klubb), utom, klubb],
          db,
        )
      : [],
  ]);
  return { halsdukar: h.map((r) => r.id), designer: d.map((r) => r.id) };
}

/** Tar bort halsdukarna ur listan, och ger deras uppladdade filer tillsammans med designernas och produkternas. */
export async function raderaHalsdukar(ids: { halsdukar: string[]; designer: string[]; produkter: string[] }, db: Db): Promise<string[]> {
  const design = await query<{ h: unknown }>("SELECT source->'halsduk' AS h FROM designs WHERE id = ANY($1) AND source ? 'halsduk'", [ids.designer], db);
  const produkt = await query<{ h: unknown }>("SELECT spec->'pattern'->'halsduk' AS h FROM club_products WHERE id = ANY($1) AND kind = 'halsduk'", [ids.produkter], db);
  const sparade = await query<{ h: unknown }>("DELETE FROM halsdukar WHERE id = ANY($1) RETURNING data AS h", [ids.halsdukar], db);
  return [...new Set([...design, ...produkt, ...sparade].flatMap((r) => uppladdat(r.h)))];
}

/** Tar bort filerna från disken, utom dem som en annan halsduk, design eller produkt fortfarande bär, och dem som halsduksagentens demo spelar upp. */
export async function raderaHalsduksfiler(filer: string[]): Promise<void> {
  for (const f of filer) {
    const bars = await query(
      `SELECT 1 FROM halsdukar WHERE strpos(data::text, $1) > 0
       UNION ALL SELECT 1 FROM designs WHERE source ? 'halsduk' AND strpos((source->'halsduk')::text, $1) > 0
       UNION ALL SELECT 1 FROM club_products WHERE kind = 'halsduk' AND strpos((spec->'pattern')::text, $1) > 0 LIMIT 1`,
      [f],
    );
    if (!bars.length && !(await iDemominnet(f))) await deleteFile(f).catch(() => false);
  }
}
