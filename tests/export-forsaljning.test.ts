import "./egendata";
import "./hjalp";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import { korningensMapp } from "@/lib/bildmallar/korning";
import { exportDel, exporten, startaExport, vantaExporter } from "@/lib/koppling/export";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { stang, testdatabas } from "./hjalp";

/** Exporten av bolaget: försäljningen följer med, foton vars rätt gått ut gör det inte, och en text läses aldrig som en formel. */

const BOLAG = "merch-mechanics";
const TOM = "TRUNCATE designs, club_products, orders, order_lines, exporter, image_templates, image_runs, image_results, proposals, proposal_customers, sales_docs, sales_arguments, sales_settings, club_marks, egna_produkter, egna_produkt_versioner, produktkategorier, teknikregler CASCADE";

before(async () => {
  await testdatabas();
  await (await import("@/lib/poc/content")).modelCosts();
  await (await import("@/lib/nwg/stil")).stil("finns-inte");
});
beforeEach(async () => void (await query(TOM)));
after(stang);

async function exportera() {
  const { id } = await startaExport(BOLAG, null, { id: null, namn: "Mia" });
  await vantaExporter();
  const e = (await exporten(id, BOLAG))!;
  assert.equal(e.status, "klar");
  const filer = new Map<string, Buffer>();
  for (const d of e.delar) {
    const zip = await JSZip.loadAsync(await readFile((await exportDel(id, BOLAG, d.nr))!.fil));
    for (const [namn, f] of Object.entries(zip.files)) if (!f.dir) filer.set(namn, await f.async("nodebuffer"));
  }
  const text = (re: RegExp) => filer.get([...filer.keys()].find((n) => re.test(n)) ?? "")?.toString() ?? "";
  return { e, filer, namn: [...filer.keys()], text, json: <T>(re: RegExp) => JSON.parse(text(re) || "null") as T };
}

test("försäljningen: förslagen med svar, de nya kunderna med sina märken, säljmaterialet, kategorierna och reglerna", async () => {
  await query("INSERT INTO proposal_customers (id, company_id, typ, namn, farger, marke, skapad_av) VALUES ('nk-000001', $1, 'foretag', 'Provkunden AB', '{#112233}', 'h1', 's1'), ('nk-000002', 'craft', 'klubb', 'Annans kund', '{}', NULL, 's1')", [BOLAG]);
  await query("INSERT INTO club_marks (hash, club_id, original, original_type, svg, rights_by) VALUES ('h1', 'nk-000001', 'original', 'image/png', '<svg/>', 's1')");
  await query(
    `INSERT INTO proposals (id, company_id, club_id, club_name, skapad_av, saljare, rubrik, meddelande, produkter, customer_id, varor) VALUES
      ('fs-000001', $1, 'nk-000001', 'Provkunden AB', 's1', 'Mia', 'Till er', 'Hej!', '{}', 'nk-000001', '[{"id":"fv-1","titel":"T-shirt","designId":"ds-1"}]'), ('fs-000002', 'craft', 'aik', 'AIK', 's1', 'Sara', 'Annans förslag', '', '{}', NULL, NULL)`,
    [BOLAG],
  );
  await query("INSERT INTO proposal_replies (id, proposal_id, company_id, svar, kommentar, varor) VALUES ('ks-1', 'fs-000001', $1, 'andra', 'Gärna större', '[{\"id\":\"fv-1\",\"titel\":\"T-shirt\",\"svar\":\"gillar\",\"kommentar\":\"\"}]')", [BOLAG]);
  await query("INSERT INTO sales_docs (id, company_id, slag, titel, club_ids, kalla, skapad_av, skapare) VALUES ('sm-1', $1, 'blad', 'Vårens blad', '{aik}', '{\"klubbar\":[{\"id\":\"aik\",\"produkter\":[\"cp-1\"]}]}', 's1', 'Mia'), ('sm-2', 'craft', 'blad', 'Annans blad', '{aik}', '{}', 's1', 'Sara')", [BOLAG]);
  await query("INSERT INTO sales_links (id, company_id, doc_id, skapad_av, skapare, utgar) VALUES ('sl-hemlig', $1, 'sm-1', 's1', 'Mia', now() + interval '1 day')", [BOLAG]);
  await query("INSERT INTO sales_arguments (company_id, slag, ref, sv) VALUES ($1, 'produkt', 'MG-100', '{Tål disk}')", [BOLAG]);
  await query("INSERT INTO sales_settings (company_id, kontakt, epost) VALUES ($1, 'Mia', 'mia@exempel.se')", [BOLAG]);
  // Kategorierna och reglerna följer med fast bolaget inte har några egna produkter.
  await query("INSERT INTO produktkategorier (id, company_id, namn, grupp, tekniker) VALUES ('k-1', $1, 'Vantar', 'textil', '[\"tryck\"]')", [BOLAG]);
  await query("INSERT INTO teknikregler (company_id, kategori, teknik, data) VALUES ($1, '', 'gravyr', '{\"minLinjeMm\":0.7}')", [BOLAG]);

  const { filer, namn, text, json } = await exportera();
  const f = json<{ rubrik: string; kund: string; nyKund: string; mockuper: { id: string }[]; svar: { svar: string; kommentar: string; produkter: { svar: string }[] }[] }>(/^forsaljning\/forslag\/till-er-000001\.json$/);
  assert.deepEqual([f?.rubrik, f?.kund, f?.nyKund, f?.mockuper.length], ["Till er", "Provkunden AB", "nk-000001", 1]);
  assert.deepEqual([f.svar.length, f.svar[0].svar, f.svar[0].kommentar, f.svar[0].produkter[0].svar], [1, "andra", "Gärna större", "gillar"]);
  const kund = json<{ namn: string; typ: string; farger: string[] }>(/^forsaljning\/nya-kunder\/provkunden-ab-000001\/kund\.json$/);
  assert.deepEqual([kund?.namn, kund?.typ, kund?.farger], ["Provkunden AB", "foretag", ["#112233"]]);
  assert.deepEqual([text(/nya-kunder\/.+\/marke\.png$/), text(/nya-kunder\/.+\/marke\.svg$/)], ["original", "<svg/>"]);
  const s = json<{ uppgifter: { epost: string }; argument: Record<string, { sv: string[] }>; dokument: { titel: string }[] }>(/^forsaljning\/saljmaterial\.json$/);
  assert.deepEqual([s?.uppgifter.epost, s?.argument["produkt:MG-100"].sv, s?.dokument.map((d) => d.titel)], ["mia@exempel.se", ["Tål disk"], ["Vårens blad"]]);
  const e = json<{ produkter: unknown[]; kategorier: { id: string }[]; regler: { teknik: string }[] }>(/^egna-produkter\/egna-produkter\.json$/);
  assert.deepEqual([e?.produkter, e?.kategorier.map((k) => k.id), e?.regler.map((r) => r.teknik)], [[], ["k-1"], ["gravyr"]]);
  // Inget av ett annat bolags, och ingen delningslänk.
  assert.equal(namn.filter((n) => n.startsWith("forsaljning/")).length, 5);
  for (const [n, data] of filer) assert.ok(!/sl-hemlig|\/saljmaterial\/|\/forslag\/ey/.test(data.toString("latin1")), n);
  assert.match(text(/^innehall\.csv$/), /forsaljning\/saljmaterial\.json/);
});

test("ett foto vars rätt gått ut utelämnas med sina bilder, och det står i mall.json och innehållsförteckningen", async () => {
  await query("INSERT INTO image_templates (id, company_id, namn, foto, foto_typ, bredd, hojd, skapad_av, fotograf, ratt_till) VALUES ('bm-utgang', $1, 'Utgången', 'foto1', 'image/jpeg', 1, 1, 'e', 'F', '2026-01-31'), ('bm-galler', $1, 'Gäller', 'foto2', 'image/jpeg', 1, 1, 'e', 'F', '2999-01-31')", [BOLAG]);
  for (const [run, mall] of [["bk-utgang", "bm-utgang"], ["bk-galler", "bm-galler"]]) {
    await query("INSERT INTO image_runs (id, company_id, template_id, design, club_ids, skapad_av) VALUES ($1, $2, $3, '{}', '{aik}', 'e')", [run, BOLAG, mall]);
    await query("INSERT INTO image_results (run_id, club_id, club_name, status, fil) VALUES ($1, 'aik', 'AIK', 'godkand', 'aik.png')", [run]);
    await mkdir(korningensMapp(run), { recursive: true });
    await writeFile(path.join(korningensMapp(run), "aik.png"), `bild ${run}`);
  }
  const { e, namn, json, text } = await exportera();
  assert.deepEqual(namn.filter((n) => /^bildmallar\/.+\.(jpg|png)$/.test(n)).sort(), ["bildmallar/galler-galler/foto.jpg", "bildmallar/galler-galler/galler/aik.png"]);
  type M = { utelamnat?: string; ratt: { till: string } };
  assert.match(json<M>(/^bildmallar\/utgangen-.+\/mall\.json$/).utelamnat ?? "", /Fotot och bilderna.*2026-01-31/);
  assert.equal(json<M>(/^bildmallar\/galler-.+\/mall\.json$/).utelamnat, undefined);
  const rader = text(/^innehall\.csv$/).split("\r\n").filter((r) => /utgangen/.test(r));
  assert.deepEqual(rader, [
    "1;bildmallar/utgangen-utgang/mall.json;;;nej;" + Buffer.byteLength(text(/^bildmallar\/utgangen-.+\/mall\.json$/)) + ";",
    ";bildmallar/utgangen-utgang/foto.jpg;;;nej;0;Rätten till fotot gick ut 2026-01-31",
    ";bildmallar/utgangen-utgang/utgang/aik.png;aik;;nej;0;Rätten till fotot gick ut 2026-01-31",
  ]);
  assert.equal(e.delar.reduce((n, d) => n + d.filer, 0), namn.length, "en utelämnad fil räknas inte som en fil i delen");
});

test("en text som börjar med minus läses inte som en formel, men ett negativt tal är orört", async () => {
  const d = await insertDesign({ name: "A", source: { type: "ordmall", template: "kapsel" }, companyId: BOLAG });
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ('cp-1', $1, 'aik', 'X', 'plagg', '-1+HYPERLINK(\"x\")', 0, '{}', 'publicerad'), ('cp-2', $1, 'aik', 'Y', 'plagg', '=1+1', 0, '{}', 'publicerad')", [d.id]);
  await query("INSERT INTO orders (id, number, club_id, customer, total_sek, status, token, company_id) VALUES ('o1', 'IS-1', 'aik', '{}', -50, 'mottagen', 't', $1)", [BOLAG]);
  const { text } = await exportera();
  const produkter = text(/^produkter\.csv$/);
  assert.match(produkter, /;"'-1\+HYPERLINK\(""x""\)";/);
  assert.match(produkter, /;'=1\+1;/);
  assert.match(text(/^ordrar\.csv$/), /;mottagen;-50;/);
});
