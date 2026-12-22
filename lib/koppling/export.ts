import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import JSZip from "jszip";
import { lasFoto } from "@/lib/egna/foto";
import { egnaFor, kategorierFor, laddaEgna, reglerFor } from "@/lib/egna/lager";
import { korningensBild } from "@/lib/bildmallar/korning";
import { utgangen } from "@/lib/bildmallar/mallar";
import { hamtaForslag } from "@/lib/forslag/forslag";
import { hamtaNyKund } from "@/lib/forslag/nykund";
import { svarPa } from "@/lib/forslag/svar";
import { sparradeOrd } from "@/lib/halsduk/ord";
import { bolagetsNivaer, bolagetsPaket, bolagetsVal } from "@/lib/halsduk/paket";
import { halsduken, halsdukar, halsduksbild, halsdukensStickfiler } from "@/lib/halsduk/lager";
import { gallande } from "@/lib/delar/lagring";
import { bolagetsHandelser, designHandelser, somCsv, type Vem } from "@/lib/handelser/logg";
import { aiSomCsv, csvHuvud, csvRad } from "@/lib/historik/csv";
import { designAi } from "@/lib/historik/designAi";
import { designensNamnval } from "@/lib/namn/val";
import { CLUBS_DIR } from "@/lib/newwave/clubRegistry";
import { bolagetsWordmarks } from "@/lib/newwave/wordmark/store";
import { vektormarke } from "@/lib/nwg/filer";
import { designArt } from "@/lib/poc/build";
import { newId, query } from "@/lib/poc/db";
import { getClubProduct, getDesign, listClubProducts } from "@/lib/poc/store";
import { versionskedja } from "@/lib/poc/versioner";
import { listaRegister, logga as klubbLogga } from "@/lib/register/klubbar";
import { markesFiler } from "@/lib/register/marke";
import { argumenten } from "@/lib/salj/argument";
import { listaDokument } from "@/lib/salj/dokument";
import { uppgifter } from "@/lib/salj/uppgifter";
import { aiBilder, type Exportfil, produktfiler, slug } from "./exportfiler";
import { kanaler } from "./kanaler";
import { larma, larmKlart } from "./larm";

/**
 * Exporten av allt i ett bolag, eller av en hel design, utan tak (krav 8.5 och 12.3). Den går i bakgrunden: arbetet är
 * en lista med enheter (översikten, försäljningen, designerna, wordmarken, bildmallarna, klubbmärkena, en enhet per produkt och
 * sist innehållsförteckningen), och filerna läggs i zip-filer på ungefär `DEL_BYTES` var. Efter en omstart fortsätter den
 * efter den senaste färdiga delen. En produkt vars filer inte går att göra stoppar inget: felet står i mappen, i
 * innehållsförteckningen och på exporten.
 *
 * Delarna ligger på disk under `.data/exporter/<id>` och tas bort efter `EXPORT_DAGAR` (7) dagar.
 */

const DIR = path.join(process.cwd(), ".data", "exporter");
const DEL_BYTES = Number(process.env.EXPORT_DEL_MB) * 1024 * 1024 || 120 * 1024 * 1024;
/** Så länge får en process hålla exporten utan att höra av sig. */
const LAS_MIN = 5;
/** Under så här mycket ledigt på disken görs ingen ny del. */
const MINST_LEDIGT = 1024 * 1024 * 1024;
export const exportDagar = () => Math.max(1, Math.floor(Number(process.env.EXPORT_DAGAR)) || 7);

export type Del = { nr: number; namn: string; bytes: number; filer: number; /** Index i arbetet efter den sista enheten i delen. */ till: number };
export type ExportFel = { produkt: string; klubb: string; text: string };
export type ExportStatus = "väntar" | "bygger" | "klar" | "fel" | "avbruten";
export type Export = { id: string; designId: string | null; namn: string; status: ExportStatus; totalt: number; klara: number; delar: Del[]; fel: ExportFel[]; vem: string; createdAt: string; klarAt: string | null };

const tillExport = (r: Record<string, unknown>): Export => ({
  id: String(r.id),
  designId: (r.design_id as string | null) ?? null,
  namn: r.design_id ? String(r.design_namn ?? "En design") : "Allt",
  status: r.status as ExportStatus,
  totalt: Number(r.totalt),
  klara: Number(r.klara),
  delar: (r.delar as Del[]) ?? [],
  fel: (r.fel as ExportFel[]) ?? [],
  vem: String((r.vem as Vem)?.namn ?? ""),
  createdAt: new Date(r.created_at as Date).toISOString(),
  klarAt: r.klar_at ? new Date(r.klar_at as Date).toISOString() : null,
});
const RAD = "e.id, e.design_id, e.status, e.totalt, e.klara, e.delar, e.fel, e.vem, e.created_at, e.klar_at, (SELECT name FROM designs d WHERE d.id = e.design_id) AS design_namn";

/** Bolagets exporter, den senaste först. Utan `allt` bara de som gäller en design (administratören ser alla). */
export async function exporter(bolag: string, allt: boolean): Promise<Export[]> {
  return (await query(`SELECT ${RAD} FROM exporter e WHERE e.company_id = $1 AND ($2 OR e.design_id IS NOT NULL) ORDER BY e.created_at DESC LIMIT 30`, [bolag, allt])).map(tillExport);
}

export async function exporten(id: string, bolag: string): Promise<Export | null> {
  const [r] = await query(`SELECT ${RAD} FROM exporter e WHERE e.id = $1 AND e.company_id = $2`, [id, bolag]);
  return r ? tillExport(r) : null;
}

/** Allt som ska göras, i ordning. Produkterna klubb för klubb, så att en klubbs filer hamnar i samma del. */
async function arbetet(bolag: string, designId: string | null): Promise<string[]> {
  const [designer, produkter] = await Promise.all([
    query<{ id: string }>("SELECT id FROM designs WHERE company_id = $1 AND ($2::text IS NULL OR id = $2) ORDER BY created_at, id", [bolag, designId]),
    query<{ id: string; club_id: string }>("SELECT c.id, c.club_id FROM club_products c JOIN designs d ON d.id = c.design_id WHERE d.company_id = $1 AND ($2::text IS NULL OR d.id = $2) ORDER BY c.club_id, d.created_at, c.id", [bolag, designId]),
  ]);
  if (designId && !designer.length) throw new Error("Designen finns inte.");
  const [mallar, korningar] = designId ? [[], []] : await Promise.all([query<{ id: string }>("SELECT id FROM image_templates WHERE company_id = $1 ORDER BY created_at, id", [bolag]), query<{ id: string }>("SELECT id FROM image_runs WHERE company_id = $1 ORDER BY created_at, id", [bolag])]);
  const [forslag, kunder] = designId ? [[], []] : await Promise.all([query<{ id: string }>("SELECT id FROM proposals WHERE company_id = $1 ORDER BY created_at, id", [bolag]), query<{ id: string }>("SELECT id FROM proposal_customers WHERE company_id = $1 ORDER BY created_at, id", [bolag])]);
  return [
    "oversikt",
    ...(designId ? [] : ["register", "wordmarks", "egna", "saljmaterial"]),
    ...forslag.map((f) => `forslag:${f.id}`),
    ...kunder.map((k) => `kund:${k.id}`),
    ...(designId ? [] : (await halsdukar(bolag)).map((h) => `halsduk:${h.id}`)),
    ...designer.map((d) => `design:${d.id}`),
    ...(!designId && (await query("SELECT 1 FROM image_graphics WHERE company_id = $1 LIMIT 1", [bolag])).length ? ["grafik"] : []),
    ...mallar.map((m) => `mall:${m.id}`),
    ...korningar.map((k) => `korning:${k.id}`),
    ...[...new Set(produkter.map((p) => p.club_id))].map((k) => `marke:${k}`),
    ...produkter.map((p) => `produkt:${p.id}`),
    "innehall",
  ];
}

/** En ny export. Pågår redan en likadan används den; en äldre färdig ersätts, så att disken inte fylls. */
export async function startaExport(bolag: string, designId: string | null, vem: Vem): Promise<Export> {
  const samma = await query<{ id: string; status: ExportStatus }>("SELECT id, status FROM exporter WHERE company_id = $1 AND design_id IS NOT DISTINCT FROM $2 ORDER BY created_at DESC", [bolag, designId]);
  const pagar = samma.find((s) => s.status === "väntar" || s.status === "bygger");
  if (pagar) return (await exporten(pagar.id, bolag))!;
  const arbete = await arbetet(bolag, designId);
  const id = newId("exp");
  await query("INSERT INTO exporter (id, company_id, design_id, totalt, arbete, vem) VALUES ($1, $2, $3, $4, $5, $6)", [id, bolag, designId, arbete.length, JSON.stringify(arbete), JSON.stringify(vem)]);
  for (const s of samma) await taBortExport(s.id, bolag);
  sparka();
  return (await exporten(id, bolag))!;
}

/** Fortsätter en export som stannat, efter den senaste färdiga delen. */
export async function fortsattExport(id: string, bolag: string): Promise<Export | null> {
  await query("UPDATE exporter SET status = 'väntar', last_till = NULL, updated_at = now() WHERE id = $1 AND company_id = $2 AND status = 'fel'", [id, bolag]);
  sparka();
  return exporten(id, bolag);
}

/** Tar bort exporten och dess filer. En export som pågår märker det vid nästa enhet och slutar. */
export async function taBortExport(id: string, bolag: string): Promise<boolean> {
  const bort = (await query("DELETE FROM exporter WHERE id = $1 AND company_id = $2 RETURNING id", [id, bolag])).length > 0;
  if (bort) {
    await rm(path.join(DIR, id), { recursive: true, force: true });
    await larmKlart(`export:${id}`);
  }
  return bort;
}

/** Sökvägen till en färdig del, för nedladdningen. */
export async function exportDel(id: string, bolag: string, nr: number): Promise<{ fil: string; namn: string; bytes: number; allt: boolean } | null> {
  const e = await exporten(id, bolag);
  const del = e?.delar.find((d) => d.nr === nr);
  if (!e || !del) return null;
  const fil = path.join(DIR, e.id, filnamn(nr));
  const s = await stat(fil).catch(() => null);
  return s ? { fil, namn: del.namn, bytes: s.size, allt: !e.designId } : null;
}

/** Gamla exporter tas bort, med sina filer. */
export async function stadaExporter(): Promise<number> {
  const rader = await query<{ id: string; company_id: string }>("SELECT id, company_id FROM exporter WHERE COALESCE(klar_at, updated_at) < now() - make_interval(days => $1) AND status <> 'bygger'", [exportDagar()]);
  for (const r of rader) await taBortExport(r.id, r.company_id);
  return rader.length;
}

// ── Arbetet i bakgrunden ────────────────────────────────────────────────────

/** Hela bolagets export för sig och en designs för sig: en design ska inte vänta i timmar på allt. */
const KOER = { allt: "design_id IS NULL", design: "design_id IS NOT NULL" } as const;
type Ko = keyof typeof KOER;
const g = globalThis as unknown as { exportKoer?: Partial<Record<Ko, Promise<void>>> };
/** En del stängs senast efter så här lång tid, också när den är liten: en omstart gör bara om det som är nyare. */
const DEL_MS = 20 * 60_000;
const filnamn = (nr: number) => `del-${String(nr).padStart(3, "0")}.zip`;

/** Sätter igång arbetet utan att vänta på det. Bara en export i taget per kö och process. */
export function sparka(): void {
  const koer = (g.exportKoer ??= {});
  for (const ko of Object.keys(KOER) as Ko[])
    koer[ko] ??= korExporter(ko)
      .catch((e) => console.error("koppling/export", e instanceof Error ? e.message : e))
      .finally(() => {
        delete koer[ko];
      });
}

/** Väntar in det som pågår i processen. För testerna. */
export const vantaExporter = async () => {
  while (Object.keys(g.exportKoer ?? {}).length) await Promise.all(Object.values(g.exportKoer!));
};

async function korExporter(ko: Ko): Promise<void> {
  for (;;) {
    const [r] = await query<{ id: string; company_id: string; design_id: string | null; arbete: string[]; delar: Del[]; fel: ExportFel[] }>(
      `UPDATE exporter SET status = 'bygger', last_till = now() + interval '${LAS_MIN} minutes', updated_at = now()
       WHERE id = (SELECT id FROM exporter WHERE ${KOER[ko]} AND status IN ('väntar', 'bygger') AND (last_till IS NULL OR last_till < now()) ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
       RETURNING id, company_id, design_id, arbete, delar, fel`,
    );
    if (!r) return;
    // Låset förlängs medan arbetet pågår, också när en enda enhet tar lång tid.
    const puls = setInterval(() => void query(`UPDATE exporter SET last_till = now() + interval '${LAS_MIN} minutes' WHERE id = $1 AND status = 'bygger'`, [r.id]).catch(() => null), 60_000);
    puls.unref();
    try {
      await bygg(r);
      await larmKlart(`export:${r.id}`);
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      console.error("koppling/export", r.id, text);
      if ((await query("UPDATE exporter SET status = 'fel', last_till = NULL, updated_at = now() WHERE id = $1 RETURNING id", [r.id])).length)
        await larma(`export:${r.id}`, `Exporten stannade: ${text}`, { companyId: r.company_id, lank: "/newwave/craft/export" });
    } finally {
      clearInterval(puls);
    }
  }
}

type Rad = { del: number; fil: string; klubb: string; produkt: string; ai: boolean; bytes: number; /** Varför filen inte är med. */ utelamnad?: string };

/** Delarna som finns hela på disken, i följd, och deras rader till innehållsförteckningen (sparade bredvid varje del). */
async function fardigaDelar(mapp: string, sparade: Del[]): Promise<{ delar: Del[]; rader: Rad[] }> {
  const delar: Del[] = [];
  const rader: Rad[] = [];
  for (const d of sparade) {
    const s = await stat(path.join(mapp, filnamn(d.nr))).catch(() => null);
    const v = s?.size === d.bytes ? await readFile(path.join(mapp, `del-${d.nr}.json`), "utf8").then((t) => JSON.parse(t) as Rad[], () => null) : null;
    if (!v) break;
    delar.push(d);
    rader.push(...v);
  }
  return { delar, rader };
}

async function bygg(r: { id: string; company_id: string; design_id: string | null; arbete: string[]; delar: Del[]; fel: ExportFel[] }): Promise<void> {
  const mapp = path.join(DIR, r.id);
  await mkdir(mapp, { recursive: true });
  // Det som gjorts efter den senaste färdiga delen är borta med processen, och görs om. Så också delarna från och med
  // den första som inte finns kvar på disken (en ny server utan samma volym).
  const { delar, rader } = await fardigaDelar(mapp, r.delar);
  const fran = delar.at(-1)?.till ?? 0;
  // Ett fel på en produkt som görs om gäller inte längre: går den att göra nu ska den inte stå som ett fel.
  const omgors = new Set(r.arbete.slice(fran).map((e) => e.slice(e.indexOf(":") + 1)));
  const fel = r.fel.filter((f) => !omgors.has(f.produkt)).slice(0, 500);
  const datum = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date());
  const [bolaget] = await query<{ name: string }>("SELECT name FROM companies WHERE id = $1", [r.company_id]);
  const design = r.design_id ? await getDesign(r.design_id, r.company_id) : null;
  const vad = slug(design?.name ?? `allt-${bolaget?.name ?? r.company_id}`);

  let zip = new JSZip();
  let nya: Rad[] = [];
  let bytes = 0;
  let borjad = Date.now();
  const lagg = (f: Fil) => {
    // Det som redan är packat packas inte en gång till. En utelämnad fil står bara i innehållsförteckningen.
    if (!f.utelamnad) zip.file(f.namn, f.data, { compression: /\.(png|jpg|zip|pdf)$/.test(f.namn) ? "STORE" : "DEFLATE" });
    nya.push({ del: delar.length + 1, fil: f.namn, klubb: f.klubb ?? "", produkt: f.produkt ?? "", ai: f.ai ?? false, bytes: f.data.length, ...(f.utelamnad ? { utelamnad: f.utelamnad } : {}) });
    bytes += f.data.length;
  };
  const skrivDel = async (till: number) => {
    const antal = nya.filter((r) => !r.utelamnad).length;
    if (!antal) return;
    const disk = await statfs(mapp).catch(() => null);
    if (disk && disk.bavail * disk.bsize < Math.max(bytes, MINST_LEDIGT)) throw new Error("Disken är nästan full. Ta bort en äldre export.");
    const nr = delar.length + 1;
    const fil = path.join(mapp, filnamn(nr));
    await pipeline(zip.generateNodeStream({ type: "nodebuffer", streamFiles: true }), createWriteStream(`${fil}.tmp`));
    await writeFile(path.join(mapp, `del-${nr}.json`), JSON.stringify(nya));
    await rename(`${fil}.tmp`, fil);
    delar.push({ nr, namn: `export-${vad}-${datum}-del-${nr}.zip`, bytes: (await stat(fil)).size, filer: antal, till });
    rader.push(...nya);
    [zip, nya, bytes, borjad] = [new JSZip(), [], 0, Date.now()];
  };

  for (let i = fran; i < r.arbete.length; i++) {
    const enhet = r.arbete[i];
    if (enhet === "innehall") lagg({ namn: "innehall.csv", data: Buffer.from(innehallCsv([...rader, ...nya])) });
    else
      for (const f of await enhetensFiler(enhet, r.company_id, r.design_id, datum, (x) => {
        if (fel.length < 500 && !fel.some((y) => y.produkt === x.produkt)) fel.push(x);
      }))
        lagg(f);
    if (bytes >= DEL_BYTES || Date.now() - borjad >= DEL_MS || i === r.arbete.length - 1) await skrivDel(i + 1);
    // Låset förlängs och framstegen sparas. Är raden borta har exporten tagits bort.
    const kvar = await query(`UPDATE exporter SET klara = $2, delar = $3, fel = $4, last_till = now() + interval '${LAS_MIN} minutes', updated_at = now() WHERE id = $1 RETURNING id`, [r.id, i + 1, JSON.stringify(delar), JSON.stringify(fel)]);
    if (!kvar.length) return void (await rm(mapp, { recursive: true, force: true }));
  }
  await query("UPDATE exporter SET status = 'klar', klar_at = now(), last_till = NULL, updated_at = now() WHERE id = $1", [r.id]);
}

// ── Innehållet ──────────────────────────────────────────────────────────────

const csv = (huvud: string[], rader: unknown[][]) => csvHuvud(huvud) + rader.map(csvRad).join("");
const innehallCsv = (rader: Rad[]) => csv(["del", "fil", "klubb", "produkt", "gjord_med_ai", "bytes", "utelamnad"], rader.map((r) => [r.utelamnad ? "" : r.del, r.fil, r.klubb, r.produkt, r.ai ? "ja" : "nej", r.bytes, r.utelamnad]));
const json = (namn: string, v: unknown): Exportfil => ({ namn, data: Buffer.from(JSON.stringify(v, null, 2)) });
const text = (namn: string, v: string): Exportfil => ({ namn, data: Buffer.from(v) });

const LAS_MIG = (vad: string, datum: string, hela: boolean) =>
  [
    `Export: ${vad}`,
    `Gjord ${datum} ur Next Wave.`,
    "",
    "Exporten är delad i flera zip-filer. innehall.csv i den sista delen listar varje fil, i vilken del den ligger och om den är gjord med AI.",
    "",
    "Innehåll",
    "- produkter.csv och produkter.json – alla klubbprodukter, med specifikationen (plagg, färg, tryckets yta, storlek och plats) i JSON.",
    "- designer/<design>/ – designen, versionerna, det uppladdade motivet, händelseloggen och klubbarnas texter och mejl.",
    "- klubbmarken/<klubb> – klubbens märke som vektor (SVG) när det finns, annars som bild.",
    "- produkter/<klubb>/<produkt>/ – motivet (redigerbar SVG och PNG), tryckfilen och placeringsbilden (PDF) och produktbilden (JPG), eller stickfilen (BMP) med korrektur för en halsduk.",
    ...(hela
      ? [
          "- klubbregistret/ – hela klubbregistret (CSV och JSON) och märkena som laddats upp där.",
          "- wordmarks/ – bolagets egna wordmarks, med lagren som redigerbar vektor i JSON.",
          "- bildmallar/ – mallarnas foton och ytor, och de godkända bilderna. Har rätten till ett foto gått ut är fotot och bilderna av det utelämnade: det står i mall.json och i innehall.csv.",
          "- forsaljning/ – förslagen med kundernas svar, de nya kunderna med sina märken, och säljmaterialet med argumenten och uppgifterna (JSON), när bolaget har några. Länkarna de delats med är inte med.",
          "- halsdukar/ – de sparade halsdukarna: valen (JSON), bilden och stickfilerna, och färgpaketen, nivåerna och de spärrade orden (installningar.json), när bolaget har några.",
          "- egna-produkter/ – bolagets egna produkter med fotona, och bolagets kategorier och regler för teknikerna (JSON), när bolaget har några.",
          "- handelser.csv, ordrar.csv, kanaler.json – händelseloggen, ordrarna (utan kundernas uppgifter) och försäljningskanalerna (utan nycklar).",
        ]
      : []),
    "",
    "Bilder gjorda med AI har namn som börjar med ai- och är märkta i filen (IPTC Digital Source Type). Motiv, tryckfiler, stickfiler och produktbilder är ritade utan AI. Har AI läst eller föreslagit mallen till ett wordmark står det i wordmarkets fil (made.ai).",
    "",
    "Formaten är öppna: JSON, CSV (semikolon, UTF-8), PDF, SVG, PNG, JPG och BMP.",
    "",
  ].join("\n");

type Fil = Exportfil & Partial<Pick<Rad, "klubb" | "produkt" | "ai" | "utelamnad">>;

/** Filerna för en enhet i arbetet. En enhet vars rad har tagits bort sedan exporten började ger inga filer. */
async function enhetensFiler(enhet: string, bolag: string, designId: string | null, datum: string, felet: (f: ExportFel) => void): Promise<Fil[]> {
  const [slag, id = ""] = [enhet.split(":")[0], enhet.slice(enhet.indexOf(":") + 1)];
  if (slag === "oversikt") return oversikt(bolag, designId, datum);
  if (slag === "register") return registret(bolag);
  if (slag === "wordmarks") return (await bolagetsWordmarks(bolag)).map((t) => json(`wordmarks/${slug(t.id)}.json`, t));
  if (slag === "egna") return egnaExport(bolag);
  if (slag === "saljmaterial") return saljmaterialet(bolag);
  if (slag === "forslag") return forslagsfiler(id, bolag);
  if (slag === "kund") return kundfiler(id, bolag);
  if (slag === "halsduk") return halsduksfiler(id, bolag, felet);
  if (slag === "design") return designfiler(id, bolag);
  if (slag === "grafik") return mallarnasGrafik(bolag);
  if (slag === "mall") return mallfiler(id, bolag);
  if (slag === "korning") return korningsfiler(id, bolag);
  if (slag === "marke") return markesfiler(id);
  if (slag === "produkt") {
    const p = await getClubProduct(id, bolag);
    if (!p) return [];
    const r = await produktfiler(p, await aiBilder([id]), datum);
    if (r.fel) felet({ produkt: p.id, klubb: p.clubId, text: r.fel });
    const mapp = `produkter/${slug(p.clubId)}/${slug(p.title)}-${p.id.slice(-6)}`;
    return [...r.filer, ...(r.fel ? [text("fel.txt", `Filerna gick inte att göra: ${r.fel}\n`)] : [])].map((f) => ({ ...f, namn: `${mapp}/${f.namn}`, klubb: p.clubId, produkt: p.id, ai: f.namn.startsWith("ai-") }));
  }
  return [];
}

async function oversikt(bolag: string, designId: string | null, datum: string): Promise<Fil[]> {
  const [[b], produkter] = await Promise.all([query<{ name: string }>("SELECT name FROM companies WHERE id = $1", [bolag]), listClubProducts({ bolag, ...(designId ? { designId } : {}) })]);
  const design = designId ? await getDesign(designId, bolag) : null;
  const filer: Fil[] = [
    text("las-mig.txt", LAS_MIG(design ? design.name : `allt för ${b?.name ?? bolag}`, datum, !designId)),
    text(
      "produkter.csv",
      csv(
        ["id", "klubb", "design", "artikel", "typ", "titel", "pris_sek", "pris_eur", "status", "skapad"],
        produkter.map((p) => [p.id, p.clubId, p.designId, p.sku, p.kind, p.title, p.priceSek, p.priceEur, p.status, p.createdAt]),
      ),
    ),
    json("produkter.json", produkter.map((p) => ({ id: p.id, design: p.designId, klubb: p.clubId, artikel: p.sku, typ: p.kind, titel: p.title, prisSek: p.priceSek, prisEur: p.priceEur ?? null, status: p.status, spec: p.spec, skapad: p.createdAt }))),
  ];
  if (designId) return filer;
  const [handelser, ordrar, b2b, lista, garnpaket, nivaer, garnval, sparrade] = await Promise.all([
    bolagetsHandelser(bolag, { limit: 200_000 }),
    query("SELECT number, channel, club_id, status, total_sek, created_at FROM orders WHERE company_id = $1 ORDER BY created_at", [bolag]),
    query("SELECT number, club_id, kanal, status, netto, created_at FROM b2b_orders WHERE company_id = $1 ORDER BY created_at", [bolag]).catch(() => []),
    kanaler(bolag),
    bolagetsPaket(bolag),
    bolagetsNivaer(bolag),
    bolagetsVal(bolag),
    sparradeOrd(bolag),
  ]);
  const tid = (v: unknown) => new Date(v as Date).toISOString();
  return [
    ...filer,
    text("handelser.csv", somCsv(handelser)),
    text("ordrar.csv", csv(["nummer", "slag", "kanal", "klubb", "status", "summa_sek", "skapad"], [...ordrar.map((o) => [o.number, "kundorder", o.channel, o.club_id, o.status, Number(o.total_sek), tid(o.created_at)]), ...b2b.map((o) => [o.number, "beställning", o.kanal, o.club_id, o.status, Number(o.netto), tid(o.created_at)])])),
    json("kanaler.json", lista.map((k) => ({ id: k.id, namn: k.namn, typ: k.typ, butik: k.butikId, allaKampanjer: k.alla, kampanjer: k.designer, paslagen: k.aktiv, adress: k.lank, egnaAdresser: k.lankar }))),
    ...(garnpaket.length || nivaer.length || sparrade.length ? [json("halsdukar/installningar.json", { fargpaket: garnpaket, nivaer, valt: garnval, sparradeOrd: sparrade })] : []),
  ];
}

/** Bolagets egna produkter (lib/egna): uppgifterna, ytorna, kategorierna och reglerna i JSON, och fotona. */
async function egnaExport(bolag: string): Promise<Fil[]> {
  await laddaEgna();
  const [produkter, kategorier, regler] = [await egnaFor(bolag), kategorierFor(bolag).filter((k) => k.egen), reglerFor(bolag)];
  if (!produkter.length && !kategorier.length && !regler.length) return [];
  const ids = [...new Set(produkter.flatMap((p) => p.data.farger.flatMap((f) => Object.values(f.foton).map((x) => x!.id))))];
  const filer: Fil[] = [
    json("egna-produkter/egna-produkter.json", {
      produkter: produkter.map((p) => ({ artikel: p.sku, version: p.version, dold: p.dold, ...p.data })),
      kategorier,
      regler: regler.map(({ companyId: _bolag, ...r }) => (void _bolag, r)),
    }),
  ];
  for (const id of ids) {
    const foto = await lasFoto(id);
    if (foto?.companyId === bolag) filer.push({ namn: `egna-produkter/foton/${id}.jpg`, data: foto.data });
  }
  return filer;
}

/** Säljmaterialets dokument, argument och uppgifter (lib/salj). Länkarna de delats med är signerade och är inte med. */
async function saljmaterialet(bolag: string): Promise<Fil[]> {
  const [dokument, argument, egna] = await Promise.all([listaDokument(bolag, undefined, 100_000), argumenten(bolag), uppgifter(bolag)]);
  if (!dokument.length && !argument.size && !Object.values(egna).some(Boolean)) return [];
  return [
    json("forsaljning/saljmaterial.json", {
      uppgifter: egna,
      argument: Object.fromEntries(argument),
      dokument: dokument.map((d) => ({ id: d.id, slag: d.slag, titel: d.titel, klubbar: d.klubbar, kalla: d.kalla, sidor: d.sidor, priser: d.pris, saljare: d.skapare, skapad: d.createdAt, andrad: d.updatedAt })),
    }),
  ];
}

/** Ett förslag med kundens svar (lib/forslag). */
async function forslagsfiler(id: string, bolag: string): Promise<Fil[]> {
  const f = await hamtaForslag(id);
  if (f?.companyId !== bolag) return [];
  const svar = (await svarPa([id], undefined)).get(id) ?? [];
  return [
    json(`forsaljning/forslag/${slug(f.rubrik)}-${id.slice(-6)}.json`, {
      id, rubrik: f.rubrik, meddelande: f.meddelande, kund: f.clubName, ...(f.nyKund ? { nyKund: f.nyKund } : { klubb: f.clubId }), saljare: f.saljare, epost: f.epost, lage: f.lage, aterkallat: f.aterkallad, visaPriser: f.visaPriser,
      ...(f.varor ? { mockuper: f.varor } : { produkter: f.produkter }), val: f.val, visningar: f.visningar, visat: f.visadAt ?? null, kollektion: f.kollektionAt ?? null, skapat: f.createdAt,
      svar: svar.map((s) => ({ svar: s.svar, kommentar: s.kommentar, produkter: s.varor, tid: s.at })),
    }),
  ];
}

/** En ny kund i ett förslag (lib/forslag/nykund.ts), med märket som det laddades upp och som vektor. */
async function kundfiler(id: string, bolag: string): Promise<Fil[]> {
  const k = await hamtaNyKund(id, bolag);
  if (!k) return [];
  const mapp = `forsaljning/nya-kunder/${slug(k.namn)}-${id.slice(-6)}`;
  const m = k.marke ? await markesFiler(id, k.marke) : null;
  const typ = m && markestyp(m.typ);
  return [
    json(`${mapp}/kund.json`, { id, typ: k.typ, namn: k.namn, land: k.land, farger: k.farger, klubb: k.klubbId }),
    ...(m ? [{ namn: `${mapp}/marke.${typ}`, data: m.original }] : []),
    ...(m?.svg && typ !== "svg" ? [{ namn: `${mapp}/marke.svg`, data: Buffer.from(m.svg) }] : []),
  ];
}

const markestyp = (typ: string) => (/svg/.test(typ) ? "svg" : /pdf/.test(typ) ? "pdf" : /jpe?g/.test(typ) ? "jpg" : /webp/.test(typ) ? "webp" : "png");

/** Klubbregistret som bolaget ser det: de gemensamma klubbarna och bolagets egna, aldrig ett annat bolags. */
async function registret(bolag: string): Promise<Fil[]> {
  const klubbar = [];
  for (let offset = 0; ; offset += 500) {
    const r = await listaRegister({ bolag, limit: 500, offset });
    klubbar.push(...r.klubbar);
    if (r.klubbar.length < 500) break;
  }
  const filer: Fil[] = [
    text("klubbregistret/klubbregistret.csv", csv(["id", "namn", "typ", "smeknamn", "kortnamn", "land", "sport", "ort", "webb", "färger", "status", "godkänd_av", "godkänd"], klubbar.map((k) => [k.id, k.namn, k.typ, k.smeknamn, k.kortnamn, k.land, k.sport, k.ort, k.webb, k.farger.join(" "), k.status, k.godkandAv, k.godkandAt]))),
    json("klubbregistret/klubbregistret.json", klubbar),
  ];
  for (const k of klubbar.filter((x) => x.harLogga)) {
    const l = await klubbLogga(k.id);
    if (l) filer.push({ namn: `klubbregistret/marken/${k.id}.${markestyp(l.typ)}`, data: l.bytes, klubb: k.id });
  }
  return filer;
}

/** En sparad halsduk (lib/halsduk/lager.ts): valen den är gjord med, bilden och stickfilerna. */
async function halsduksfiler(id: string, bolag: string, felet: (f: ExportFel) => void): Promise<Fil[]> {
  const h = await halsduken(id, bolag);
  if (!h) return [];
  const mapp = `halsdukar/${slug(h.namn)}-${h.id.slice(-6)}`;
  const [bild, stick] = await Promise.all([
    halsduksbild(id, bolag, 0),
    halsdukensStickfiler(id, bolag).catch((e) => {
      felet({ produkt: h.id, klubb: h.klubbNamn, text: e instanceof Error ? e.message : String(e) });
      return null;
    }),
  ]);
  return [
    json(`${mapp}/halsduk.json`, { id: h.id, namn: h.namn, klubb: h.klubbNamn, version: h.version, kontroll: h.rapport, halsduk: h.data }),
    ...(bild ? [{ namn: `${mapp}/framsida.png`, data: bild }] : []),
    ...(stick?.filer ?? []).map((f) => ({ namn: `${mapp}/stickfiler/${f.name}`, data: f.data })),
  ];
}

async function designfiler(id: string, bolag: string): Promise<Fil[]> {
  const design = await getDesign(id, bolag);
  if (!design) return [];
  const [kedja, handelser, material, bild, anvandning, delar, namnval] = await Promise.all([
    versionskedja(id, bolag).catch(() => []),
    designHandelser(id, bolag, 100_000),
    query<Record<string, unknown>>("SELECT club_id, club_name, season, shop_url, texts, mail, status, sent_at FROM poc_content_drafts WHERE design_id = $1 ORDER BY club_id", [id]).catch(() => []),
    designArt(design).catch(() => null),
    designAi(id, bolag),
    gallande(id),
    designensNamnval(id),
  ]);
  const mapp = `designer/${slug(design.name)}-${design.id.slice(-6)}`;
  return [
    json(`${mapp}/design.json`, { id: design.id, namn: design.name, kalla: { ...design.source, ...("artUrl" in design.source ? { artUrl: bild ? "motiv.png" : null } : {}) }, skapad: design.createdAt, versioner: kedja, ...(delar.length ? { tryckdelar: delar } : {}), ...(namnval.length ? { namnOchNummer: namnval } : {}) }),
    ...(bild ? [{ namn: `${mapp}/motiv.${bild[0] === 0x89 ? "png" : bild[0] === 0xff ? "jpg" : "svg"}`, data: bild }] : []),
    text(`${mapp}/handelser.csv`, somCsv(handelser)),
    text(`${mapp}/ai-anvandning.csv`, aiSomCsv(anvandning?.rader ?? [])),
    ...(material.length ? [json(`${mapp}/material.json`, material.map((m) => ({ klubb: m.club_id, namn: m.club_name, sasong: m.season, shop: m.shop_url, texter: m.texts, mejl: m.mail, status: m.status, skickat: m.sent_at })))] : []),
  ];
}

const FOTO: Record<string, string> = { "image/png": "png", "image/webp": "webp" };

/** Den uppladdade grafiken till motiven. */
async function mallarnasGrafik(bolag: string): Promise<Fil[]> {
  const grafik = await query<{ id: string; namn: string; data: Buffer }>("SELECT id, namn, data FROM image_graphics WHERE company_id = $1 ORDER BY created_at, id", [bolag]);
  return grafik.map((g) => ({ namn: `bildmallar/grafik/${slug(g.namn)}-${g.id.slice(-6)}.png`, data: g.data }));
}

/** Varför ett foto, och bilderna av det, inte lämnas ut. Tomt när rätten gäller. */
const utgangenRatt = (till: string | null) => (till && utgangen({ ratt: { till } }) ? `Rätten till fotot gick ut ${till}` : undefined);

async function mallfiler(id: string, bolag: string): Promise<Fil[]> {
  const [m] = await query<{ namn: string; typ: string; foto: Buffer; foto_typ: string; bredd: number; hojd: number; ytor: unknown; status: string; fotograf: string | null; kalla: string | null; till: string | null; grupp: unknown }>("SELECT namn, typ, foto, foto_typ, bredd, hojd, ytor, status, fotograf, ratt_kalla AS kalla, ratt_till::text AS till, grupp FROM image_templates WHERE id = $1 AND company_id = $2", [id, bolag]);
  if (!m) return [];
  const mapp = `bildmallar/${slug(m.namn)}-${id.slice(-6)}`;
  const utelamnad = utgangenRatt(m.till);
  return [json(`${mapp}/mall.json`, { namn: m.namn, typ: m.typ, bredd: m.bredd, hojd: m.hojd, ytor: m.ytor, status: m.status, ...(m.fotograf || m.kalla || m.till ? { ratt: { fotograf: m.fotograf, kalla: m.kalla, till: m.till } } : {}), ...(m.grupp ? { grupp: m.grupp } : {}), ...(utelamnad ? { utelamnat: `Fotot och bilderna av det. ${utelamnad}.` } : {}) }), { namn: `${mapp}/foto.${FOTO[m.foto_typ] ?? "jpg"}`, ...(utelamnad ? { data: Buffer.alloc(0), utelamnad } : { data: m.foto }) }];
}

async function korningsfiler(id: string, bolag: string): Promise<Fil[]> {
  const rader = await query<{ club_id: string; mall: string; template_id: string; till: string | null }>(
    "SELECT x.club_id, t.namn AS mall, r.template_id, t.ratt_till::text AS till FROM image_runs r JOIN image_results x ON x.run_id = r.id JOIN image_templates t ON t.id = r.template_id WHERE r.id = $1 AND r.company_id = $2 AND x.status = 'godkand' ORDER BY x.club_id",
    [id, bolag],
  );
  const filer: Fil[] = [];
  for (const r of rader) {
    const utelamnad = utgangenRatt(r.till);
    const png = utelamnad ? Buffer.alloc(0) : await korningensBild(id, r.club_id);
    if (png) filer.push({ namn: `bildmallar/${slug(r.mall)}-${r.template_id.slice(-6)}/${id.slice(-6)}/${r.club_id}.png`, data: png, klubb: r.club_id, utelamnad });
  }
  return filer;
}

async function markesfiler(klubb: string): Promise<Fil[]> {
  if (!/^[a-z0-9-]{1,120}$/.test(klubb)) return [];
  const egen = await klubbLogga(klubb).catch(() => null);
  if (egen) return [{ namn: `klubbmarken/${klubb}.${markestyp(egen.typ)}`, data: egen.bytes, klubb }];
  const svg = await vektormarke(klubb);
  if (svg) return [{ namn: `klubbmarken/${klubb}.svg`, data: Buffer.from(svg), klubb }];
  for (const d of ["logos-hd", "logos"]) {
    const png = await readFile(path.join(CLUBS_DIR, d, `${klubb}.png`)).catch(() => null);
    if (png) return [{ namn: `klubbmarken/${klubb}.png`, data: png, klubb }];
  }
  return [];
}
