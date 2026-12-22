import "./hjalp";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, beforeEach, mock, test } from "node:test";
import sharp from "sharp";
import { GET as bildRoute } from "@/app/api/v1/salj/[token]/bild/route";
import { GET as filRoute } from "@/app/api/v1/salj/[token]/[fil]/route";
import { korningensMapp } from "@/lib/bildmallar/korning";
import { type Design, type Mall, nyMall, sparaRatt } from "@/lib/bildmallar/mallar";
import type { Yta } from "@/lib/bildmallar/motor";
import { nwgBaser, nwgNr, nwgZoner } from "@/lib/nwg/bas";
import type { NwgFarg } from "@/lib/nwg/types";
import { newId, query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { godkannKlubb, laggTillKlubb } from "@/lib/register/klubbar";
import { glomProfiler } from "@/lib/register/profil";
import { bildadress, dela, oppna } from "@/lib/salj/delning";
import { filunderlag, innehallet, skapaDokument, sparaDokument } from "@/lib/salj/dokument";
import { glomFiler, saljfil } from "@/lib/salj/fil";
import { glomKorningar, klubbarnasUnderlag } from "@/lib/salj/underlag";
import { bildfil, stadaFiler } from "./aihjalp";
import { stadaBilder } from "./bildmapp";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Bildmallarnas bilder i säljmaterialet: rätten till fotot, och vilka bilder som föreslås i en presentation. */

process.env.KLUBBFOTON = "0";
const JSZip = createRequire(import.meta.url)("jszip") as typeof import("jszip");
const AV = { userId: "s1", namn: "Sara Säljare", epost: "sara@exempel.se" };
/** Fotots färg finns ingen annanstans i materialet: så känns bilden igen i en fil. */
const FOTO = { r: 0, g: 194, b: 168 };

before(testdatabas);
beforeEach(async () => {
  await stadaBilder();
  await tomKonton();
  await query("TRUNCATE designs, club_products, image_templates, image_runs, image_results, sales_docs, sales_links, club_registry, club_registry_log, register_meta CASCADE");
  glomProfiler();
  glomKorningar();
});
after(async () => {
  mock.timers.reset();
  await stadaBilder();
  await stadaFiler();
  await glomFiler();
  await stang();
});

/** Ett av New Waves plagg med yta både fram och bak, och två av dess färger. */
const plagget = (() => {
  const p = nwgBaser().find(({ bas, farger }) => farger.length > 1 && ["fram", "bak"].every((vy) => nwgZoner(nwgNr(bas.id)).some((z) => z.vy === vy)))!;
  return { bas: p.bas.id, nr: nwgNr(p.bas.id), farger: p.farger as [NwgFarg, NwgFarg] };
})();
const nwgKalla = (farg = 0, vy = "fram", nr = plagget.nr) => `nwg:${nr}:${plagget.farger[farg].kod}:${vy}`;

async function klubb(namn = "Provstads IF"): Promise<string> {
  const k = await laggTillKlubb({ namn, land: "SE", farger: ["#7A1230", "#F2C230"] }, "elin", "manuell", undefined, "craft");
  await godkannKlubb(k.id, "elin");
  return k.id;
}
const designen = (template = "kapsel") => insertDesign({ name: `Design ${template}`, source: { type: "ordmall", template }, companyId: "craft" }).then((d) => d.id);

let n = 0;
/** En publicerad produkt. `spec`: plaggets eller halsdukens uppgifter, ovanpå plagget i sin första färg med tryck på bröstet. */
async function produkt(k: string, o: { design?: string; template?: string; bas?: string; hex?: string; zon?: string; egen?: "design" | "marke"; halsduk?: boolean; variant?: boolean } = {}): Promise<string> {
  const id = `cp-bild-${++n}`;
  const designId = o.design ?? (await designen(o.template));
  const hex = o.hex ?? plagget.farger[0].hex;
  const klubben = { id: k, name: "Provstads IF", colors: ["#7A1230", "#F2C230"], logo: "" };
  const spec = o.halsduk
    ? { v: 1, kind: "halsduk", club: klubben, knitRef: k, yarns: klubben.colors, design: { id: designId, name: "D" } }
    : {
        v: 1,
        kind: "plagg",
        club: klubben,
        product: { sku: `PROV-${n}`, baseId: o.bas ?? plagget.bas, name: "Plagg", garment: hex },
        color: { hex, name: "Provfärg", how: "auto" },
        print: { method: "transfer", zone: o.zon ?? "brost", sizeCm: 20, ...(o.egen ? { egen: { teknik: "gravyr", motiv: o.egen, breddMm: 60, hojdMm: 40, regel: {} } } : {}) },
        design: { id: designId, name: "D", type: "ordmall", wordmark: { template: o.template ?? "kapsel", icon: true, ornament: true }, ...(o.variant ? { variant: { key: "prov", main: "PROV" } } : {}) },
      };
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, mockup_url, spec, status) VALUES ($1, $2, $3, $4, $5, $6, 299, $7, $8, 'publicerad')", [id, designId, k, `PROV-${n}`, o.halsduk ? "halsduk" : "plagg", o.halsduk ? "Halsduk" : "Plagg", await bildfil("#224488", 400, 500), JSON.stringify(spec)]);
  return id;
}

const foto = () => sharp({ create: { width: 1200, height: 1000, channels: 3, background: FOTO } }).png().toBuffer();
const yta = (o: Partial<Yta> = {}): Yta => ({ id: "yta-1", etikett: "Yta", yta: { quad: [[0.4, 0.3], [0.6, 0.3], [0.6, 0.45], [0.4, 0.45]] }, metod: "tryck", mork: false, mjuk: true, motiv: "wordmark", fritt: true, ...o });
const mallen = async (o: { kalla?: string; ytor?: Yta[]; till?: string; typ?: Mall["typ"]; grupp?: Mall[] } = {}): Promise<Mall> =>
  nyMall({ companyId: "craft", namn: "Mallen", typ: o.grupp ? "grupp" : (o.typ ?? "studio"), foto: await foto(), ytor: o.ytor ?? [yta()], ...(o.kalla ? { kalla: o.kalla } : {}), ...(o.till ? { ratt: { till: o.till } } : {}), ...(o.grupp ? { grupp: { format: "liggande" as const, bakgrund: "#FFFFFF", skugga: "golv" as const, breddCm: 200, delar: o.grupp.map((m, i) => ({ mall: m.id, x: 0.3 + i * 0.2, y: 0.9, cm: 60 })) } } : {}) }, "test");
/** Klubbens godkända bild ur mallen, utan att den ritas. */
async function bilden(m: Mall, k: string, design: Design): Promise<string> {
  const id = newId("bk");
  await query("INSERT INTO image_runs (id, company_id, template_id, design, club_ids, skapad_av) VALUES ($1, 'craft', $2, $3, $4, 'test')", [id, m.id, JSON.stringify(design), [k]]);
  await query("INSERT INTO image_results (run_id, club_id, club_name, status, fil, godkand_av, godkand_at) VALUES ($1, $2, 'Provstads IF', 'godkand', $3, 'test', now())", [id, k, `${k}.png`]);
  await mkdir(korningensMapp(id), { recursive: true });
  await writeFile(path.join(korningensMapp(id), `${k}.png`), await foto());
  glomKorningar();
  return id;
}
/** Bolagets egen mugg, i sin andra version, och en mall av muggens framsida. */
const MUGG = { bas: "egen-prov1.2", hex: "#FFFFFF", zon: "yta-a" };
const muggyta = (y: "yta-a" | "yta-b") => ({ bas: "egen-prov1.1", yta: y, farg: "#FFFFFF" });
const muggmallen = (till?: string) => mallen({ kalla: "egen:prov1:#FFFFFF:yta-a", ytor: [yta({ egen: muggyta("yta-a") })], till });
const presentation = (k: string, produkter: string[]) => skapaDokument({ companyId: "craft", slag: "presentation", klubbar: [{ id: k, produkter }], pris: "inga", av: AV });

/** Finns fotot bland bilderna i PowerPoint-filen? */
async function harFotot(pptx: Buffer): Promise<boolean> {
  const z = await JSZip.loadAsync(pptx);
  for (const f of Object.values(z.files).filter((x) => /^ppt\/media\//.test(x.name) && !x.dir)) {
    const [r, g, b] = await sharp(await f.async("nodebuffer")).flatten({ background: "#FFFFFF" }).resize(1, 1).raw().toBuffer();
    if (Math.abs(r - FOTO.r) + Math.abs(g - FOTO.g) + Math.abs(b - FOTO.b) < 24) return true;
  }
  return false;
}

/** Det som en kund med länken får: sidorna, bilden på sin gamla adress och filen. */
async function delat(k: string, m: Mall) {
  const design = await designen();
  const run = await bilden(m, k, { design });
  const d = await presentation(k, [await produkt(k, { design, ...MUGG, egen: "design" })]);
  const token = (await dela(d, AV, 30)).url.split("/").pop()!;
  const o = (await oppna(token))!;
  const adress = bildadress(token, d.id, { k: "mall", run, klubb: k, at: "" }, 960, o.utgar);
  const forst = await innehallet(d);
  return {
    d,
    forst,
    sidor: async () => (await innehallet(d)).sidor,
    bild: async () => (await bildRoute(new Request(`http://x${adress}`), { params: Promise.resolve({ token }) })).status,
    fil: async () => {
      const r = await filRoute(new Request("http://x"), { params: Promise.resolve({ token, fil: "pptx" }) });
      assert.equal(r.status, 200);
      return harFotot(Buffer.from(await r.arrayBuffer()));
    },
    /** Filen för sidorna som de såg ut när de ritades först, som när midnatt passerar mellan sidan och filen. */
    gammalFil: () => saljfil(filunderlag(d, forst), "pptx").then(harFotot),
  };
}
const mallsidor = (s: Awaited<ReturnType<typeof innehallet>>["sidor"]) => s.filter((x) => x.id.startsWith("bild:mall-"));

test("rätten till fotot går ut vid midnatt: bilden försvinner ur sidorna, adresserna och de färdiga filerna utan omstart", async () => {
  const k = await klubb();
  // Tio sekunder före midnatt i Sverige, på rättens sista dag. Listan över körningarna ligger kvar i minnet i tjugo.
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-22T22:59:50Z") });
  try {
    const x = await delat(k, await muggmallen("2026-12-22"));
    assert.deepEqual([mallsidor(x.forst.sidor).map((s) => s.med), await x.bild(), await x.fil(), await x.gammalFil()], [[true], 200, true, true], "sista dagen gäller hela dagen");
    mock.timers.setTime(Date.parse("2026-12-22T23:00:02Z"));
    const sidor = await x.sidor();
    assert.deepEqual(mallsidor(sidor), [], "sidan med bilden finns inte kvar");
    const omslag = sidor.find((s) => s.slag === "omslag")!;
    assert.equal("bild" in omslag && omslag.bild && "k" in omslag.bild ? omslag.bild.k : null, "mockup", "omslaget får produkten i stället");
    assert.deepEqual([await x.bild(), await x.fil(), await x.gammalFil()], [404, false, false]);
  } finally {
    mock.timers.reset();
  }
});

test("rätten till fotot ändras: det gäller direkt, och förlängs den är bilden tillbaka", async () => {
  const k = await klubb();
  const m = await muggmallen("2099-12-31");
  const x = await delat(k, m);
  const lage = async () => [mallsidor(await x.sidor()).length, await x.bild(), await x.fil(), await x.gammalFil()];
  assert.deepEqual(await lage(), [1, 200, true, true]);
  await sparaRatt(m.id, "craft", { till: "2020-01-01" });
  assert.deepEqual(await lage(), [0, 404, false, false]);
  await sparaRatt(m.id, "craft", {});
  assert.deepEqual(await lage(), [1, 200, true, true]);
});

test("en bild föreslås bara när allt på den finns bland de valda produkterna", async () => {
  const k = await klubb();
  const design = await designen();
  const [bla, annanFarg] = [await produkt(k, { design }), await produkt(k, { design, hex: plagget.farger[1].hex })];
  const [rygg, retro, egenText] = [await produkt(k, { design, zon: "rygg" }), await produkt(k, { template: "retro-skript" }), await produkt(k, { design, variant: true })];
  const [mugg, muggMarke] = [await produkt(k, { design, ...MUGG, egen: "design" }), await produkt(k, { design, ...MUGG, zon: "yta-b-m", egen: "marke" })];
  const halsduk = await produkt(k, { design, halsduk: true });
  const nwg = await mallen({ kalla: nwgKalla() });
  const bak = await mallen({ kalla: nwgKalla(0, "bak") });
  const stickad = yta({ metod: "stick" });
  const muggen = await muggmallen();
  const foreslas = async (m: Mall, produkter: string[], d: Design = { design }) => {
    await query("DELETE FROM image_runs");
    await bilden(m, k, d);
    const [b, ...fler] = (await klubbarnasUnderlag("craft", [{ id: k, produkter }], "inga", AV)).klubbar[0].bilder;
    assert.deepEqual([b.kalla.k, fler.length], ["mall", 0], "bilden går alltid att välja");
    return !b.annat;
  };
  const prov = async (fall: [string, boolean, Mall, string[], Design?][]) => {
    for (const [vad, vantat, m, produkter, d] of fall) assert.equal(await foreslas(m, produkter, d), vantat, vad);
  };
  await prov([
    ["plagget, färgen, sidan och designen stämmer", true, nwg, [bla]],
    ["en av flera produkter räcker", true, nwg, [mugg, bla]],
    ["en annan färg av samma plagg", false, nwg, [annanFarg]],
    ["ryggen, när trycket sitter på bröstet", false, bak, [bla]],
    ["ryggen, när trycket sitter där", true, bak, [bla, rygg]],
    ["framsidan, när trycket sitter på ryggen", false, nwg, [rygg]],
    ["ett annat plagg", false, await mallen({ kalla: `nwg:0000000:${plagget.farger[0].kod}:fram` }), [bla]],
    ["en annan sparad design", false, nwg, [retro]],
    ["samma wordmark", true, nwg, [bla], { wordmark: "kapsel" }],
    ["ett annat wordmark", false, nwg, [bla], { wordmark: "retro-skript" }],
    ["produkten har egna texter i wordmarket", false, nwg, [egenText]],
    ["märket för sig på ett plagg", false, await mallen({ kalla: nwgKalla(), ytor: [yta({ motiv: "marke" })] }), [bla]],
    ["en egen text i motivet", false, await mallen({ kalla: nwgKalla(), ytor: [yta({ delar: [{ id: "a", slag: "wordmark", x: 0, y: 0, w: 1, h: 0.7 }, { id: "b", slag: "text", text: "Hemma", x: 0, y: 0.7, w: 1, h: 0.3 }] })] }), [bla]],
    ["en närbild av plagget", true, await mallen({ kalla: `detalj:${nwg.id}`, typ: "detalj" }), [bla]],
    ["en närbild av något annat", false, await mallen({ kalla: `detalj:${bak.id}`, typ: "detalj" }), [bla]],
    ["ett eget foto säger inte vad det visar", false, await mallen(), [bla]],
  ]);
  await prov([
    ["bolagets egen produkt", true, muggen, [mugg]],
    ["en egen produkt som inte är med", false, muggen, [bla]],
    ["den egna produkten med märket i stället för designen", false, muggen, [muggMarke]],
    ["märket på den egna produkten", true, await mallen({ kalla: "egen:prov1:#FFFFFF:yta-b", ytor: [yta({ motiv: "marke", egen: muggyta("yta-b") })] }), [muggMarke]],
    ["en stickad halsduk utan halsduk i valet", false, await mallen({ ytor: [stickad] }), [bla, mugg]],
    ["en stickad halsduk med halsduk i valet", true, await mallen({ ytor: [stickad] }), [bla, halsduk]],
  ]);
  // Gruppen: varje del för sig.
  const grupp = await mallen({ grupp: [nwg, muggen], ytor: [yta({ id: "p1-yta", lager: { nr: 0, x: 0, y: 0, s: 1 } }), yta({ id: "p2-yta", egen: muggyta("yta-a"), lager: { nr: 1, x: 0, y: 0, s: 1 } })] });
  await prov([
    ["hela gruppen är med", true, grupp, [bla, mugg]],
    ["bara muggen ur gruppen", false, grupp, [mugg]],
    ["gruppen med plagget i fel färg", false, grupp, [annanFarg, mugg]],
  ]);
});

test("en bild som inte föreslås är valbar, och den som säljaren har valt står kvar", async () => {
  const k = await klubb();
  const design = await designen();
  const run = await bilden(await mallen(), k, { design });
  const d = await presentation(k, [await produkt(k, { design })]);
  const { sidor } = await innehallet(d);
  const omslag = sidor[0];
  assert.deepEqual([omslag.id, "bild" in omslag && omslag.bild && "k" in omslag.bild ? omslag.bild.k : null], ["omslag", "mockup"], "omslaget visar produkten");
  assert.deepEqual(mallsidor(sidor).map((s) => [s.id, s.med]), [[`bild:mall-${run}`, false]]);
  // Redigeraren sparar varje sida med sitt val (components/salj/Redigera.tsx).
  const vald = await sparaDokument(d, { sidor: sidor.map((s) => ({ id: s.id, med: s.med || s.id === `bild:mall-${run}` })) });
  assert.deepEqual(mallsidor((await innehallet(vald)).sidor).map((s) => s.med), [true]);
  assert.ok((await innehallet(vald)).ytor.some((y) => y.sida === `bild:mall-${run}`));
});

test("en vald bild står kvar hur många körningar bolaget än gör, och bilden som passar föreslås också när den är gammal", async () => {
  const k = await klubb();
  const design = await designen();
  const m = await mallen();
  const run = await bilden(m, k, { design });
  const d = await presentation(k, [await produkt(k, { design })]);
  const { sidor } = await innehallet(d);
  const vald = await sparaDokument(d, { sidor: sidor.map((s) => ({ id: s.id, med: s.med || s.id === `bild:mall-${run}` })) });
  for (let i = 0; i < 15; i++) {
    const id = newId("bk");
    await query("INSERT INTO image_runs (id, company_id, template_id, design, club_ids, skapad_av) VALUES ($1, 'craft', $2, $3, ARRAY['annan-klubb'], 'test')", [id, m.id, JSON.stringify({ design })]);
    await query("INSERT INTO image_results (run_id, club_id, club_name, status, fil, godkand_av, godkand_at) VALUES ($1, 'annan-klubb', 'Annan klubb', 'godkand', 'annan-klubb.png', 'test', now())", [id]);
  }
  glomKorningar();
  assert.deepEqual(mallsidor((await innehallet(vald)).sidor).map((s) => [s.id, s.med]), [[`bild:mall-${run}`, true]]);
  // Klubbens egna: de tolv bästa går att välja bland, den som visar det valda först, och den som redan är vald står kvar.
  const passar = await bilden(await mallen({ kalla: nwgKalla() }), k, { design });
  for (let i = 0; i < 15; i++) await bilden(m, k, { design });
  const lista = async (dok: typeof d) => mallsidor((await innehallet(dok)).sidor).map((s) => [s.id.slice(10), s.med] as const);
  assert.deepEqual([(await lista(d)).length, (await lista(d))[0]], [12, [passar, true]]);
  const nu = await lista(vald);
  assert.deepEqual([nu.length, nu.filter(([, med]) => med).map(([id]) => id).sort()], [13, [passar, run].sort()]);
});

test("en stickad bild föreslås bara när halsduken på den är vald, och inte när en annan av klubbens halsdukar är det", async () => {
  const k = await klubb();
  const [forsta, senaste] = [await produkt(k, { template: "kapsel", halsduk: true }), await produkt(k, { template: "retro-skript", halsduk: true })];
  // En stickad yta får klubbens senaste halsduk (lib/bildmallar/mallar.ts).
  await bilden(await mallen({ ytor: [yta({ metod: "stick" })] }), k, {});
  const foreslas = async (...produkter: string[]) => {
    const [b] = (await klubbarnasUnderlag("craft", [{ id: k, produkter }], "inga", AV)).klubbar[0].bilder;
    assert.equal(b.kalla.k, "mall", "bilden går alltid att välja");
    return !b.annat;
  };
  assert.deepEqual([await foreslas(forsta), await foreslas(senaste), await foreslas(forsta, senaste)], [false, true, true]);
  // Kommer en halsduk till går det inte längre att veta vilken som är på bilden, om inte alla är valda.
  const ny = await produkt(k, { template: "hjalmen", halsduk: true });
  assert.deepEqual([await foreslas(ny), await foreslas(senaste), await foreslas(forsta, senaste, ny)], [false, false, true]);
  await query("DELETE FROM club_products WHERE id = $1", [ny]);
  assert.equal(await foreslas(senaste), true);
  await query("UPDATE club_products SET status = 'borttagen', updated_at = now() WHERE id = $1", [senaste]);
  assert.equal(await foreslas(forsta), false, "halsduken på bilden är borttagen");
  await query("UPDATE club_products SET status = 'publicerad' WHERE id = $1", [senaste]);
  // Gjordes de i samma stund är det inte heller säkert vilken som stickades.
  await query("UPDATE club_products SET updated_at = now() - interval '1 day'");
  assert.deepEqual([await foreslas(senaste), await foreslas(forsta), await foreslas(forsta, senaste)], [false, false, true]);
});

test("förlängs rätten medan en fil väntar på sin tur ligger bilden inte kvar på disken när rätten går ut igen", async (t) => {
  const k = await klubb();
  const m = await muggmallen("2099-12-31");
  const x = await delat(k, m);
  await sparaRatt(m.id, "craft", { till: "2020-01-01" });
  // Kön hålls av en annan fil, vars bild inte kommer förrän den släpps.
  let slapp: (() => void) | undefined;
  const riktig = globalThis.fetch;
  t.after(() => void (globalThis.fetch = riktig));
  globalThis.fetch = (() => new Promise((_, nej) => (slapp = () => nej(new Error("släppt"))))) as typeof fetch;
  const [sida] = x.forst.ytor;
  const fore = saljfil({ ...filunderlag(x.d, x.forst), ytor: [{ ...sida, delar: [{ t: "bild", x: 0, y: 0, w: 10, h: 10, alt: "", kalla: { k: "mockup", url: "/api/v1/vantar" } }] }] }, "pptx");
  while (!slapp) await new Promise((r) => setTimeout(r, 20));
  const vantar = x.gammalFil();
  for (let i = 0; i < 10; i++) await query("SELECT pg_sleep(0.05)");
  await sparaRatt(m.id, "craft", {});
  slapp();
  await fore;
  assert.equal(await vantar, true, "rätten gäller när bilden hämtas");
  await sparaRatt(m.id, "craft", { till: "2020-01-01" });
  assert.equal(await x.gammalFil(), false);
});
