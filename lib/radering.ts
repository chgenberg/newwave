import { logga, type Vem } from "@/lib/handelser/logg";
import { query, tx } from "@/lib/poc/db";
import { deleteFile } from "@/lib/store";

/**
 * Radering (leverantörssvaret 5.3.8): en design, en förenings material eller bolagets allt material, alltid med en
 * torrkörning först som säger vad som tas bort och vad som står kvar.
 *
 * - **Design:** designens klubbprodukter, materialet (utkast, texter, mejl) och AI-bilderna, och designen själv när
 *   inget står kvar.
 * - **Förening:** föreningens klubbprodukter, material och AI-bilder i bolaget.
 * - **Allt material:** bolagets material och AI-bilder. Designerna och produkterna står kvar.
 *
 * Det som inte raderas: produkter i en order (ordern och bokföringen behöver dem), produkter som ligger hos New Wave
 * (de stängs av där först), händelseloggen (den säger att raderingen gjordes) och klubbregistret.
 */

export type Omfang = { typ: "design"; designId: string } | { typ: "klubb"; clubId: string } | { typ: "allt" };
export type Plan = { produkter: number; utkast: number; bilder: number; design: boolean; kvar: { iOrder: number; hosNewWave: number } };

const FIL = /^\/api\/v1\/files\/([0-9a-f-]{36}\.(?:png|jpg))$/;

/** Bolagets klubbprodukter i omfånget, med varför en produkt inte får raderas. */
async function produkter(bolag: string, o: Omfang) {
  if (o.typ === "allt") return [];
  return query<{ id: string; i_order: boolean; hos_nw: boolean }>(
    `SELECT c.id,
       EXISTS (SELECT 1 FROM order_lines l WHERE l.club_product_id = c.id) OR EXISTS (SELECT 1 FROM b2b_order_lines b WHERE b.club_product_id = c.id) AS i_order,
       EXISTS (SELECT 1 FROM nwg_styles s WHERE s.club_product_id = c.id AND s.sent_at IS NOT NULL) AS hos_nw
     FROM club_products c JOIN designs d ON d.id = c.design_id
     WHERE d.company_id = $1 AND ${o.typ === "design" ? "c.design_id = $2" : "c.club_id = $2"}`,
    [bolag, o.typ === "design" ? o.designId : o.clubId],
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

/** Vad radering i omfånget skulle göra, utan att något ändras. */
export async function raderingsplan(bolag: string, o: Omfang): Promise<Plan> {
  const [p, u, b] = await Promise.all([produkter(bolag, o), utkast(bolag, o), bilder(bolag, o)]);
  const fria = p.filter((x) => !x.i_order && !x.hos_nw);
  const designTom = o.typ === "design" && fria.length === p.length;
  if (o.typ === "design") {
    const [d] = await query("SELECT 1 FROM designs WHERE id = $1 AND company_id = $2", [o.designId, bolag]);
    if (!d) throw new Error("Designen finns inte.");
  }
  return { produkter: fria.length, utkast: u.length, bilder: b.length, design: designTom, kvar: { iOrder: p.filter((x) => x.i_order).length, hosNewWave: p.filter((x) => !x.i_order && x.hos_nw).length } };
}

/** Raderar det som planen säger, och skriver raderingen i händelseloggen. */
export async function radera(bolag: string, o: Omfang, vem: Vem): Promise<Plan> {
  const plan = await raderingsplan(bolag, o);
  const [p, u, b] = await Promise.all([produkter(bolag, o), utkast(bolag, o), bilder(bolag, o)]);
  const fria = p.filter((x) => !x.i_order && !x.hos_nw).map((x) => x.id);
  const filer = new Set<string>();
  // En fel sats i en transaktion avbryter hela: tabellen för 3D-bilderna prövas före.
  const [tre] = await query<{ finns: string | null }>("SELECT to_regclass('nwg_trebilder')::text AS finns");
  await tx(async (db) => {
    for (const r of b) {
      await query(`DELETE FROM ${r.tabell} WHERE club_product_id = $1`, [r.club_product_id], db);
      filer.add(r.url);
    }
    if (u.length) {
      await query("DELETE FROM poc_material_godkant WHERE draft_id = ANY($1)", [u.map((x) => x.id)], db);
      await query("DELETE FROM poc_content_drafts WHERE id = ANY($1)", [u.map((x) => x.id)], db);
    }
    // Anmälningarna om AI-märkningen (lib/ai/bolag.ts) kan ha en e-postadress: de följer med materialet.
    if (o.typ !== "design") await query("DELETE FROM ai_anmalan WHERE company_id = $1 AND ($2::text IS NULL OR club_id = $2)", [bolag, o.typ === "klubb" ? o.clubId : null], db);
    if (fria.length) {
      if (tre?.finns) await query("DELETE FROM nwg_trebilder WHERE club_product_id = ANY($1)", [fria], db);
      await query("DELETE FROM club_products WHERE id = ANY($1)", [fria], db);
    }
    if (o.typ === "design" && plan.design) {
      await query("UPDATE designs SET parent_id = NULL WHERE parent_id = $1", [o.designId], db);
      await query("DELETE FROM designs WHERE id = $1 AND company_id = $2", [o.designId, bolag], db);
    }
  });
  // Filerna tas bort efteråt, och bara de som ingen annan rad använder.
  for (const url of filer) {
    const anvands = await query("SELECT 1 FROM poc_scene_photos WHERE url = $1 UNION ALL SELECT 1 FROM poc_garment_photos WHERE url = $1 LIMIT 1", [url]);
    const fil = FIL.exec(url);
    if (!anvands.length && fil) await deleteFile(fil[1]).catch(() => false);
  }
  await logga({ handelse: "raderad", vem, companyId: bolag, ...(o.typ === "design" ? { designId: o.designId } : o.typ === "klubb" ? { clubId: o.clubId } : {}), detalj: { omfang: o.typ, ...plan } });
  return plan;
}
