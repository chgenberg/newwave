import "./egendata";
import "./hjalp";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { glomAiBolag } from "@/lib/ai/bolag";
import { godkandaBilder, korningensMapp, korOmgang } from "@/lib/bildmallar/korning";
import { raderaHalsduksfiler } from "@/lib/halsduk/lager";
import { getDraft, mediafiler } from "@/lib/poc/content";
import { query, tx } from "@/lib/poc/db";
import { filmfiler, tomMaterial } from "@/lib/poc/film";
import { insertDesign } from "@/lib/poc/store";
import { radera, raderingsplan } from "@/lib/radering";
import { loadFile, saveFile } from "@/lib/store";
import { stang, testdatabas } from "./hjalp";

/** Raderingen och det som hör till andra delar: bildmallarnas bilder, förslagen, säljmaterialets uppgifter, kategorierna och äldre filer på disk. */

const ANNAT = "merch-mechanics";
const VEM = { id: null, namn: "Mia" };
const INNEHALL = path.join(process.cwd(), ".data", "poc", "innehall");

before(async () => {
  await testdatabas();
  await (await import("@/lib/poc/content")).modelCosts();
  await (await import("@/lib/nwg/stil")).stil("finns-inte");
});
beforeEach(async () => {
  await query("TRUNCATE design_events, designs, club_products, orders, order_lines, poc_content_drafts, nwg_styles, image_templates, image_graphics, image_runs, image_results, proposals, proposal_customers, sales_docs, sales_arguments, sales_settings, club_marks, club_profile_versions, egna_produkter, egna_produkt_versioner, produktkategorier, teknikregler, halsdukar CASCADE");
});
after(stang);

const ids = async (sql: string, p: unknown[] = []) => (await query<{ id: string }>(sql, p)).map((r) => r.id);
const design = (namn: string, companyId = "craft") => insertDesign({ name: namn, source: { type: "ordmall", template: "kapsel" }, companyId });

/** En mall med körningar där varje klubb har en godkänd bild på disk. */
async function mall(id: string, bolag: string, korningar: Record<string, string[]>) {
  await query("INSERT INTO image_templates (id, company_id, namn, foto, foto_typ, bredd, hojd, skapad_av) VALUES ($1, $2, 'Studio', 'x', 'image/jpeg', 1, 1, 'e')", [id, bolag]);
  for (const [run, klubbar] of Object.entries(korningar)) {
    await query("INSERT INTO image_runs (id, company_id, template_id, design, club_ids, skapad_av) VALUES ($1, $2, $3, '{}', $4, 'e')", [run, bolag, id, klubbar]);
    await mkdir(korningensMapp(run), { recursive: true });
    for (const k of klubbar) {
      await query("INSERT INTO image_results (run_id, club_id, club_name, status, fil) VALUES ($1, $2, $2, 'godkand', $3)", [run, k, `${k}.png`]);
      await writeFile(path.join(korningensMapp(run), `${k}.png`), "png");
    }
  }
}
const bilden = (run: string, klubb: string) => existsSync(path.join(korningensMapp(run), `${klubb}.png`));

test("en klubb: bilderna ur bildmallarna går med filerna, och klubben som ny kund med sitt märke", async () => {
  await mall("bm-1", "craft", { "bk-flera": ["aik", "hammarby"], "bk-ensam": ["aik"], "bk-andra": ["hammarby"] });
  await mall("bm-2", ANNAT, { "bk-annat": ["aik"] });
  await query("INSERT INTO proposal_customers (id, company_id, typ, namn, skapad_av, klubb_id) VALUES ('nk-1', 'craft', 'klubb', 'AIK', 's1', 'aik'), ('nk-2', 'craft', 'klubb', 'Bajen', 's1', 'hammarby'), ('nk-3', $1, 'klubb', 'AIK', 'm1', 'aik')", [ANNAT]);
  await query("INSERT INTO club_marks (hash, club_id, original, original_type, rights_by) VALUES ('h1', 'nk-1', 'x', 'image/png', 's1'), ('h2', 'nk-2', 'x', 'image/png', 's1'), ('h3', 'nk-3', 'x', 'image/png', 'm1')");

  await query("INSERT INTO club_profile_versions (hash, club_id, data) VALUES ('p1', 'nk-1', '{}'), ('p2', 'nk-2', '{}'), ('p3', 'nk-3', '{}'), ('p4', 'aik', '{}')");

  const plan = await raderingsplan("craft", { typ: "klubb", clubId: "aik" });
  assert.deepEqual(plan, { produkter: 0, utkast: 0, bilder: 0, nyaKunder: 1, mallbilder: 2, mallkorningar: 1, design: false, kvar: { iOrder: 0, hosNewWave: 0 } });
  assert.ok(bilden("bk-flera", "aik"), "torrkörningen ändrar inget");
  assert.deepEqual(await radera("craft", { typ: "klubb", clubId: "aik" }, VEM), plan);

  assert.deepEqual((await godkandaBilder("craft")).map((b) => b.clubId), ["hammarby"], "bara den andra klubbens bild är kvar i materialet");
  assert.deepEqual(await query("SELECT id, club_ids FROM image_runs ORDER BY id"), [
    { id: "bk-andra", club_ids: ["hammarby"] },
    { id: "bk-annat", club_ids: ["aik"] },
    { id: "bk-flera", club_ids: ["hammarby"] },
  ]);
  assert.deepEqual([bilden("bk-flera", "aik"), existsSync(korningensMapp("bk-ensam")), bilden("bk-flera", "hammarby"), bilden("bk-annat", "aik")], [false, false, true, true]);
  assert.deepEqual(await ids("SELECT id FROM proposal_customers ORDER BY id"), ["nk-2", "nk-3"]);
  assert.deepEqual(await ids("SELECT club_id AS id FROM club_marks ORDER BY club_id"), ["nk-2", "nk-3"]);
  assert.deepEqual(await ids("SELECT club_id AS id FROM club_profile_versions ORDER BY club_id"), ["aik", "nk-2", "nk-3"]);
  // Med hela bolaget går alla bolagets nya kunder, aldrig ett annat bolags.
  await radera("craft", { typ: "allt" }, VEM);
  assert.deepEqual(await ids("SELECT club_id AS id FROM club_profile_versions ORDER BY club_id"), ["aik", "nk-3"]);
});

test("materialet: bilderna ur bildmallarna går, men mallarna och grafiken står kvar", async () => {
  await mall("bm-1", "craft", { "bk-1": ["aik", "hammarby"], "bk-2": ["aik"] });
  await mall("bm-2", ANNAT, { "bk-annat": ["aik"] });
  await query("INSERT INTO image_graphics (id, company_id, namn, data, hash, ratt, skapad_av) VALUES ('ig-1', 'craft', 'Lejon', 'x', 'h', 'egen', 'e')");
  const plan = await raderingsplan("craft", { typ: "material" });
  assert.deepEqual([plan.mallbilder, plan.mallkorningar], [3, 2]);
  await radera("craft", { typ: "material" }, VEM);
  assert.deepEqual([await godkandaBilder("craft"), (await godkandaBilder(ANNAT)).length], [[], 1]);
  assert.deepEqual(await ids("SELECT id FROM image_runs"), ["bk-annat"]);
  assert.deepEqual([existsSync(korningensMapp("bk-1")), existsSync(korningensMapp("bk-2")), bilden("bk-annat", "aik")], [false, false, true]);
  assert.deepEqual([await ids("SELECT id FROM image_templates ORDER BY id"), await ids("SELECT id FROM image_graphics")], [["bm-1", "bm-2"], ["ig-1"]]);
});

test("en design i ett förslag som gäller står kvar, och går att radera när förslaget är återkallat", async () => {
  const [d, annan] = [await design("Retro"), await design("Annan")];
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ('cp-1', $1, 'aik', 'cp-1', 'plagg', 'T-shirt', 0, '{}', 'publicerad')", [d.id]);
  const forslag = (id: string, designId: string, lage = "skickat") =>
    query("INSERT INTO proposals (id, company_id, club_id, club_name, skapad_av, saljare, rubrik, produkter, lage, varor) VALUES ($1, 'craft', 'hammarby', 'Bajen', 's1', 'Sara', 'R', '{}', $3, $2::jsonb)", [id, JSON.stringify([{ id: `${id}-1`, designId: "mall:kapsel" }, { id: `${id}-2`, designId }, { id: `${id}-3`, designId }]), lage]);
  await forslag("fs-1", d.id);
  await forslag("fs-2", d.id, "utkast");
  await forslag("fs-3", annan.id);
  const omfang = { typ: "design" as const, designId: d.id };

  assert.deepEqual(await raderingsplan("craft", omfang), { produkter: 1, utkast: 0, bilder: 0, design: false, kvar: { iOrder: 0, hosNewWave: 0, forslag: 2 } });
  await radera("craft", omfang, VEM);
  assert.deepEqual([await ids("SELECT id FROM designs WHERE id = $1", [d.id]), await ids("SELECT id FROM club_products")], [[d.id], []], "produkterna raderas, designen inte");

  await query("UPDATE proposals SET aterkallad_at = now() WHERE id = 'fs-1'");
  assert.equal((await raderingsplan("craft", omfang)).kvar.forslag, 1);
  await query("DELETE FROM proposals WHERE id = 'fs-2'");
  const plan = await radera("craft", omfang, VEM);
  assert.deepEqual([plan.design, plan.kvar.forslag, (await ids("SELECT id FROM designs")).includes(d.id)], [true, undefined, false]);

  // Med hela bolaget går förslagen, och då också designen.
  assert.equal((await radera("craft", { typ: "allt" }, VEM)).allt?.designer, 1);
  assert.deepEqual([await ids("SELECT id FROM designs"), await ids("SELECT id FROM proposals")], [[], []]);
});

test("en klubbs halsduksdesign som används i ett förslag till någon annan står kvar", async () => {
  const halsduk = (namn: string) => insertDesign({ name: namn, source: { type: "fil", artUrl: "/x.png", halsduk: { klubb: "aik" } } as never, companyId: "craft" });
  const [i, fri] = [await halsduk("I förslaget"), await halsduk("Fri")];
  const varor = JSON.stringify([{ id: "v1", designId: i.id }, { id: "v2", designId: fri.id }]);
  await query("INSERT INTO proposals (id, company_id, club_id, club_name, skapad_av, saljare, rubrik, produkter, varor) VALUES ('fs-1', 'craft', 'hammarby', 'Bajen', 's1', 'S', 'R', '{}', $1::jsonb), ('fs-2', 'craft', 'aik', 'AIK', 's1', 'S', 'R', '{}', $2::jsonb)", [JSON.stringify([{ id: "v1", designId: i.id }]), varor]);
  const plan = await radera("craft", { typ: "klubb", clubId: "aik" }, VEM);
  assert.deepEqual([plan.forslag, plan.halsduksdesigner, plan.kvar.halsduksdesigner], [1, 1, 1]);
  assert.deepEqual([await ids("SELECT id FROM designs"), await ids("SELECT id FROM proposals")], [[i.id], ["fs-1"]]);
});

test("allt: säljmaterialets kontakt och de tomma kategorierna går, teknikreglerna står kvar och redovisas", async () => {
  await query("INSERT INTO sales_settings (company_id, kontakt, epost, telefon) VALUES ('craft', 'Sara Säljare', 'sara@exempel.se', '1'), ($1, 'Mia', 'mia@exempel.se', '2')", [ANNAT]);
  await query("INSERT INTO produktkategorier (id, company_id, namn, grupp, tekniker) VALUES ('k-tom', 'craft', 'Vantar', 'textil', '[]'), ('k-med', 'craft', 'Flaskor', 'ovrigt', '[]'), ('k-forr', 'craft', 'Muggar', 'ovrigt', '[]'), ('k-annat', $1, 'Vantar', 'textil', '[]')", [ANNAT]);
  await query("INSERT INTO teknikregler (company_id, kategori, teknik, data) VALUES ('craft', '', 'tryck', '{}'), ('craft', 'k-med', 'tryck', '{}'), ('craft', 'k-tom', 'tryck', '{}')");
  // En egen produkt i en order står kvar, med kategorin den har och den dess äldre version hade. Den oanvända går med sin.
  await query("INSERT INTO egna_produkter (id, company_id, sku, data, version) VALUES ('p1', 'craft', 'FL-1', '{\"namn\":\"Flaska\",\"kategori\":\"k-med\",\"farger\":[]}', 2), ('p2', 'craft', 'VA-1', '{\"namn\":\"Vante\",\"kategori\":\"k-tom\",\"farger\":[]}', 1)");
  await query("INSERT INTO egna_produkt_versioner (produkt_id, version, data) VALUES ('p1', 1, '{\"kategori\":\"k-forr\"}'), ('p1', 2, '{\"kategori\":\"k-med\"}'), ('p2', 1, '{\"kategori\":\"k-tom\"}')");
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ('cp-x', $1, 'aik', 'FL-1', 'plagg', 'Flaska', 0, '{}', 'publicerad')", [(await design("I ordern")).id]);
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id) VALUES ('o1', 'IS-1', 'aik', '{}', 0, 'mottagen', 't', 'craft')");
  await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, qty, unit_sek) VALUES ('l1', 'o1', 0, 'cp-x', 'FL-1', 'plagg', 'T', 1, 0)");

  const plan = await raderingsplan("craft", { typ: "allt" });
  assert.deepEqual([plan.allt?.kategorier, plan.allt?.uppgifter, plan.allt?.kvar.regler], [1, 1, 2]);
  await radera("craft", { typ: "allt" }, VEM);
  assert.deepEqual(await ids("SELECT company_id AS id FROM sales_settings"), [ANNAT]);
  assert.deepEqual(await ids("SELECT id FROM produktkategorier ORDER BY id"), ["k-annat", "k-forr", "k-med"]);
  assert.deepEqual(await ids("SELECT kategori AS id FROM teknikregler ORDER BY kategori"), ["", "k-med"]);
  // Reglerna är en inställning: finns bara de är det inget kvar att radera.
  const igen = await raderingsplan("craft", { typ: "allt" });
  assert.deepEqual([igen.allt?.kategorier, igen.allt?.uppgifter, igen.allt?.kvar.regler], [undefined, undefined, 2]);
});

/** Ett utkast med sina bilder och sin film på disk, under de namn de har i dag. */
async function utkast(id: string, designId: string, klubb: string) {
  await query("INSERT INTO poc_content_drafts (id, design_id, design_name, club_id, club_name, shop_url, products, texts, mail) VALUES ($1, $2, 'A', $3, $3, 'x', '[]', '{}', '{}')", [id, designId, klubb]);
  const d = (await getDraft(id, null))!;
  const filer = [...(await mediafiler(d)), ...(await filmfiler(d))];
  await mkdir(INNEHALL, { recursive: true });
  for (const f of filer) await writeFile(f, "x");
  return filer;
}

test("filer som inget utkast använder längre försvinner i varje omfång, och de kvarvarande utkastens står kvar", async () => {
  const [a, b] = [await design("A"), await design("B", ANNAT)];
  const kvar = await utkast("u-annat", b.id, "hammarby");
  const skrivs = path.join(INNEHALL, `film-${"a".repeat(40)}.mp4.77.${Date.now()}`);
  const strandad = path.join(INNEHALL, `film-${"b".repeat(40)}.mp4.77.${Date.now() - 7_200_000}`);
  // Som filerna heter när de ritades av en äldre version: ingen nyckel i dag ger de namnen.
  const aldre = [`${"1".repeat(40)}.jpg`, `film-${"2".repeat(40)}.mp4`, `film-${"2".repeat(40)}.jpg`].map((f) => path.join(INNEHALL, f));
  for (const [i, omfang] of ([{ typ: "klubb", clubId: "aik" }, { typ: "material" }, { typ: "design", designId: a.id }, { typ: "allt" }] as const).entries()) {
    const egna = omfang.typ === "allt" ? [] : await utkast(`u-${i}`, a.id, "aik");
    for (const f of [...aldre, skrivs, strandad]) await writeFile(f, "x");
    await radera("craft", omfang, VEM);
    assert.deepEqual([...egna, ...aldre, strandad].filter((f) => existsSync(f)), [], omfang.typ);
    assert.deepEqual(kvar.filter((f) => !existsSync(f)), [], `${omfang.typ}: det andra bolagets bilder och film`);
    assert.ok(existsSync(skrivs), `${omfang.typ}: en fil som skrivs just nu rörs inte`);
  }
});

test("det som ritas medan städningen räknar rörs inte", async () => {
  await mkdir(INNEHALL, { recursive: true });
  const [gammal, ny] = ["gammal.jpg", "ny.jpg"].map((f) => path.join(INNEHALL, f));
  await writeFile(gammal, "x");
  await tomMaterial(async () => {
    await writeFile(ny, "x");
    return [];
  });
  assert.deepEqual([existsSync(gammal), existsSync(ny)], [false, true]);
});

test("en omgång som ritas medan klubben raderas sparar inte klubbens bild", async () => {
  await query("INSERT INTO image_templates (id, company_id, namn, foto, foto_typ, bredd, hojd, skapad_av) VALUES ('bm-1', 'craft', 'Studio', 'x', 'image/jpeg', 1, 1, 'e')");
  await query("INSERT INTO image_runs (id, company_id, template_id, design, club_ids, skapad_av) VALUES ('bk-1', 'craft', 'bm-1', '{}', '{raderad,kvar}', 'e')");
  let omgang: Promise<unknown> = Promise.resolve();
  await tx(async (db) => {
    // Omgången har valt sina klubbar och väntar på mallen när raderingen görs.
    await query("LOCK TABLE image_templates IN ACCESS EXCLUSIVE MODE", [], db);
    omgang = korOmgang("bk-1", "craft");
    const vantar = async () => (await query("SELECT 1 FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE c.relname = 'image_templates' AND NOT l.granted")).length > 0;
    for (let i = 0; i < 400 && !(await vantar()); i++) await new Promise((r) => setTimeout(r, 25));
    assert.ok(await vantar());
    await radera("craft", { typ: "klubb", clubId: "raderad" }, VEM);
  });
  await omgang;
  assert.deepEqual(await ids("SELECT club_id AS id FROM image_results"), ["kvar"]);
});

test("går fotografierna inte att läsa räknas utkastets bilder och film inte som andra filer", async () => {
  await utkast("u-1", (await design("A")).id, "aik");
  const d = (await getDraft("u-1", null))!;
  const med = { ...d, products: [{ id: "cp-1", sku: "X", title: "T", name: "t", priceSek: 0, mockupUrl: "/x.png" }] };
  for (const [tabell, filer] of [["poc_scene_photos", mediafiler], ["poc_scene_photos", filmfiler], ["poc_garment_photos", filmfiler]] as const) {
    await query(`ALTER TABLE ${tabell} RENAME TO undan`);
    try {
      await assert.rejects(filer(med), new RegExp(tabell));
    } finally {
      await query(`ALTER TABLE undan RENAME TO ${tabell}`);
    }
  }
});

test("går AI-märkningen inte att läsa räknas utkastets bilder och film inte som andra filer", async () => {
  await utkast("u-1", (await design("A")).id, "aik");
  const d = (await getDraft("u-1", null))!;
  glomAiBolag();
  await query("ALTER TABLE ai_markning RENAME TO undan");
  try {
    await assert.rejects(mediafiler(d), /ai_markning/);
  } finally {
    await query("ALTER TABLE undan RENAME TO ai_markning");
  }
  assert.ok((await mediafiler(d)).length);
});

test("en produkt som laddas upp till New Wave just nu står kvar, också när uppladdningen börjar efter planen", async () => {
  const d = await design("På väg");
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ('cp-1', $1, 'aik', 'cp-1', 'plagg', 'T-shirt', 0, '{}', 'publicerad')", [d.id]);
  await query("INSERT INTO nwg_styles (club_product_id, referens, produktnummer, club_id, design_id, status, begard) VALUES ('cp-1', 'r', 'n', 'aik', $1, 'förberedd', 'uppladdning')", [d.id]);
  const o = { typ: "design", designId: d.id } as const;
  assert.equal((await raderingsplan("craft", o)).produkter, 1, "den som bara står i kön går att radera");
  await query("UPDATE nwg_styles SET last_till = now() + interval '5 minutes'");
  const plan = await raderingsplan("craft", o);
  assert.deepEqual([plan.produkter, plan.design, plan.kvar.hosNewWave], [0, false, 1]);
  await radera("craft", o, VEM);
  assert.equal((await query("SELECT 1 FROM nwg_styles")).length, 1);

  // Uppladdningen tar produkten medan raderingen väntar på raden.
  await query("UPDATE nwg_styles SET last_till = NULL");
  let raderar: Promise<unknown> = Promise.resolve();
  await tx(async (db) => {
    await query("UPDATE nwg_styles SET last_till = now() + interval '5 minutes'", [], db);
    raderar = assert.rejects(radera("craft", o, VEM), /laddas upp till New Wave just nu/);
    await new Promise((r) => setTimeout(r, 400));
  });
  await raderar;
  assert.deepEqual([(await query("SELECT 1 FROM nwg_styles")).length, (await query("SELECT 1 FROM club_products")).length, (await query("SELECT 1 FROM designs")).length], [1, 1, 1], "inget raderades");
});

test("raderingen är gjord och loggad också när en mapp på disken inte går att tömma", async () => {
  await design("A");
  // En mapp utan skrivrätt: filen i den går inte att ta bort.
  const last = path.join(process.cwd(), ".data", "poc", "previews", "last");
  await mkdir(last, { recursive: true });
  await writeFile(path.join(last, "bild.png"), "x");
  await chmod(last, 0o500);
  try {
    const plan = await radera("craft", { typ: "allt" }, VEM);
    assert.equal(plan.allt?.designer, 1);
    assert.equal((await query("SELECT 1 FROM designs WHERE company_id = 'craft'")).length, 0);
    assert.equal((await query("SELECT 1 FROM design_events WHERE handelse = 'raderad'")).length, 1);
  } finally {
    await chmod(last, 0o700);
  }
});

test("motivet som halsduksagentens demo spelar upp ligger kvar när en halsduk med samma fil raderas", async () => {
  const [demons, egen] = [(await saveFile(Buffer.from("a"), "png")).id, (await saveFile(Buffer.from("b"), "png")).id];
  const minne = path.join(process.cwd(), ".data", "halsduk", "demominne");
  await mkdir(minne, { recursive: true });
  await writeFile(path.join(minne, "steg.json"), JSON.stringify({ artFile: demons }));
  await raderaHalsduksfiler([demons, egen]);
  assert.deepEqual([Boolean(await loadFile(demons)), Boolean(await loadFile(egen))], [true, false]);
});

test("planen säger att det raderade kan finnas i en färdig export", async () => {
  const d = await design("A");
  await query("INSERT INTO exporter (id, company_id, design_id, status, delar, totalt, arbete, vem) VALUES ('exp-1', 'craft', NULL, 'klar', '[{\"nr\":1}]', 1, '[]', '{}'), ('exp-2', 'craft', 'en-annan', 'klar', '[{\"nr\":1}]', 1, '[]', '{}'), ('exp-3', $1, NULL, 'klar', '[{\"nr\":1}]', 1, '[]', '{}')", [ANNAT]);
  assert.equal((await raderingsplan("craft", { typ: "design", designId: d.id })).kvar.exporter, 1);
  assert.equal((await raderingsplan("craft", { typ: "klubb", clubId: "aik" })).kvar.exporter, 2);
  await query("DELETE FROM exporter");
});
