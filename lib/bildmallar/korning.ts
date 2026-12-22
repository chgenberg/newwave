import { access, mkdir, readFile, rm, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import JSZip from "jszip";
import { feltext, VisaFel } from "@/lib/fel";
import { newId, query } from "@/lib/poc/db";
import { formatFor, iFormaten } from "./detalj";
import { bolagetsVal, type Design, hamtaMall, idag, type Mall, mallFoto, renderaForKlubb, taBortMall, UTGANGEN, utgangen } from "./mallar";
import { FORMAT, FORMATEN, type FormatId, iFormat } from "./motor";

/**
 * En mall för många klubbar i ett svep (krav 16.8–16.9): körningen ritar mallen med designen för varje klubb, i
 * omgångar (anroparen frågar efter nästa omgång tills allt är ritat), flaggar undantagen, och bilderna godkänns och
 * tas ut i formaten för webbshop, sociala medier, affisch, nyhetsbrev och säljpresentation.
 */

const DIR = path.join(process.cwd(), ".data", "bildmallar");
export const OMGANG = 12;
/** Så många klubbar ligger i varje zip; fler blir flera filer. */
export const KLUBBAR_PER_ZIP = 100;
/** Under så här mycket ledigt på disken ritas inget mer: en körning för hela registret är flera gigabyte. */
const MINST_LEDIGT = 500_000_000;

export type Resultat = { clubId: string; clubName: string; status: "vantar" | "klar" | "undantag" | "godkand"; skal: string[]; harBild: boolean; godkandAt?: string };
export type Korning = { id: string; templateId: string; design: Design; clubIds: string[]; createdAt: string; resultat: Resultat[]; kvar: number };

const fil = (runId: string, clubId: string) => path.join(DIR, runId, `${clubId}.png`);

/** Klubbarna med godkända eller publicerade produkter i bolaget (urvalet "Klubbar med produkter"). */
export async function klubbarMedProdukter(companyId: string): Promise<string[]> {
  return (
    await query<{ club_id: string }>(
      "SELECT DISTINCT cp.club_id FROM club_products cp JOIN designs d ON d.id = cp.design_id WHERE d.company_id = $1 AND cp.status IN ('godkand', 'publicerad') ORDER BY 1",
      [companyId],
    )
  ).map((r) => r.club_id);
}

export async function skapaKorning(companyId: string, templateId: string, design: Design, clubIds: string[], anvandare: string): Promise<string> {
  const mall = await hamtaMall(templateId, companyId);
  if (!mall) throw new VisaFel("Mallen finns inte.");
  if (utgangen(mall)) throw new VisaFel(UTGANGEN);
  const val = await bolagetsVal(design, companyId);
  if (!val) throw new VisaFel("Designen finns inte.");
  const klubbar = [...new Set(clubIds.filter((c) => /^[a-z0-9-]{1,80}$/.test(c)))].slice(0, 6000);
  if (!klubbar.length) throw new VisaFel("Välj minst en klubb.");
  const id = newId("bk");
  await query("INSERT INTO image_runs (id, company_id, template_id, design, club_ids, skapad_av) VALUES ($1, $2, $3, $4, $5, $6)", [id, companyId, templateId, JSON.stringify(val), klubbar, anvandare]);
  return id;
}

/** Ritar nästa omgång klubbar i körningen. Svarar med hur många som är kvar. */
export async function korOmgang(runId: string, companyId: string): Promise<{ ritade: number; kvar: number }> {
  const [run] = await query<{ template_id: string; design: Design; club_ids: string[] }>("SELECT template_id, design, club_ids FROM image_runs WHERE id = $1 AND company_id = $2", [runId, companyId]);
  if (!run) throw new VisaFel("Körningen finns inte.");
  const klara = new Set((await query<{ club_id: string }>("SELECT club_id FROM image_results WHERE run_id = $1", [runId])).map((r) => r.club_id));
  const nasta = run.club_ids.filter((c) => !klara.has(c)).slice(0, OMGANG);
  if (!nasta.length) return { ritade: 0, kvar: 0 };
  const [mall, foto] = await Promise.all([hamtaMall(run.template_id, companyId), mallFoto(run.template_id, companyId)]);
  if (!mall || !foto) throw new VisaFel("Mallen finns inte längre.");
  if (utgangen(mall)) throw new VisaFel(UTGANGEN);
  await mkdir(path.join(DIR, runId), { recursive: true });
  const disk = await statfs(DIR).catch(() => null);
  if (disk && disk.bavail * disk.bsize < MINST_LEDIGT) throw new VisaFel("Disken är nästan full. Ta bort en gammal körning och försök igen.");
  for (const clubId of nasta) {
    const r = await renderaForKlubb(mall, foto.data, clubId, run.design).catch((e) => ({ png: null, undantag: [feltext(e, `bildmallar/korning ${runId} ${clubId}`, "Bilden gick inte att rita.")], clubName: clubId }));
    if (r.png) await writeFile(fil(runId, clubId), r.png);
    // Klubben kan ha raderats (lib/radering.ts) medan bilden ritades: då sparas den inte. Låset väntar in en radering som pågår.
    const sparad = await query(
      `INSERT INTO image_results (run_id, club_id, club_name, status, skal, fil) SELECT id, $2::text, $3::text, $4::text, $5::text[], $6::text FROM image_runs WHERE id = $1 AND $2 = ANY(club_ids) FOR SHARE
       ON CONFLICT (run_id, club_id) DO UPDATE SET status = EXCLUDED.status, skal = EXCLUDED.skal, fil = EXCLUDED.fil, updated_at = now() RETURNING club_id`,
      [runId, clubId, r.clubName, r.png && !r.undantag.length ? "klar" : "undantag", r.undantag, r.png ? `${clubId}.png` : null],
    );
    if (!sparad.length) await rm(fil(runId, clubId), { force: true });
  }
  return { ritade: nasta.length, kvar: run.club_ids.length - klara.size - nasta.length };
}

export async function hamtaKorning(runId: string, companyId: string): Promise<Korning | null> {
  const [run] = await query<{ id: string; template_id: string; design: Design; club_ids: string[]; created_at: Date }>("SELECT * FROM image_runs WHERE id = $1 AND company_id = $2", [runId, companyId]);
  if (!run) return null;
  const rader = await query<{ club_id: string; club_name: string; status: Resultat["status"]; skal: string[]; fil: string | null; godkand_at: Date | null }>("SELECT * FROM image_results WHERE run_id = $1", [runId]);
  const per = new Map(rader.map((r) => [r.club_id, r]));
  const resultat: Resultat[] = run.club_ids.map((c) => {
    const r = per.get(c);
    return r
      ? { clubId: c, clubName: r.club_name, status: r.status, skal: r.skal ?? [], harBild: Boolean(r.fil), ...(r.godkand_at ? { godkandAt: new Date(r.godkand_at).toISOString() } : {}) }
      : { clubId: c, clubName: c, status: "vantar", skal: [], harBild: false };
  });
  return { id: run.id, templateId: run.template_id, design: run.design, clubIds: run.club_ids, createdAt: new Date(run.created_at).toISOString(), resultat, kvar: resultat.filter((r) => r.status === "vantar").length };
}

export async function listaKorningar(companyId: string, templateId?: string) {
  return query<{ id: string; template_id: string; design: Design; antal: number; klara: string; undantag: string; godkanda: string; created_at: Date }>(
    `SELECT r.id, r.template_id, r.design, cardinality(r.club_ids) AS antal,
       count(x.*) FILTER (WHERE x.status = 'klar') AS klara, count(x.*) FILTER (WHERE x.status = 'undantag') AS undantag, count(x.*) FILTER (WHERE x.status = 'godkand') AS godkanda, r.created_at
     FROM image_runs r LEFT JOIN image_results x ON x.run_id = r.id
     WHERE r.company_id = $1 AND ($2::text IS NULL OR r.template_id = $2) GROUP BY r.id ORDER BY r.created_at DESC LIMIT 50`,
    [companyId, templateId ?? null],
  );
}

/** Godkänner klubbarnas bilder (eller alla klara med `alla`). En bild med undantag godkänns bara uttryckligen. */
export async function godkann(runId: string, companyId: string, anvandare: string, f: { clubIds?: string[]; alla?: boolean }): Promise<number> {
  const r = await query(
    `UPDATE image_results x SET status = 'godkand', godkand_av = $3, godkand_at = now(), updated_at = now()
     FROM image_runs r WHERE r.id = x.run_id AND x.run_id = $1 AND r.company_id = $2 AND x.fil IS NOT NULL
       AND (($4::text[] IS NOT NULL AND x.club_id = ANY($4)) OR ($5 AND x.status = 'klar')) RETURNING x.club_id`,
    [runId, companyId, anvandare, f.clubIds ?? null, Boolean(f.alla)],
  );
  return r.length;
}

/** Den färdiga bilden på disk, för exporten. Anroparen har kontrollerat att körningen hör till bolaget. */
export const korningensBild = (runId: string, clubId: string): Promise<Buffer | null> => readFile(fil(runId, clubId)).catch(() => null);
/** Mappen med körningens bilder, för raderingen. */
export const korningensMapp = (runId: string) => path.join(DIR, runId);

/** Tar bort en körning med sina bilder. Har den godkända bilder försvinner de också ur portalen. */
export async function taBortKorning(runId: string, companyId: string): Promise<boolean> {
  const bort = await query("DELETE FROM image_runs WHERE id = $1 AND company_id = $2 RETURNING id", [runId, companyId]);
  if (bort.length) await rm(korningensMapp(runId), { recursive: true, force: true });
  return bort.length > 0;
}

/** Tar bort en mall med sina körningar, och bilderna på disken. */
export async function taBortMallen(id: string, companyId: string): Promise<boolean> {
  const korningar = await query<{ id: string }>("SELECT id FROM image_runs WHERE template_id = $1 AND company_id = $2", [id, companyId]);
  if (!(await taBortMall(id, companyId))) return false;
  for (const k of korningar) await rm(korningensMapp(k.id), { recursive: true, force: true });
  return true;
}

/** En klubbs bild i ett format (eller som PNG i fotots format utan `format`). Null i ett format när rätten till fotot har gått ut. */
export async function bild(runId: string, companyId: string, clubId: string, format?: FormatId): Promise<Buffer | null> {
  const k = await hamtaKorning(runId, companyId);
  if (!k || !k.clubIds.includes(clubId)) return null;
  const png = await readFile(fil(runId, clubId)).catch(() => null);
  if (!png || !format) return png;
  const mall = await hamtaMall(k.templateId, companyId);
  if (mall && utgangen(mall)) return null;
  return iFormat(png, format, iFormaten(mall));
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "klubb";

/** Filens namn i formatet: mallen, formatet, måtten, och att bilden är till för visning och inte för tryck (krav 16.10). */
const iFormatet = (mall: string | undefined, f: FormatId) => `${slug(mall ?? "bild")}-${f}-${FORMAT[f].bredd}x${FORMAT[f].hojd}-visning.jpg`;
/** Namnet på en bild som laddas ner för sig, med klubben först. En bild som ingen har godkänt säger det i namnet. */
export const filnamn = (klubb: string, mall: string | undefined, f?: FormatId, godkand = true) => (f ? `${slug(klubb)}-${iFormatet(mall, f)}` : `${slug(klubb)}-${slug(mall ?? "bild")}-visning.png`).replace(/(\.[a-z]+)$/, godkand ? "$1" : "-ej-godkand$1");

/** Rätten till körningens foto har gått ut: bilderna går att se men inte att ta ut. */
export async function korningenUtgangen(runId: string, companyId: string): Promise<boolean> {
  const [r] = await query<{ template_id: string }>("SELECT template_id FROM image_runs WHERE id = $1 AND company_id = $2", [runId, companyId]);
  const mall = r && (await hamtaMall(r.template_id, companyId));
  return Boolean(mall && utgangen(mall));
}

/** Bolagets körningar vars foto får användas i dag. Rätten går ut av sig själv vid midnatt, så svaret gäller bara nu: spara det aldrig. */
export async function giltigaKorningar(companyId: string): Promise<Set<string>> {
  const rader = await query<{ id: string }>("SELECT r.id FROM image_runs r JOIN image_templates t ON t.id = r.template_id WHERE r.company_id = $1 AND (t.ratt_till IS NULL OR t.ratt_till >= $2::date)", [companyId, idag()]);
  return new Set(rader.map((r) => r.id));
}

export type KlubbensBild = { runId: string; templateId: string; design: Design; godkandAt: string; /** När körningen gjordes. */ skapad: Date };
/**
 * Klubbens godkända bilder, den senaste körningen först, för säljmaterialet. En bild vars rätt har gått ut är inte med:
 * svaret gäller bara nu, som i `giltigaKorningar`. Läses per klubb, så att andra klubbars körningar aldrig tränger undan den.
 */
export async function klubbensBilder(companyId: string, clubId: string): Promise<KlubbensBild[]> {
  const rader = await query<{ id: string; template_id: string; design: Design; created_at: Date; godkand_at: Date | null }>(
    `SELECT r.id, r.template_id, r.design, r.created_at, x.godkand_at
     FROM image_runs r JOIN image_results x ON x.run_id = r.id AND x.club_id = $2 JOIN image_templates t ON t.id = r.template_id
     WHERE r.company_id = $1 AND x.status = 'godkand' AND x.fil IS NOT NULL AND (t.ratt_till IS NULL OR t.ratt_till >= $3::date) ORDER BY r.created_at DESC`,
    [companyId, clubId, idag()],
  );
  return rader.map((r) => ({ runId: r.id, templateId: r.template_id, design: r.design, godkandAt: r.godkand_at ? new Date(r.godkand_at).toISOString() : "", skapad: new Date(r.created_at) }));
}

/** Filnamnet för en klubbs bild ur körningen. */
export async function bildensNamn(runId: string, companyId: string, clubId: string, f?: FormatId): Promise<string> {
  const [r] = await query<{ club_name: string; namn: string | null; status: string }>(
    "SELECT x.club_name, x.status, t.namn FROM image_results x JOIN image_runs r ON r.id = x.run_id LEFT JOIN image_templates t ON t.id = r.template_id WHERE x.run_id = $1 AND x.club_id = $2 AND r.company_id = $3",
    [runId, clubId, companyId],
  );
  return filnamn(r?.club_name ?? clubId, r?.namn ?? undefined, f, r?.status === "godkand");
}
/** Zip-filens namn: mallen, delen när bilderna är många, och dagen den hämtas. */
export async function zipnamn(runId: string, companyId: string, del?: number): Promise<string> {
  const [r] = await query<{ namn: string | null }>("SELECT t.namn FROM image_runs r LEFT JOIN image_templates t ON t.id = r.template_id WHERE r.id = $1 AND r.company_id = $2", [runId, companyId]);
  return `${slug(r?.namn ?? "bilder")}-visning-${del ? `del-${del}-` : ""}${idag()}.zip`;
}

export type GodkandBild = { runId: string; clubId: string; clubName: string; namn: string; format: FormatId[]; godkandAt: string };
/**
 * Klubbarnas godkända bilder, de nyaste först, för den som arbetar med klubbarna (portalen). `klubbar`: bara de här. Den
 * senaste gäller när en mall körts om med samma design, och en bild vars rätt har gått ut är inte med.
 */
export async function godkandaBilder(companyId: string, klubbar?: string[], begransa: { runId?: string } = {}): Promise<GodkandBild[]> {
  const rader = await query<{ run_id: string; club_id: string; club_name: string; godkand_at: Date | null; updated_at: Date; namn: string; typ: Mall["typ"]; kalla: string | null; bredd: number; hojd: number }>(
    `SELECT DISTINCT ON (x.club_id, r.template_id, r.design) x.run_id, x.club_id, x.club_name, x.godkand_at, x.updated_at, t.namn, t.typ, t.kalla, t.bredd, t.hojd
     FROM image_results x JOIN image_runs r ON r.id = x.run_id JOIN image_templates t ON t.id = r.template_id
     WHERE r.company_id = $1 AND x.status = 'godkand' AND x.fil IS NOT NULL AND ($2::text[] IS NULL OR x.club_id = ANY($2)) AND ($3::text IS NULL OR x.run_id = $3)
       AND (t.ratt_till IS NULL OR t.ratt_till >= $4::date)
     ORDER BY x.club_id, r.template_id, r.design, x.godkand_at DESC NULLS LAST`,
    [companyId, klubbar ?? null, begransa.runId ?? null, idag()],
  );
  return rader
    .map((r) => ({ runId: r.run_id, clubId: r.club_id, clubName: r.club_name, namn: r.namn, format: formatFor({ typ: r.typ, kalla: r.kalla ?? undefined, bredd: Number(r.bredd), hojd: Number(r.hojd) }, FORMATEN), godkandAt: new Date(r.godkand_at ?? r.updated_at).toISOString() }))
    .sort((a, b) => a.clubName.localeCompare(b.clubName, "sv") || (a.godkandAt < b.godkandAt ? 1 : -1));
}

/** Klubbens godkända bilder i de valda formaten, som zip. `klubbar` är de klubbar som den som frågar når. */
export async function klubbensZip(companyId: string, clubId: string, format: FormatId[]): Promise<{ data: Buffer; namn: string } | null> {
  const bilder = await godkandaBilder(companyId, [clubId]);
  if (!bilder.length) return null;
  const z = new JSZip();
  for (const b of bilder)
    for (const f of b.format.filter((x) => format.includes(x))) {
      const data = await bild(b.runId, companyId, clubId, f);
      // Två körningar av samma mall med olika designer får var sitt namn.
      const namn = iFormatet(b.namn, f);
      if (data) z.file(z.file(namn) ? namn.replace(/-visning\.jpg$/, `-${b.runId.slice(-4)}-visning.jpg`) : namn, data);
    }
  return { data: await z.generateAsync({ type: "nodebuffer", compression: "STORE" }), namn: `${slug(bilder[0].clubName)}-bilder-visning-${idag()}.zip` };
}

/**
 * De godkända bilderna i formaten, som en zip med en mapp per klubb. Varje bild görs först när den skrivs, så att en
 * zip för hundra klubbar inte ligger i minnet. `del`: de första hundra klubbarna (1), de nästa hundra (2) och så vidare.
 * En närbild tas bara ut i format som fotot räcker till.
 */
export async function zipStrom(runId: string, companyId: string, format: FormatId[], del?: number): Promise<Readable | null> {
  const k = await hamtaKorning(runId, companyId);
  if (!k) return null;
  const mall = await hamtaMall(k.templateId, companyId);
  const godkanda = k.resultat.filter((x) => x.status === "godkand");
  // Två klubbar kan heta lika: då får mappen klubbens id, annars skriver den ena över den andra.
  const lika = new Map<string, number>();
  for (const r of godkanda) lika.set(slug(r.clubName), (lika.get(slug(r.clubName)) ?? 0) + 1);
  const mapp = (r: Resultat) => (lika.get(slug(r.clubName))! > 1 ? r.clubId : slug(r.clubName));
  const z = new JSZip();
  for (const r of del ? godkanda.slice((del - 1) * KLUBBAR_PER_ZIP, del * KLUBBAR_PER_ZIP) : godkanda) {
    if (!(await access(fil(runId, r.clubId)).then(() => true, () => false))) continue;
    let png: Promise<Buffer> | null = null;
    const valda = mall ? formatFor(mall, format) : format;
    for (const [i, f] of valda.entries())
      z.file(
        `${mapp(r)}/${iFormatet(mall?.namn, f)}`,
        Readable.from(
          (async function* () {
            const hel = await (png ??= readFile(fil(runId, r.clubId)));
            // Efter klubbens sista format släpps bilden.
            if (i === valda.length - 1) png = null;
            yield await iFormat(hel, f, iFormaten(mall));
          })(),
        ),
      );
  }
  // Zipens egen ström är av den gamla sorten, utan stopp när mottagaren går.
  return new Readable().wrap(z.generateNodeStream({ type: "nodebuffer", compression: "STORE" }));
}

/** Samma zip i minnet, för en körning som ryms där. */
export async function zip(runId: string, companyId: string, format: FormatId[]): Promise<Buffer | null> {
  const s = await zipStrom(runId, companyId, format);
  return s && buffer(s);
}
