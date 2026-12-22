import "./egendata";
import "./hjalp";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { bolagetsWordmarks } from "@/lib/newwave/wordmark/store";
import { TEMPLATES } from "@/lib/newwave/wordmark/templates";
import { getDraft, mediafiler } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { filmfiler } from "@/lib/poc/film";
import { insertDesign } from "@/lib/poc/store";
import { glomKorningar } from "@/lib/salj/underlag";
import { innehallet, listaDokument, skapaDokument } from "@/lib/salj/dokument";
import { saveFile } from "@/lib/store";
import { radera, raderingsplan } from "@/lib/radering";
import { mapp } from "./egendata";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Radering av allt i ett bolag (5.3.8): designer, produkter, wordmarks, bildmallar och filer på disk – utom det som en order behöver. */

const BOLAG = "merch-mechanics";
const DATA = path.join(process.cwd(), ".data");
const EGNA = path.join(DATA, "bolag", BOLAG, "newwave", "wordmarks", "templates.json");
const DELADE = path.join(DATA, "newwave", "wordmarks", "published.json");
const AGARE = path.join(DATA, "newwave", "wordmarks", "agare.json");
const VEM = { id: null, namn: "Mia" };

before(async () => {
  await testdatabas();
  await (await import("@/lib/poc/content")).modelCosts();
  await (await import("@/lib/nwg/stil")).stil("finns-inte");
  await (await import("@/lib/poc/seasons")).listPlans(BOLAG).catch(() => []);
});
beforeEach(async () => {
  await query("TRUNCATE design_events, designs, club_products, orders, order_lines, poc_content_drafts, poc_scene_photos, nwg_styles, image_templates, image_runs, image_results, exporter, proposals, proposal_customers, sales_docs, sales_arguments, club_marks CASCADE");
  await tomKonton();
});
after(stang);

async function produkt(id: string, designId: string) {
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ($1, $2, 'aik', $1, 'plagg', 'T-shirt', 0, '{}', 'publicerad')", [id, designId]);
}

test("allt raderas utom ordrarna och det de behöver, och ett annat bolag rörs inte", async () => {
  // Bolagets egna wordmarks: ett som designen i ordern är gjord med, ett som bara den fria designen använder.
  const mall = (id: string) => ({ ...TEMPLATES[0], id, small: undefined, source: "agent" });
  await mkdir(path.dirname(EGNA), { recursive: true });
  await mkdir(path.dirname(DELADE), { recursive: true });
  await writeFile(EGNA, JSON.stringify([mall("prov-i-order"), mall("prov-fri")]));
  await writeFile(DELADE, JSON.stringify([mall("prov-i-order"), mall("prov-fri"), mall("prov-crafts")]));
  await writeFile(AGARE, JSON.stringify({ "prov-i-order": BOLAG, "prov-fri": BOLAG, "prov-crafts": "craft" }));

  const [iOrder, fri, crafts] = [
    await insertDesign({ name: "I order", source: { type: "ordmall", template: "prov-i-order" }, companyId: BOLAG }),
    await insertDesign({ name: "Fri", source: { type: "ordmall", template: "prov-fri" }, companyId: BOLAG }),
    await insertDesign({ name: "Crafts", source: { type: "ordmall", template: "prov-crafts" }, companyId: "craft" }),
  ];
  await produkt("p-order", iOrder.id);
  await produkt("p-fri", iOrder.id);
  await produkt("p-fri2", fri.id);
  await produkt("p-crafts", crafts.id);
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id) VALUES ('o1', 'IS-1', 'aik', '{}', 0, 'mottagen', 't', $1)", [BOLAG]);
  await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, qty, unit_sek) VALUES ('l1', 'o1', 0, 'p-order', 'X', 'plagg', 'T', 1, 0)");
  await query("INSERT INTO nwg_styles (club_product_id, referens, produktnummer, club_id, design_id, status) VALUES ('p-fri', 'r', 'p', 'aik', $1, 'förberedd')", [iOrder.id]);
  const { url, id: fil } = await saveFile(Buffer.from("jpg"), "jpg");
  await query("INSERT INTO poc_scene_photos (club_product_id, club_id, design_id, url, season, place, model) VALUES ('p-fri', 'aik', $1, $2, '', '', 'm')", [iOrder.id, url]);
  await query("INSERT INTO image_templates (id, company_id, namn, foto, foto_typ, bredd, hojd, skapad_av) VALUES ('bm1', $1, 'Studio', 'x', 'image/jpeg', 1, 1, 'e'), ('bm2', 'craft', 'Crafts', 'x', 'image/jpeg', 1, 1, 'e')", [BOLAG]);
  await query("INSERT INTO image_runs (id, company_id, template_id, design, club_ids, skapad_av) VALUES ('prov-korning', $1, 'bm1', '{}', '{aik}', 'e')", [BOLAG]);
  await query("INSERT INTO image_results (run_id, club_id, club_name, status, fil) VALUES ('prov-korning', 'aik', 'AIK', 'godkand', 'aik.png')");
  const bild = path.join(DATA, "bildmallar", "prov-korning", "aik.png");
  await mkdir(path.dirname(bild), { recursive: true });
  await writeFile(bild, "png");
  // Materialet som är gjort av utkasten: Crafts film ska stå kvar, och Merchs egna ska bort.
  const utkast = async (id: string, designId: string, klubb: string) => {
    await query("INSERT INTO poc_content_drafts (id, design_id, design_name, club_id, club_name, shop_url, products, texts, mail, status) VALUES ($1, $2, 'A', $3, 'AIK', 'x', '[]', '{}', '{}', 'skickat')", [id, designId, klubb]);
    const [film, bilden] = [(await filmfiler((await getDraft(id, null))!))[0], (await mediafiler((await getDraft(id, null))!))[0]];
    await mkdir(path.dirname(film), { recursive: true });
    await writeFile(film, "film");
    await writeFile(bilden, "bild");
    return { film, bilden };
  };
  const [merchs, craftsMaterial] = [await utkast("u-merch", fri.id, "aik"), await utkast("u-craft", crafts.id, "hammarby")];
  assert.ok(merchs.film.startsWith(mapp), "testet skriver bara i sin egen mapp");

  const plan = await raderingsplan(BOLAG, { typ: "allt" });
  assert.deepEqual(plan, {
    produkter: 2,
    utkast: 1,
    bilder: 1,
    design: false,
    kvar: { iOrder: 1, hosNewWave: 0 },
    allt: { designer: 1, wordmarks: 1, bildmallar: 1, forslag: 0, planer: 0, exporter: 0, filer: 2, kvar: { designer: 1, wordmarks: 1 } },
  });
  assert.equal((await query("SELECT 1 FROM club_products")).length, 4, "torrkörningen ändrar inget");
  assert.ok(existsSync(bild) && existsSync(path.join(DATA, "files", fil)));

  assert.deepEqual(await radera(BOLAG, { typ: "allt" }, VEM), plan);
  const ids = async (tabell: string) => (await query<{ id: string }>(`SELECT id FROM ${tabell} ORDER BY id`)).map((r) => r.id);
  assert.deepEqual(await ids("club_products"), ["p-crafts", "p-order"]);
  assert.deepEqual((await ids("designs")).sort(), [crafts.id, iOrder.id].sort());
  assert.deepEqual(await ids("image_templates"), ["bm2"]);
  assert.equal((await query("SELECT 1 FROM orders")).length, 1, "ordern står kvar");
  assert.equal((await query("SELECT 1 FROM nwg_styles")).length, 0);
  assert.ok(!existsSync(bild) && !existsSync(path.join(DATA, "files", fil)), "filerna på disk är borta");
  assert.ok(!existsSync(merchs.film) && !existsSync(merchs.bilden));
  assert.ok(existsSync(craftsMaterial.film), "ett annat bolags film klipps inte om, och ska stå kvar");
  assert.deepEqual((await bolagetsWordmarks(BOLAG)).map((t) => t.id), ["prov-i-order"]);
  assert.ok((await bolagetsWordmarks("craft")).some((t) => t.id === "prov-crafts"));
  const [h] = await query<{ vem: string; detalj: { allt: unknown } }>("SELECT vem, detalj FROM design_events WHERE handelse = 'raderad'");
  assert.deepEqual([h.vem, h.detalj.allt], ["Mia", plan.allt]);
  // En gång till: det finns inget mer att ta bort.
  const igen = await raderingsplan(BOLAG, { typ: "allt" });
  assert.deepEqual([igen.produkter, igen.allt?.designer, igen.allt?.filer], [0, 0, 0]);
});

test("routen: bara administratören, i sitt eget bolag, och med bolagets namn som bekräftelse", async () => {
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await produkt("p1", d.id);
  const { POST } = await import("@/app/api/v1/craft/radera/route");
  const anrop = async (kaka: string, kropp: object) => POST(new Request("http://localhost/api/v1/craft/radera", { method: "POST", headers: { cookie: kaka, "content-type": "application/json" }, body: JSON.stringify(kropp) }));
  const allt = { omfang: { typ: "allt" }, torr: false, bekraftelse: "Craft" };
  for (const kaka of ["", await inloggadSom("designer"), await inloggadSom("granskare"), await inloggadSom("saljare")]) assert.equal((await anrop(kaka, allt)).status, 403);
  const admin = await inloggadSom("admin");
  assert.equal((await anrop(admin, { ...allt, bekraftelse: undefined })).status, 400);
  assert.equal((await anrop(admin, { ...allt, bekraftelse: "Merch Mechanics" })).status, 400);
  // Ett annat bolags administratör når bara sitt eget.
  assert.equal((await anrop(await inloggadSom("admin", BOLAG), { ...allt, bekraftelse: "Merch Mechanics" })).status, 200);
  assert.equal((await query("SELECT 1 FROM club_products")).length, 1);
  const torr = (await (await anrop(admin, { omfang: { typ: "allt" }, torr: true })).json()) as { plan: { produkter: number } };
  assert.equal(torr.plan.produkter, 1);
  assert.equal((await anrop(admin, allt)).status, 200);
  assert.equal((await query("SELECT 1 FROM club_products")).length, 0);
  assert.equal((await query("SELECT 1 FROM audit_events WHERE action = 'radering'")).length, 2);
});

test("bara materialet: designerna och produkterna står kvar, som förut", async () => {
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await produkt("p1", d.id);
  await query("INSERT INTO poc_content_drafts (id, design_id, design_name, club_id, club_name, shop_url, products, texts, mail) VALUES ('u1', $1, 'A', 'aik', 'AIK', 'x', '[]', '{}', '{}')", [d.id]);
  const filer = [...(await mediafiler((await getDraft("u1", "craft"))!)), ...(await filmfiler((await getDraft("u1", "craft"))!))];
  await mkdir(path.dirname(filer[0]), { recursive: true });
  // Ett annat bolags utkast har sin egen bild.
  const e = await insertDesign({ name: "B", source: { type: "ordmall", template: "kapsel" }, companyId: BOLAG });
  await query("INSERT INTO poc_content_drafts (id, design_id, design_name, club_id, club_name, shop_url, products, texts, mail) VALUES ('u2', $1, 'B', 'aik', 'AIK', 'x2', '[]', '{}', '{}')", [e.id]);
  const annan = (await mediafiler((await getDraft("u2", BOLAG))!))[0];
  for (const f of [...filer, annan]) await writeFile(f, "x");
  const plan = await radera("craft", { typ: "material" }, VEM);
  assert.deepEqual([filer.filter((f) => existsSync(f)).length, existsSync(annan)], [0, true], "bara det egna materialets bilder och film");
  assert.deepEqual(plan, { produkter: 0, utkast: 1, bilder: 0, design: false, kvar: { iOrder: 0, hosNewWave: 0 } });
  assert.equal((await query("SELECT 1 FROM club_products")).length, 1);
});

test("säljmaterialet går med klubben och bolaget, och förslagen med svaren och de nya kunderna med allt", async () => {
  glomKorningar();
  const d = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await produkt("cp-r1", d.id);
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ('cp-r2', $1, 'hammarby', 'cp-r2', 'plagg', 'T-shirt', 299, '{}', 'publicerad')", [d.id]);
  const dok = (slag: "blad" | "katalog", klubbar: { id: string; produkter: string[] }[]) => skapaDokument({ companyId: "craft", slag, klubbar, pris: "butik", av: { userId: "s1", namn: "Sara", epost: "" } });
  await dok("blad", [{ id: "aik", produkter: ["cp-r1"] }]);
  const katalog = await dok("katalog", [{ id: "aik", produkter: ["cp-r1"] }, { id: "hammarby", produkter: ["cp-r2"] }]);
  await query("INSERT INTO sales_links (id, company_id, doc_id, skapad_av, skapare, utgar) VALUES ('sl1', 'craft', $1, 's1', 'Sara', now() + interval '1 day')", [katalog.id]);
  await query("INSERT INTO sales_arguments (company_id, slag, ref, sv) VALUES ('craft', 'produkt', 'cp-r1', '{Mjuk}'), ($1, 'produkt', 'cp-r1', '{Annans}')", [BOLAG]);
  await query("INSERT INTO proposal_customers (id, company_id, typ, namn, skapad_av) VALUES ('nk-1', 'craft', 'klubb', 'Provkunden', 's1'), ('nk-2', $1, 'klubb', 'Annat bolags kund', 'm1')", [BOLAG]);
  await query("INSERT INTO club_marks (hash, club_id, original, original_type, rights_by) VALUES ('h1', 'nk-1', 'x', 'image/png', 's1'), ('h2', 'nk-2', 'x', 'image/png', 'm1')");
  await query("INSERT INTO proposals (id, company_id, club_id, club_name, skapad_av, saljare, rubrik, produkter, customer_id) VALUES ('fs-1', 'craft', 'nk-1', 'Provkunden', 's1', 'Sara', 'R', '{}', 'nk-1')");
  await query("INSERT INTO proposal_replies (id, proposal_id, company_id, svar, kommentar) VALUES ('ks-1', 'fs-1', 'craft', 'gillar', 'Ja!')");
  const antal = async (t: string) => (await query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`))[0].n;
  const salj = path.join(DATA, "salj", "fil.pdf");
  await mkdir(path.dirname(salj), { recursive: true });
  await writeFile(salj, "pdf");

  // Förslag med mockuper till föreningen, också från när den var en ny kund, med sitt material. Ett urval ur sortimentet står kvar.
  await query("INSERT INTO proposal_customers (id, company_id, typ, namn, skapad_av, klubb_id) VALUES ('nk-3', 'craft', 'klubb', 'AIK som ny', 's1', 'aik')");
  await query(`INSERT INTO proposals (id, company_id, club_id, club_name, skapad_av, saljare, rubrik, produkter, customer_id, varor) VALUES
    ('fs-2', 'craft', 'aik', 'AIK', 's1', 'Sara', 'R', '{}', NULL, '[]'), ('fs-3', 'craft', 'nk-3', 'AIK som ny', 's1', 'Sara', 'R', '{}', 'nk-3', '[]'),
    ('fs-4', 'craft', 'aik', 'AIK', 's1', 'Sara', 'R', '{cp-r1}', NULL, NULL), ('fs-5', $1, 'aik', 'AIK', 'm1', 'M', 'R', '{}', NULL, '[]')`, [BOLAG]);
  await query("INSERT INTO sales_docs (id, company_id, slag, titel, club_ids, kalla, pris, proposal_id, skapad_av, skapare) VALUES ('sm-3', 'craft', 'blad', 'T', '{nk-3}', '{\"forslag\":\"fs-3\"}', 'inga', 'fs-3', 's1', 'Sara')");
  const klubbplan = await raderingsplan("craft", { typ: "klubb", clubId: "aik" });
  assert.deepEqual([klubbplan.saljmaterial, klubbplan.forslag], [2, 2]);
  await radera("craft", { typ: "klubb", clubId: "aik" }, VEM);
  assert.ok(!existsSync(salj), "de sparade filerna görs om");
  assert.deepEqual((await listaDokument("craft", undefined)).map((x) => x.id), [katalog.id], "katalogen över flera klubbar står kvar");
  assert.deepEqual((await innehallet(katalog)).underlag.klubbar.map((k) => k.id), ["hammarby"], "utan den raderade klubben");
  assert.deepEqual((await query("SELECT id FROM proposals ORDER BY id")).map((r) => r.id), ["fs-1", "fs-4", "fs-5"]);
  await query("DELETE FROM proposals WHERE id IN ('fs-4', 'fs-5')");
  await query("DELETE FROM proposal_customers WHERE id = 'nk-3'");

  const plan = await raderingsplan("craft", { typ: "allt" });
  assert.deepEqual([plan.saljmaterial, plan.allt?.forslag, plan.allt?.nyaKunder], [1, 1, 1]);
  await radera("craft", { typ: "allt" }, VEM);
  for (const t of ["sales_docs", "sales_links", "proposals", "proposal_replies"]) assert.equal(await antal(t), 0, t);
  // Ett annat bolags kund, märke och argument står kvar.
  assert.deepEqual([await antal("proposal_customers"), await antal("club_marks"), await antal("sales_arguments")], [1, 1, 1]);
});
