import { rm } from "node:fs/promises";
import path from "node:path";
import { korningensMapp } from "@/lib/bildmallar/korning";
import { oanvandaEgna, raderaEgna, taBortKategori } from "@/lib/egna/lager";
import { halsdukarAttRadera, raderaHalsduksfiler, raderaHalsdukar } from "@/lib/halsduk/lager";
import { VisaFel } from "@/lib/fel";
import { logga, type Vem } from "@/lib/handelser/logg";
import { taBortExport } from "@/lib/koppling/export";
import { bolagetsWordmarks, raderaWordmarks } from "@/lib/newwave/wordmark/store";
import { nwgSchemaKlar } from "@/lib/nwg/stil";
import { glomDesigner } from "@/lib/poc/build";
import { type ContentDraft, listDrafts, mediafiler } from "@/lib/poc/content";
import { type Db, query, tx } from "@/lib/poc/db";
import { glomFiler } from "@/lib/salj/fil";
import { glomKorningar } from "@/lib/salj/underlag";
import { deleteFile } from "@/lib/store";

/**
 * Radering (leverantörssvaret 5.3.8): en design, en förenings material, bolagets material eller allt i bolaget, alltid
 * med en torrkörning först som säger vad som tas bort och vad som står kvar.
 *
 * - **Design:** designens klubbprodukter, materialet (utkast, texter, mejl) och AI-bilderna, och designen själv när
 *   inget står kvar och inget förslag som gäller ritas med den.
 * - **Förening:** föreningens klubbprodukter, material, AI-bilder, bilder ur bildmallarna och sparade halsdukar i
 *   bolaget, med designerna som är gjorda av halsdukarna, förslagen med mockuper till den, och den nya kund den var
 *   innan den blev en klubb, med märket.
 * - **Material:** bolagets material, AI-bilder och bilderna ur bildmallarna. Designerna, produkterna, och mallarna med
 *   sina foton och sin grafik, står kvar.
 * - **Allt:** materialet, AI-bilderna, produkterna, designerna med sina uppladdade filer, bolagets egna wordmarks,
 *   bildmallarna med sina bilder, bolagets egna produkter och kategorierna som inget längre använder, de sparade
 *   halsdukarna, förslagen med kundernas svar och de nya kunderna, säljmaterialets kontakt och villkor, planerna och
 *   exporterna, och bilderna som ritats och sparats på disk.
 *
 * Med halsdukarna går fotona, namnteckningarna och motiven som laddats upp till dem, om ingen annan halsduk bär dem.
 * Säljmaterialet (lib/salj) är material: det går med bolagets, och med föreningens när det bara handlar om den.
 * Med materialet går alltid bilderna och filmen som är gjorda av det, och varje fil bland dem som inget utkast längre
 * använder. Ett annat bolags filer rörs aldrig, utom ritade bilder i den gemensamma cachen, som görs om när de behövs.
 *
 * Det som inte raderas: produkter i en order (ordern och bokföringen behöver dem), produkter som ligger hos New Wave
 * (de stängs av där först), designerna och wordmarken som de produkterna är gjorda med, händelseloggen (den säger att
 * raderingen gjordes) och AI-loggen (vad AI användes till, aldrig innehållet), klubbregistret, användarna, försäljningskanalerna, priserna, teknikreglerna (utom en borttagen kategoris egna), inställningarna för halsduken (färgpaketen, nivåerna och de spärrade orden) och den
 * inlästa försäljningen (utan kunduppgifter; varje inläsning går att ångra för sig).
 */

export type Omfang = { typ: "design"; designId: string } | { typ: "klubb"; clubId: string } | { typ: "material" } | { typ: "allt" };
/** Det som bara gäller hela bolaget. */
export type AlltPlan = { designer: number; wordmarks: number; bildmallar: number; forslag: number; planer: number; exporter: number; filer: number; /** Bolagets egna produkter (lib/egna), när det finns några. */ egna?: number; /** Kunder i förslag som inte finns i klubbregistret. */ nyaKunder?: number; /** Produktkategorier som ingen kvarvarande produkt använder. */ kategorier?: number; /** Säljmaterialets kontakt och villkor. */ uppgifter?: number; kvar: { designer: number; wordmarks: number; /** Reglerna för teknikerna är en inställning och står kvar. */ regler?: number } };
export type Plan = { produkter: number; utkast: number; bilder: number; /** Säljblad, kataloger och presentationer, när det finns några. */ saljmaterial?: number; /** Förslagen med mockuper till föreningen, när det finns några. */ forslag?: number; /** De nya kunder som föreningen var innan den blev en klubb. */ nyaKunder?: number; /** Bilderna ur bildmallarna, och körningarna som blir tomma. */ mallbilder?: number; mallkorningar?: number; design: boolean; kvar: { iOrder: number; hosNewWave: number; /** Förslag som gäller och ritas med designen, som därför står kvar. */ forslag?: number; /** Designer av klubbens halsdukar som används i ett förslag till någon annan. */ halsduksdesigner?: number; /** Färdiga exporter som kan ha det raderade i sig, tills de tas bort av sig själva. */ exporter?: number }; /** Klubbens eller bolagets sparade halsdukar, och klubbens designer som är gjorda av dem, när det finns några. */ halsdukar?: number; halsduksdesigner?: number; allt?: AlltPlan };

const FIL = /^\/api\/v1\/files\/([0-9a-f-]{36}\.(?:png|jpg))$/;

/** Stilen ligger hos New Wave, eller är på väg dit just nu (kön i lib/nwg/stil.ts låser den så länge). */
const HOS_NW = "sent_at IS NOT NULL OR (begard = 'uppladdning' AND last_till > now())";

/** Bolagets klubbprodukter i omfånget, med varför en produkt inte får raderas. */
async function produkter(bolag: string, o: Omfang) {
  if (o.typ === "material") return [];
  return query<{ id: string; design_id: string; i_order: boolean; hos_nw: boolean }>(
    `SELECT c.id, c.design_id,
       EXISTS (SELECT 1 FROM order_lines l WHERE l.club_product_id = c.id) OR EXISTS (SELECT 1 FROM b2b_order_lines b WHERE b.club_product_id = c.id) AS i_order,
       EXISTS (SELECT 1 FROM nwg_styles s WHERE s.club_product_id = c.id AND (${HOS_NW})) AS hos_nw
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
  return (await query<{ id: string }>("SELECT p.id FROM proposals p WHERE p.company_id = $1 AND ((p.varor IS NOT NULL AND p.club_id = $2) OR p.customer_id = ANY($3))", [bolag, o.clubId, await nyaKunder(bolag, o)])).map((r) => r.id);
}

/** Föreningen som ny kund (lib/forslag/nykund.ts), innan den lades in i klubbregistret. */
async function nyaKunder(bolag: string, o: Omfang) {
  if (o.typ !== "klubb") return [];
  return (await query<{ id: string }>("SELECT id FROM proposal_customers WHERE company_id = $1 AND klubb_id = $2", [bolag, o.clubId])).map((r) => r.id);
}

/**
 * Vilka av designerna som ett förslag ritas med, och i hur många förslag: mockuperna ritas ur designen när kunden
 * öppnar länken. Designen står därför kvar tills förslaget är återkallat eller borttaget. `utom`: förslag som raderas samtidigt.
 */
async function iForslag(bolag: string, designer: string[], utom: string[], db?: Db): Promise<Map<string, number>> {
  if (!designer.length) return new Map();
  const rader = await query<{ id: string; n: number }>(
    `SELECT d.id, count(*)::int AS n FROM unnest($2::text[]) AS d(id) JOIN proposals p ON p.varor @> jsonb_build_array(jsonb_build_object('designId', d.id))
     WHERE p.company_id = $1 AND p.aterkallad_at IS NULL AND NOT (p.id = ANY($3)) GROUP BY d.id`,
    [bolag, designer, utom],
    db,
  );
  return new Map(rader.map((r) => [r.id, r.n]));
}

/** Klubbens eller bolagets sparade halsdukar, med klubbens designer som är gjorda av dem. `iForslag`: designerna som står kvar för att ett förslag använder dem. */
async function halsdukar(bolag: string, o: Omfang, fria: string[], forslag: string[], db?: Db) {
  if (o.typ !== "klubb" && o.typ !== "allt") return { halsdukar: [], designer: [], iForslag: 0 };
  const h = await halsdukarAttRadera(bolag, o.typ === "klubb" ? o.clubId : null, fria, db);
  const anvands = await iForslag(bolag, h.designer, forslag, db);
  return { halsdukar: h.halsdukar, designer: h.designer.filter((d) => !anvands.has(d)), iForslag: anvands.size };
}

/**
 * Körningarna i bildmallarna som omfånget rör: klubbens bilder, eller bolagets alla, för de godkända är material i
 * portalen. `tom`: ingen klubb är kvar i körningen, och den går med. När allt raderas går de med mallarna (`resten`).
 */
async function mallkorningar(bolag: string, o: Omfang) {
  if (o.typ !== "klubb" && o.typ !== "material") return [];
  return query<{ id: string; bilder: number; tom: boolean }>(
    `SELECT r.id, (SELECT count(x.fil)::int FROM image_results x WHERE x.run_id = r.id AND ($2::text IS NULL OR x.club_id = $2)) AS bilder,
       ($2::text IS NULL OR cardinality(array_remove(r.club_ids, $2)) = 0) AS tom
     FROM image_runs r WHERE r.company_id = $1 AND ($2::text IS NULL OR $2 = ANY(r.club_ids))`,
    [bolag, o.typ === "klubb" ? o.clubId : null],
  );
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
  // Kategorierna som ingen kvarvarande produkt använder, i någon av sina versioner. Deras egna regler går med dem.
  const kategorier = (
    await query<{ id: string }>(
      `SELECT k.id FROM produktkategorier k WHERE k.company_id = $1 AND NOT EXISTS (
         SELECT 1 FROM egna_produkter p LEFT JOIN egna_produkt_versioner v ON v.produkt_id = p.id
         WHERE p.company_id = $1 AND NOT (p.id = ANY($2)) AND k.id IN (p.data->>'kategori', v.data->>'kategori'))`,
      [bolag, egna],
    )
  ).map((k) => k.id);
  const [[regler], [uppgifter]] = await Promise.all([
    query<{ n: number }>("SELECT count(*)::int AS n FROM teknikregler WHERE company_id = $1 AND NOT (kategori = ANY($2))", [bolag, kategorier]),
    query<{ n: number }>("SELECT count(*)::int AS n FROM sales_settings WHERE company_id = $1", [bolag]),
  ]);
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
    kategorier,
    uppgifter: uppgifter.n,
    tre: tre.map((t) => t.url),
    kvar: { designer: designer.length - bortDesigner.length, wordmarks: wordmarks.length - bortWordmarks.length, ...(regler.n ? { regler: regler.n } : {}) },
  };
}

/** Vad radering i omfånget skulle göra, utan att något ändras. */
export async function raderingsplan(bolag: string, o: Omfang): Promise<Plan> {
  // New Waves tabeller skapas av sin modul: i en ny miljö är de kanske inte där än.
  await nwgSchemaKlar();
  const f = await forslagen(bolag, o);
  const [p, u, b, s, kunder, korningar] = await Promise.all([produkter(bolag, o), utkast(bolag, o), bilder(bolag, o), saljmaterial(bolag, o, f), nyaKunder(bolag, o), mallkorningar(bolag, o)]);
  const fria = p.filter((x) => !x.i_order && !x.hos_nw);
  const forslagMed = o.typ === "design" ? ((await iForslag(bolag, [o.designId], [])).get(o.designId) ?? 0) : 0;
  const designTom = o.typ === "design" && fria.length === p.length && !forslagMed;
  if (o.typ === "design") {
    const [d] = await query("SELECT 1 FROM designs WHERE id = $1 AND company_id = $2", [o.designId, bolag]);
    if (!d) throw new Error("Designen finns inte.");
  }
  const sparade = await halsdukar(bolag, o, fria.map((x) => x.id), f);
  const [mallbilder, tomma] = [korningar.reduce((n, k) => n + k.bilder, 0), korningar.filter((k) => k.tom).length];
  const [iExport] = o.typ === "allt" ? [{ n: 0 }] : await query<{ n: number }>("SELECT count(*)::int AS n FROM exporter WHERE company_id = $1 AND jsonb_array_length(delar) > 0 AND ($2::text IS NULL OR design_id IS NULL OR design_id = $2)", [bolag, o.typ === "design" ? o.designId : null]);
  const plan: Plan = {
    produkter: fria.length,
    utkast: u.length,
    bilder: b.length,
    ...(s.length ? { saljmaterial: s.length } : {}),
    ...(f.length ? { forslag: f.length } : {}),
    ...(kunder.length ? { nyaKunder: kunder.length } : {}),
    ...(mallbilder ? { mallbilder } : {}),
    ...(tomma ? { mallkorningar: tomma } : {}),
    design: designTom,
    kvar: { iOrder: p.filter((x) => x.i_order).length, hosNewWave: p.filter((x) => !x.i_order && x.hos_nw).length, ...(forslagMed ? { forslag: forslagMed } : {}), ...(sparade.iForslag ? { halsduksdesigner: sparade.iForslag } : {}), ...(iExport.n ? { exporter: iExport.n } : {}) },
    ...(sparade.halsdukar.length ? { halsdukar: sparade.halsdukar.length } : {}),
    ...(sparade.designer.length ? { halsduksdesigner: sparade.designer.length } : {}),
  };
  if (o.typ !== "allt") return plan;
  const r = await resten(
    bolag,
    p.filter((x) => x.i_order || x.hos_nw),
    fria.map((x) => x.id),
  );
  const [grafik] = await query<{ n: number }>("SELECT count(*)::int AS n FROM image_graphics WHERE company_id = $1", [bolag]);
  const filer = grafik.n + new Set([...b.map((x) => x.url), ...r.tre]).size + r.korningar.reduce((n, k) => n + k.filer, 0) + r.exporter.reduce((n, e) => n + (e.delar?.length ?? 0), 0);
  return { ...plan, allt: { designer: r.designer.length, wordmarks: r.wordmarks.length, bildmallar: r.mallar.length, forslag: r.forslag.length, planer: r.planer.length, exporter: r.exporter.length, filer, ...(r.egna.length ? { egna: r.egna.length } : {}), ...(r.kunder.length ? { nyaKunder: r.kunder.length } : {}), ...(r.kategorier.length ? { kategorier: r.kategorier.length } : {}), ...(r.uppgifter ? { uppgifter: r.uppgifter } : {}), kvar: r.kvar } };
}

/** Filerna på disk som `filer` ger för utkasten, några utkast åt gången. */
async function utkastensFiler(ids: string[], filer: (d: ContentDraft) => Promise<string[]>): Promise<string[]> {
  const ut: string[] = [];
  for (let i = 0; i < ids.length; i += 50) ut.push(...(await Promise.all((await listDrafts({ bolag: null, ids: ids.slice(i, i + 50) })).map(filer))).flat());
  return ut;
}

/** Utkastets ritade bilder och film. */
async function utkastetsFiler(d: ContentDraft): Promise<string[]> {
  const { filmfiler } = await import("@/lib/poc/film");
  return [...(await mediafiler(d)), ...(await filmfiler(d))];
}

/**
 * Tar bort det ritade materialet som inget utkast i något bolag längre använder, också det som ritades av en äldre
 * version och därför har ett annat namn. Går det inte ligger filerna kvar till nästa radering, och det som raderats är raderat.
 */
async function stadaMaterialet(): Promise<void> {
  const { tomMaterial } = await import("@/lib/poc/film");
  await tomMaterial(async () => utkastensFiler((await query<{ id: string }>("SELECT id FROM poc_content_drafts")).map((r) => r.id), utkastetsFiler)).catch((e) => console.error("radering/material", e instanceof Error ? e.message : e));
}

const kvarlamnad = (e: unknown) => console.error("radering/filer", e instanceof Error ? e.message : e);
/** Tar bort en fil eller mapp. En mapp som någon ritar i just då försöks igen; går det ändå inte är raderingen i databasen gjord och gäller. */
const bort = (p: string) => rm(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(kvarlamnad);

/** Raderar det som planen säger, och skriver raderingen i händelseloggen. */
export async function radera(bolag: string, o: Omfang, vem: Vem): Promise<Plan> {
  const plan = await raderingsplan(bolag, o);
  const f = await forslagen(bolag, o);
  const [p, u, b, s, kunder, korningar] = await Promise.all([produkter(bolag, o), utkast(bolag, o), bilder(bolag, o), saljmaterial(bolag, o, f), nyaKunder(bolag, o), mallkorningar(bolag, o)]);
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
  const ritat = await utkastensFiler(u.map((x) => x.id), utkastetsFiler);
  let halsduksfiler: string[] = [];
  await tx(async (db) => {
    // Har en uppladdning till New Wave börjat sedan planen gjordes ska vår rad om produkten finnas kvar när svaret kommer.
    if (fria.length && (await query<{ hos: boolean }>(`SELECT (${HOS_NW}) AS hos FROM nwg_styles WHERE club_product_id = ANY($1) ORDER BY club_product_id FOR UPDATE`, [fria], db)).some((s) => s.hos)) throw new VisaFel("En av produkterna laddas upp till New Wave just nu. Försök igen om en stund.");
    // De sparade halsdukarna: de kan bära namn, ett foto och namnteckningar. Filerna läses medan raderna finns kvar.
    const hd = await halsdukar(bolag, o, fria, f, db);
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
    if (kunder.length) {
      // Märket, och kunden som mockuperna ritades med (lib/register/ritklubb.ts).
      for (const t of ["club_marks", "club_profile_versions"]) await query(`DELETE FROM ${t} WHERE club_id = ANY($1)`, [kunder], db);
      await query("DELETE FROM proposal_customers WHERE id = ANY($1) AND company_id = $2", [kunder, bolag], db);
    }
    // Bilderna ur bildmallarna: klubbens ur varje körning, eller alla. En körning utan klubbar går med.
    if (korningar.length) {
      const [ids, klubb] = [korningar.map((k) => k.id), o.typ === "klubb" ? o.clubId : null];
      // Körningarna låses i samma ordning som när en körning ritas eller tas bort, annars kan de vänta på varandra.
      await query("SELECT 1 FROM image_runs WHERE id = ANY($1) ORDER BY id FOR UPDATE", [ids], db);
      // Klubben tas ur körningen först: en omgång som ritas just nu väntar på det och sparar inte bilden (korOmgang).
      if (klubb) await query("UPDATE image_runs SET club_ids = array_remove(club_ids, $2) WHERE id = ANY($1)", [ids, klubb], db);
      await query("DELETE FROM image_results WHERE run_id = ANY($1) AND ($2::text IS NULL OR club_id = $2)", [ids, klubb], db);
      await query("DELETE FROM image_runs WHERE id = ANY($1) AND company_id = $2", [korningar.filter((k) => k.tom).map((k) => k.id), bolag], db);
    }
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
      for (const t of ["club_marks", "club_profile_versions"]) await query(`DELETE FROM ${t} WHERE club_id = ANY($1)`, [allt.kunder], db);
      await query("DELETE FROM proposal_customers WHERE id = ANY($1) AND company_id = $2", [allt.kunder, bolag], db);
      for (const t of ["sales_arguments", "sales_settings"]) await query(`DELETE FROM ${t} WHERE company_id = $1`, [bolag], db);
      if (allt.planer.length) await query("DELETE FROM poc_season_plans WHERE id = ANY($1)", [allt.planer], db);
    }
  });
  // Raderingen är gjord: den loggas innan filerna städas, som kan ta en stund.
  await logga({ handelse: "raderad", vem, companyId: bolag, ...(o.typ === "design" ? { designId: o.designId } : o.typ === "klubb" ? { clubId: o.clubId } : {}), detalj: { omfang: o.typ, ...plan } });
  if (allt) {
    await raderaWordmarks(bolag, allt.wordmarks);
    await raderaEgna(bolag, allt.egna);
    for (const k of allt.kategorier) await taBortKategori(bolag, k);
  }
  // Filerna tas bort efteråt, och bara de som ingen annan rad använder.
  for (const url of filer) {
    const anvands = await query("SELECT 1 FROM poc_scene_photos WHERE url = $1 UNION ALL SELECT 1 FROM poc_garment_photos WHERE url = $1 UNION ALL SELECT 1 FROM poc_ai_original WHERE url = $1 LIMIT 1", [url]);
    const fil = FIL.exec(url);
    if (!anvands.length && fil) await deleteFile(fil[1]).catch(() => false);
  }
  await raderaHalsduksfiler(halsduksfiler);
  for (const f of ritat) await bort(f);
  for (const k of korningar) await bort(k.tom || o.typ !== "klubb" ? korningensMapp(k.id) : path.join(korningensMapp(k.id), `${o.clubId}.png`));
  glomKorningar();
  // Säljmaterialets och förslagens filer görs om när någon hämtar dem.
  await glomFiler().catch(kvarlamnad);
  glomDesigner();
  if (allt) {
    for (const k of allt.korningar) await bort(korningensMapp(k.id));
    for (const e of allt.exporter) await taBortExport(e.id, bolag);
    // De ritade bilderna på disk är namngivna efter sitt innehåll och ritas om när de behövs: hela cachen töms.
    await bort(path.join(process.cwd(), ".data", "poc", "previews"));
  }
  await stadaMaterialet();
  return plan;
}
