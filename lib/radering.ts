import { rm } from "node:fs/promises";
import path from "node:path";
import { korningensMapp } from "@/lib/bildmallar/korning";
import { oanvandaEgna, raderaEgna } from "@/lib/egna/lager";
import { halsdukarAttRadera, raderaHalsduksfiler, raderaHalsdukar } from "@/lib/halsduk/lager";
import { logga, type Vem } from "@/lib/handelser/logg";
import { taBortExport } from "@/lib/koppling/export";
import { bolagetsWordmarks, raderaWordmarks } from "@/lib/newwave/wordmark/store";
import { nwgSchemaKlar } from "@/lib/nwg/stil";
import { glomDesigner } from "@/lib/poc/build";
import { type ContentDraft, listDrafts, mediafiler } from "@/lib/poc/content";
import { query, tx } from "@/lib/poc/db";
import { glomFiler } from "@/lib/salj/fil";
import { deleteFile } from "@/lib/store";

/**
 * Radering (leverantörssvaret 5.3.8): en design, en förenings material, bolagets material eller allt i bolaget, alltid
 * med en torrkörning först som säger vad som tas bort och vad som står kvar.
 *
 * - **Design:** designens klubbprodukter, materialet (utkast, texter, mejl) och AI-bilderna, och designen själv när
 *   inget står kvar.
 * - **Förening:** föreningens klubbprodukter, material, AI-bilder och sparade halsdukar i bolaget, med designerna som
 *   är gjorda av halsdukarna, och förslagen med mockuper till den.
 * - **Material:** bolagets material och AI-bilder. Designerna och produkterna står kvar.
 * - **Allt:** materialet, AI-bilderna, produkterna, designerna med sina uppladdade filer, bolagets egna wordmarks,
 *   bildmallarna med sina bilder, bolagets egna produkter, de sparade halsdukarna, förslagen med kundernas svar och
 *   de nya kunderna, planerna och exporterna, och bilderna som ritats och sparats på disk.
 *
 * Med halsdukarna går fotona, namnteckningarna och motiven som laddats upp till dem, om ingen annan halsduk bär dem.
 * Säljmaterialet (lib/salj) är material: det går med bolagets, och med föreningens när det bara handlar om den.
 * Med materialet går alltid bilderna och filmen som är gjorda av det. Ett annat bolags filer rörs aldrig, utom ritade
 * bilder i den gemensamma cachen, som görs om när de behövs.
 *
 * Det som inte raderas: produkter i en order (ordern och bokföringen behöver dem), produkter som ligger hos New Wave
 * (de stängs av där först), designerna och wordmarken som de produkterna är gjorda med, händelseloggen (den säger att
 * raderingen gjordes) och AI-loggen (vad AI användes till, aldrig innehållet), klubbregistret, användarna, försäljningskanalerna, priserna, inställningarna för halsduken (färgpaketen, nivåerna och de spärrade orden) och den
 * inlästa försäljningen (utan kunduppgifter; varje inläsning går att ångra för sig).
 */

export type Omfang = { typ: "design"; designId: string } | { typ: "klubb"; clubId: string } | { typ: "material" } | { typ: "allt" };
/** Det som bara gäller hela bolaget. */
export type AlltPlan = { designer: number; wordmarks: number; bildmallar: number; forslag: number; planer: number; exporter: number; filer: number; /** Bolagets egna produkter (lib/egna), när det finns några. */ egna?: number; /** Kunder i förslag som inte finns i klubbregistret. */ nyaKunder?: number; kvar: { designer: number; wordmarks: number } };
export type Plan = { produkter: number; utkast: number; bilder: number; /** Säljblad, kataloger och presentationer, när det finns några. */ saljmaterial?: number; /** Förslagen med mockuper till föreningen, när det finns några. */ forslag?: number; design: boolean; kvar: { iOrder: number; hosNewWave: number }; /** Klubbens eller bolagets sparade halsdukar, och klubbens designer som är gjorda av dem, när det finns några. */ halsdukar?: number; halsduksdesigner?: number; allt?: AlltPlan };

const FIL = /^\/api\/v1\/files\/([0-9a-f-]{36}\.(?:png|jpg))$/;

/** Bolagets klubbprodukter i omfånget, med varför en produkt inte får raderas. */
async function produkter(bolag: string, o: Omfang) {
  if (o.typ === "material") return [];
  return query<{ id: string; design_id: string; i_order: boolean; hos_nw: boolean }>(
    `SELECT c.id, c.design_id,
       EXISTS (SELECT 1 FROM order_lines l WHERE l.club_product_id = c.id) OR EXISTS (SELECT 1 FROM b2b_order_lines b WHERE b.club_product_id = c.id) AS i_order,
       EXISTS (SELECT 1 FROM nwg_styles s WHERE s.club_product_id = c.id AND s.sent_at IS NOT NULL) AS hos_nw
     FROM club_products c JOIN designs d ON d.id = c.design_id
     WHERE d.company_id = $1 AND ${o.typ === "design" ? "c.design_id = $2" : o.typ === "klubb" ? "c.club_id = $2" : "$2::text IS NULL"}`,
    [bolag, o.typ === "design" ? o.designId : o.typ === "klubb" ? o.clubId : null],
  );
}

/** Materialets utkast i omfånget. */
async function utkast(bolag: string, o: Omfang) {
  const villkor = o.typ === "design" ? "u.design_id = $2" : o.typ === "klubb" ? "u.club_id = $2" : "$2::text IS NULL";
  return query<{ id: string }>(`SELECT u.id FROM poc_content_drafts u JOIN designs d ON d.id = u.design_id WHERE d.company_id = $1 AND ${villkor}`, [bolag, o.typ === "design" ? o.designId : o.typ === "klubb" ? o.clubId : null]);
}

/** AI-bilderna i omfånget (miljöbilder och plaggbilder). */
async function bilder(bolag: string, o: Omfang) {
  const villkor = o.typ === "design" ? "p.design_id = $2" : o.typ === "klubb" ? "p.club_id = $2" : "$2::text IS NULL";
  const varde = o.typ === "design" ? o.designId : o.typ === "klubb" ? o.clubId : null;
  const rader: { tabell: string; club_product_id: string; url: string }[] = [];
  for (const tabell of ["poc_scene_photos", "poc_garment_photos"])
    rader.push(...(await query<{ club_product_id: string; url: string }>(`SELECT p.club_product_id, p.url FROM ${tabell} p JOIN designs d ON d.id = p.design_id WHERE d.company_id = $1 AND ${villkor}`, [bolag, varde])).map((r) => ({ tabell, ...r })));
  return rader;
}

/**
 * Förslagen med mockuper till föreningen: mockuperna finns bara där, och ingen annanstans. Också de som gjordes när den
 * var en ny kund (lib/forslag/nykund.ts). Ett förslag ur sortimentet är bara ett urval av produkterna, och står kvar.
 */
async function forslagen(bolag: string, o: Omfang) {
  if (o.typ !== "klubb") return [];
  return (await query<{ id: string }>("SELECT p.id FROM proposals p WHERE p.company_id = $1 AND p.varor IS NOT NULL AND (p.club_id = $2 OR EXISTS (SELECT 1 FROM proposal_customers k WHERE k.id = p.customer_id AND k.klubb_id = $2))", [bolag, o.clubId])).map((r) => r.id);
}

/** Säljmaterialet i omfånget. En katalog över flera klubbar står kvar när en av dem raderas: produkterna läses när den visas. */
async function saljmaterial(bolag: string, o: Omfang, forslag: string[]) {
  if (o.typ === "design") return [];
  return (await query<{ id: string }>("SELECT id FROM sales_docs WHERE company_id = $1 AND ($2::text IS NULL OR club_ids = ARRAY[$2::text] OR proposal_id = ANY($3))", [bolag, o.typ === "klubb" ? o.clubId : null, forslag])).map((r) => r.id);
}

const PAGAENDE = ["poc_season_plans", "nwg_trebilder"] as const;
/** Tabeller som en annan modul skapar först när den används. */
async function finns(tabell: (typeof PAGAENDE)[number]): Promise<boolean> {
  return Boolean((await query<{ t: string | null }>("SELECT to_regclass($1)::text AS t", [tabell]))[0]?.t);
}

/** Allt annat i bolaget som går när allt raderas: id:n, och det som måste stå kvar för det som står kvar. */
async function resten(bolag: string, kvarProdukter: { design_id: string }[], fria: string[]) {
  const behallna = new Set(kvarProdukter.map((p) => p.design_id));
  const [designer, mallar, korningar, forslag, kunder, exporter, wordmarks, egna, tre] = await Promise.all([
    query<{ id: string }>("SELECT id FROM designs WHERE company_id = $1", [bolag]),
    query<{ id: string }>("SELECT id FROM image_templates WHERE company_id = $1", [bolag]),
    query<{ id: string; filer: number }>("SELECT r.id, count(x.fil)::int AS filer FROM image_runs r LEFT JOIN image_results x ON x.run_id = r.id WHERE r.company_id = $1 GROUP BY r.id", [bolag]),
    query<{ id: string }>("SELECT id FROM proposals WHERE company_id = $1", [bolag]),
    query<{ id: string }>("SELECT id FROM proposal_customers WHERE company_id = $1", [bolag]),
    query<{ id: string; delar: unknown[] }>("SELECT id, delar FROM exporter WHERE company_id = $1", [bolag]),
    bolagetsWordmarks(bolag),
    oanvandaEgna(bolag, fria),
    (await finns("nwg_trebilder")) && fria.length ? query<{ url: string }>("SELECT url FROM nwg_trebilder WHERE club_product_id = ANY($1)", [fria]) : [],
  ]);
  const bortDesigner = designer.map((d) => d.id).filter((id) => !behallna.has(id));
  const planer = (await finns("poc_season_plans")) ? await query<{ id: string }>("SELECT p.id FROM poc_season_plans p JOIN designs d ON d.id = p.design_id WHERE d.company_id = $1 AND p.status <> 'pågår'", [bolag]) : [];
  // Ett wordmark står kvar när en design som står kvar, i det här eller ett annat bolag, ritas med det.
  const anvanda = new Set((await query<{ mall: string }>("SELECT DISTINCT source->>'template' AS mall FROM designs WHERE source->>'type' = 'ordmall' AND NOT (id = ANY($1))", [bortDesigner])).map((r) => r.mall));
  for (const w of wordmarks) if (anvanda.has(w.id) && w.small) anvanda.add(w.small);
  const bortWordmarks = wordmarks.filter((w) => !anvanda.has(w.id)).map((w) => w.id);
  return {
    designer: bortDesigner,
    mallar: mallar.map((m) => m.id),
    korningar,
    forslag: forslag.map((f) => f.id),
    kunder: kunder.map((k) => k.id),
    exporter,
    planer: planer.map((x) => x.id),
    wordmarks: bortWordmarks,
    egna,
    tre: tre.map((t) => t.url),
    kvar: { designer: designer.length - bortDesigner.length, wordmarks: wordmarks.length - bortWordmarks.length },
  };
}

/** Vad radering i omfånget skulle göra, utan att något ändras. */
export async function raderingsplan(bolag: string, o: Omfang): Promise<Plan> {
  // New Waves tabeller skapas av sin modul: i en ny miljö är de kanske inte där än.
  await nwgSchemaKlar();
  const f = await forslagen(bolag, o);
  const [p, u, b, s] = await Promise.all([produkter(bolag, o), utkast(bolag, o), bilder(bolag, o), saljmaterial(bolag, o, f)]);
  const fria = p.filter((x) => !x.i_order && !x.hos_nw);
  const designTom = o.typ === "design" && fria.length === p.length;
  if (o.typ === "design") {
    const [d] = await query("SELECT 1 FROM designs WHERE id = $1 AND company_id = $2", [o.designId, bolag]);
    if (!d) throw new Error("Designen finns inte.");
  }
  const sparade = o.typ === "klubb" || o.typ === "allt" ? await halsdukarAttRadera(bolag, o.typ === "klubb" ? o.clubId : null, fria.map((x) => x.id)) : null;
  const plan: Plan = { produkter: fria.length, utkast: u.length, bilder: b.length, ...(s.length ? { saljmaterial: s.length } : {}), ...(f.length ? { forslag: f.length } : {}), design: designTom, kvar: { iOrder: p.filter((x) => x.i_order).length, hosNewWave: p.filter((x) => !x.i_order && x.hos_nw).length }, ...(sparade?.halsdukar.length ? { halsdukar: sparade.halsdukar.length } : {}), ...(sparade?.designer.length ? { halsduksdesigner: sparade.designer.length } : {}) };
  if (o.typ !== "allt") return plan;
  const r = await resten(
    bolag,
    p.filter((x) => x.i_order || x.hos_nw),
    fria.map((x) => x.id),
  );
  const [grafik] = await query<{ n: number }>("SELECT count(*)::int AS n FROM image_graphics WHERE company_id = $1", [bolag]);
  const filer = grafik.n + new Set([...b.map((x) => x.url), ...r.tre]).size + r.korningar.reduce((n, k) => n + k.filer, 0) + r.exporter.reduce((n, e) => n + (e.delar?.length ?? 0), 0);
  return { ...plan, allt: { designer: r.designer.length, wordmarks: r.wordmarks.length, bildmallar: r.mallar.length, forslag: r.forslag.length, planer: r.planer.length, exporter: r.exporter.length, filer, ...(r.egna.length ? { egna: r.egna.length } : {}), ...(r.kunder.length ? { nyaKunder: r.kunder.length } : {}), kvar: r.kvar } };
}

/** Filerna på disk som `filer` ger för utkasten, några utkast åt gången. */
async function utkastensFiler(ids: string[], filer: (d: ContentDraft) => Promise<string[]>): Promise<string[]> {
  const ut: string[] = [];
  for (let i = 0; i < ids.length; i += 50) ut.push(...(await Promise.all((await listDrafts({ bolag: null, ids: ids.slice(i, i + 50) })).map(filer))).flat());
  return ut;
}

/** Raderar det som planen säger, och skriver raderingen i händelseloggen. */
export async function radera(bolag: string, o: Omfang, vem: Vem): Promise<Plan> {
  const plan = await raderingsplan(bolag, o);
  const f = await forslagen(bolag, o);
  const [p, u, b, s] = await Promise.all([produkter(bolag, o), utkast(bolag, o), bilder(bolag, o), saljmaterial(bolag, o, f)]);
  const fria = p.filter((x) => !x.i_order && !x.hos_nw).map((x) => x.id);
  const filer = new Set<string>();
  // En fel sats i en transaktion avbryter hela: tabellen för 3D-bilderna prövas före.
  const tre = await finns("nwg_trebilder");
  const allt =
    o.typ === "allt"
      ? await resten(
          bolag,
          p.filter((x) => x.i_order || x.hos_nw),
          fria,
        )
      : null;
  // Materialets bilder och film innehåller AI-bilderna. Adresserna räknas ut medan raderna finns kvar.
  const { filmfiler } = await import("@/lib/poc/film");
  const ritat = allt ? [] : await utkastensFiler(u.map((x) => x.id), async (d) => [...(await mediafiler(d)), ...(await filmfiler(d))]);
  let halsduksfiler: string[] = [];
  await tx(async (db) => {
    // De sparade halsdukarna: de kan bära namn, ett foto och namnteckningar. Filerna läses medan raderna finns kvar.
    const hd = o.typ === "klubb" || o.typ === "allt" ? await halsdukarAttRadera(bolag, o.typ === "klubb" ? o.clubId : null, fria, db) : { halsdukar: [], designer: [] };
    halsduksfiler = await raderaHalsdukar({ halsdukar: hd.halsdukar, designer: [...hd.designer, ...(allt?.designer ?? []), ...(o.typ === "design" && plan.design ? [o.designId] : [])], produkter: fria }, db);
    for (const r of b) {
      await query(`DELETE FROM ${r.tabell} WHERE club_product_id = $1`, [r.club_product_id], db);
      filer.add(r.url);
    }
    // Originalen till beskurna AI-bilder (lib/poc/original.ts).
    for (const r of await query<{ url: string }>("DELETE FROM poc_ai_original WHERE club_product_id = ANY($1) RETURNING url", [[...b.map((x) => x.club_product_id), ...fria]], db)) filer.add(r.url);
    if (u.length) {
      await query("DELETE FROM poc_material_godkant WHERE draft_id = ANY($1)", [u.map((x) => x.id)], db);
      await query("DELETE FROM poc_content_drafts WHERE id = ANY($1)", [u.map((x) => x.id)], db);
    }
    // Säljmaterialet; länkarna det delats med följer med.
    if (s.length) await query("DELETE FROM sales_docs WHERE id = ANY($1) AND company_id = $2", [s, bolag], db);
    // Kundens svar följer med förslagen.
    if (f.length) await query("DELETE FROM proposals WHERE id = ANY($1) AND company_id = $2", [f, bolag], db);
    // Anmälningarna om AI-märkningen (lib/ai/bolag.ts) kan ha en e-postadress: de följer med materialet.
    if (o.typ !== "design") await query("DELETE FROM ai_anmalan WHERE company_id = $1 AND ($2::text IS NULL OR club_id = $2)", [bolag, o.typ === "klubb" ? o.clubId : null], db);
    if (fria.length) {
      if (tre) for (const t of await query<{ url: string }>("DELETE FROM nwg_trebilder WHERE club_product_id = ANY($1) RETURNING url", [fria], db)) filer.add(t.url);
      // Underlagen till New Wave för produkter som aldrig laddats upp, och kanalernas läge för dem.
      await query("DELETE FROM nwg_styles WHERE club_product_id = ANY($1) AND sent_at IS NULL", [fria], db);
      await query("DELETE FROM kanal_status WHERE club_product_id = ANY($1)", [fria], db);
      await query("DELETE FROM club_products WHERE id = ANY($1)", [fria], db);
    }
    if (hd.designer.length) {
      await query("DELETE FROM kanal_designer WHERE design_id = ANY($1)", [hd.designer], db);
      await query("DELETE FROM designs WHERE id = ANY($1) AND company_id = $2", [hd.designer, bolag], db);
    }
    // Klubbens egna inställningar av designerna: namn och nummer, och tryckets delar.
    if (o.typ === "klubb") for (const t of ["namn_nummer_val", "tryckdelar"]) await query(`DELETE FROM ${t} WHERE company_id = $1 AND club_id = $2`, [bolag, o.clubId], db);
    if (o.typ === "design" && plan.design) {
      await query("UPDATE designs SET parent_id = NULL WHERE parent_id = $1", [o.designId], db);
      await query("DELETE FROM designs WHERE id = $1 AND company_id = $2", [o.designId, bolag], db);
    }
    if (allt) {
      await query("DELETE FROM kanal_designer WHERE design_id = ANY($1)", [allt.designer], db);
      await query("DELETE FROM designs WHERE id = ANY($1) AND company_id = $2", [allt.designer, bolag], db);
      // Mallens körningar och deras rader följer med.
      await query("DELETE FROM image_templates WHERE id = ANY($1) AND company_id = $2", [allt.mallar, bolag], db);
      await query("DELETE FROM image_graphics WHERE company_id = $1", [bolag], db);
      // Kundernas svar följer med förslagen, och de nya kundernas märken med kunderna.
      await query("DELETE FROM proposals WHERE id = ANY($1) AND company_id = $2", [allt.forslag, bolag], db);
      await query("DELETE FROM club_marks WHERE club_id = ANY($1)", [allt.kunder], db);
      await query("DELETE FROM proposal_customers WHERE id = ANY($1) AND company_id = $2", [allt.kunder, bolag], db);
      await query("DELETE FROM sales_arguments WHERE company_id = $1", [bolag], db);
      if (allt.planer.length) await query("DELETE FROM poc_season_plans WHERE id = ANY($1)", [allt.planer], db);
    }
  });
  // Filerna tas bort efteråt, och bara de som ingen annan rad använder.
  for (const url of filer) {
    const anvands = await query("SELECT 1 FROM poc_scene_photos WHERE url = $1 UNION ALL SELECT 1 FROM poc_garment_photos WHERE url = $1 UNION ALL SELECT 1 FROM poc_ai_original WHERE url = $1 LIMIT 1", [url]);
    const fil = FIL.exec(url);
    if (!anvands.length && fil) await deleteFile(fil[1]).catch(() => false);
  }
  await raderaHalsduksfiler(halsduksfiler);
  for (const f of ritat) await rm(f, { force: true });
  // Säljmaterialets och förslagens filer görs om när någon hämtar dem.
  await glomFiler();
  glomDesigner();
  if (allt) {
    await raderaWordmarks(bolag, allt.wordmarks);
    await raderaEgna(bolag, allt.egna);
    for (const k of allt.korningar) await rm(korningensMapp(k.id), { recursive: true, force: true });
    for (const e of allt.exporter) await taBortExport(e.id, bolag);
    // De ritade bilderna på disk är namngivna efter sitt innehåll och ritas om när de behövs: hela cachen töms. De
    // andra bolagens filmer står kvar, för de klipps inte om av sig själva.
    await rm(path.join(process.cwd(), ".data", "poc", "previews"), { recursive: true, force: true });
    const { tomMaterial } = await import("@/lib/poc/film");
    await tomMaterial(await utkastensFiler((await query<{ id: string }>("SELECT id FROM poc_content_drafts")).map((r) => r.id), filmfiler));
  }
  await logga({ handelse: "raderad", vem, companyId: bolag, ...(o.typ === "design" ? { designId: o.designId } : o.typ === "klubb" ? { clubId: o.clubId } : {}), detalj: { omfang: o.typ, ...plan } });
  return plan;
}
